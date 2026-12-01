// Nutrition estimate from a recipe's ingredient list (per ingredient → totals → per serving).
import { NUTRIENT_KEYS, type NutritionEstimate, type NutritionValues, type RecipeText } from '@shared/types';
import { unitName } from '@shared/units';
import { callModel, mainModel, requireToolInput, resolveClient, systemBlocks } from './client';
import { NUTRITION_SYSTEM } from './prompts';
import { NUTRITION_TOOL } from './schema';
import type { AiOptions } from './types';
import { asRecipeText, asString } from './validate';

export const MAX_NUTRITION_INGREDIENTS = 80;
type Item = NutritionEstimate['items'][number];
type Key = (typeof NUTRIENT_KEYS)[number];

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Non-negative number below `max`, else null. Accepts numeric strings ("12,5"). */
export function asNutrient(v: unknown, max = 50_000): number | null {
  const n = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n >= 0 && n < max ? n : null;
}

/** kcal whole numbers, grams 1 decimal, salt 2 decimals. */
export function roundNutrient(k: Key, v: number | null): number | null {
  if (v == null) return null;
  if (k === 'kcal') return Math.round(v);
  if (k === 'salt') return Math.round(v * 100) / 100;
  return Math.round(v * 10) / 10;
}

export function emptyValues(): NutritionValues {
  return { kcal: null, protein: null, carbs: null, sugar: null, fat: null, saturatedFat: null, fiber: null, salt: null };
}

/** One ingredient per line, as the model sees it: "3. 1.5 tbsp olive oil (note)". */
export function ingredientLines(text: RecipeText): string {
  return text.ingredients
    .slice(0, MAX_NUTRITION_INGREDIENTS)
    .map((i, k) => {
      const amt = i.amount == null ? '' : i.amountMax != null ? `${i.amount}-${i.amountMax}` : String(i.amount);
      const unit = i.unit ? unitName(i.unit, 'en') : '';
      const note = [i.note, i.originalText && `as written: ${i.originalText}`].filter(Boolean).join('; ');
      return `${k}. ${[amt, unit, i.name].filter(Boolean).join(' ')}${note ? ` (${note})` : ''}`;
    })
    .join('\n');
}

/** Repairs the model output and computes totals + per-serving values in code (never trusts model sums). */
export function repairNutrition(raw: unknown, text: RecipeText, servings: number): NutritionEstimate {
  const r = isObj(raw) ? raw : {};
  const n = Math.min(text.ingredients.length, MAX_NUTRITION_INGREDIENTS);
  const byIndex = new Map<number, Record<string, unknown>>();
  for (const it of Array.isArray(r.items) ? r.items : []) {
    if (!isObj(it)) continue;
    const idx = typeof it.index === 'number' ? Math.round(it.index) : NaN;
    if (idx >= 0 && idx < n && !byIndex.has(idx)) byIndex.set(idx, it);
  }
  const totals: Record<Key, number> = { kcal: 0, protein: 0, carbs: 0, sugar: 0, fat: 0, saturatedFat: 0, fiber: 0, salt: 0 };
  const seen: Record<Key, boolean> = { kcal: false, protein: false, carbs: false, sugar: false, fat: false, saturatedFat: false, fiber: false, salt: false };
  const items: Item[] = [];
  let unquantified = 0;
  for (let i = 0; i < n; i++) {
    const it = byIndex.get(i);
    const ing = text.ingredients[i];
    const vals = {} as Record<Key, number | null>;
    for (const k of NUTRIENT_KEYS) {
      const v = it ? asNutrient(it[k], k === 'kcal' ? 50_000 : 5_000) : null;
      vals[k] = v;
      if (v != null) {
        totals[k] += v;
        seen[k] = true;
      }
    }
    const unq = !it || it.unquantified === true || ing.amount == null;
    if (unq) unquantified++;
    const item: Item = {
      index: i,
      name: ing.name,
      grams: it ? asNutrient(it.grams, 100_000) : null,
      kcal: roundNutrient('kcal', vals.kcal),
      protein: roundNutrient('protein', vals.protein),
      carbs: roundNutrient('carbs', vals.carbs),
      fat: roundNutrient('fat', vals.fat),
      unquantified: unq,
    };
    const note = it ? asString(it.note, 200) : 'not estimated';
    if (note) item.note = note;
    items.push(item);
  }
  const total = emptyValues();
  const perServing = emptyValues();
  for (const k of NUTRIENT_KEYS) {
    if (!seen[k]) continue;
    total[k] = roundNutrient(k, totals[k]);
    perServing[k] = roundNutrient(k, totals[k] / servings);
  }
  const conf = ['low', 'medium', 'high'].includes(r.confidence as string) ? (r.confidence as NutritionEstimate['confidence']) : 'medium';
  // Many unclear amounts → never claim more than "low".
  const confidence: NutritionEstimate['confidence'] = n === 0 || unquantified / Math.max(1, n) > 0.34 ? 'low' : conf;
  const warnings = (Array.isArray(r.warnings) ? r.warnings : [])
    .map((w) => asString(w, 300))
    .filter((w): w is string => !!w)
    .slice(0, 6);
  if (text.ingredients.length > MAX_NUTRITION_INGREDIENTS) warnings.push(`Only the first ${MAX_NUTRITION_INGREDIENTS} ingredients were counted.`);
  return { perServing, total, servings, items, confidence, warnings };
}

/**
 * Estimates nutrition for a recipe text (use the de/en version: metric amounts). `servings` divides the totals
 * (null/invalid → 1). Throws only on API errors or an empty ingredient list.
 */
export async function estimateNutritionFor(textIn: RecipeText, servingsIn: number | null, opts: AiOptions = {}): Promise<NutritionEstimate> {
  const text = asRecipeText(textIn);
  if (!text || !text.ingredients.length) throw new Error('estimateNutrition: no ingredients');
  const servings = servingsIn && Number.isFinite(servingsIn) && servingsIn > 0 && servingsIn < 1000 ? servingsIn : 1;
  const res = await callModel(
    resolveClient(opts),
    {
      model: mainModel(opts),
      max_tokens: Math.min(8000, 800 + text.ingredients.length * 120),
      system: systemBlocks(NUTRITION_SYSTEM, undefined, opts),
      tools: [NUTRITION_TOOL],
      tool_choice: { type: 'tool', name: NUTRITION_TOOL.name },
      messages: [
        {
          role: 'user',
          content: `Recipe: ${text.title || '(untitled)'}\nServings: ${servings}\n<ingredients>\n${ingredientLines(text)}\n</ingredients>\nEstimate every ingredient (by its index) and call ${NUTRITION_TOOL.name}.`,
        },
      ],
    },
    opts,
    'estimateNutrition',
  );
  return repairNutrition(requireToolInput(res, NUTRITION_TOOL.name), text, servings);
}

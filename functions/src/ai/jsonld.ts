// schema.org Recipe JSON-LD parsing.
import * as cheerio from 'cheerio';

export interface JsonLdRecipe {
  name?: string;
  description?: string;
  ingredients: string[];
  /** Instruction sections in order; `name` is set for HowToSection. */
  instructions: { name?: string; steps: string[] }[];
  yieldText?: string;
  servings: number | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  totalMinutes: number | null;
  image?: string;
  author?: string;
  publisher?: string;
  keywords?: string;
  category?: string;
  cuisine?: string;
}

/** ISO 8601 duration ("PT1H30M", "P0DT2H", "PT90M", "PT1H5M30S") → minutes (rounded). null if invalid/0. */
export function parseIsoDuration(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v > 0 ? Math.round(v) : null;
  if (typeof v !== 'string') return null;
  const s = v.trim().toUpperCase();
  const m = /^P(?:(\d+(?:[.,]\d+)?)Y)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)W)?(?:(\d+(?:[.,]\d+)?)D)?(?:T(?:(\d+(?:[.,]\d+)?)H)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)S)?)?$/.exec(s);
  if (!m || s === 'P' || s === 'PT') {
    // Non-ISO fallbacks seen in the wild: "45", "45 min", "1 hour 20 minutes"
    const h = /(\d+(?:[.,]\d+)?)\s*(?:h|hours?|std|stunden?)/i.exec(v);
    const mi = /(\d+)\s*(?:m|min|mins|minutes?|minuten)\b/i.exec(v);
    if (h || mi) {
      const t = (h ? parseFloat(h[1].replace(',', '.')) * 60 : 0) + (mi ? parseInt(mi[1], 10) : 0);
      return t > 0 ? Math.round(t) : null;
    }
    if (/^\d+$/.test(v.trim())) return parseInt(v, 10) || null;
    return null;
  }
  const n = (i: number) => (m[i] ? parseFloat(m[i].replace(',', '.')) : 0);
  const minutes = n(1) * 525600 + n(2) * 43200 + n(3) * 10080 + n(4) * 1440 + n(5) * 60 + n(6) + n(7) / 60;
  const r = Math.round(minutes);
  return r > 0 ? r : null;
}

/** recipeYield (string | number | array) → servings number (first number found; ranges take the lower bound). */
export function parseYield(v: unknown): { servings: number | null; text?: string } {
  const vals = (Array.isArray(v) ? v : [v]).filter((x) => x !== null && x !== undefined && x !== '');
  if (!vals.length) return { servings: null };
  const texts = vals.map((x) => String(x).trim());
  // Prefer a pure number, then a string mentioning portions/servings, then anything with a number.
  const pure = texts.find((t) => /^\d+(?:[.,]\d+)?$/.test(t));
  const portion = texts.find((t) => /(portion|serving|person|people|personen|stück|pieces|servings|حص|أشخاص|اشخاص)/i.test(t));
  const pick = pure ?? portion ?? texts.find((t) => /\d/.test(t));
  const longest = texts.reduce((a, b) => (b.length > a.length ? b : a), '');
  const num = pick ? /(\d+(?:[.,]\d+)?)/.exec(pick)?.[1] : undefined;
  const servings = num ? Math.round(parseFloat(num.replace(',', '.'))) : null;
  return { servings: servings && servings > 0 && servings < 1000 ? servings : null, text: longest || undefined };
}

function hasType(o: Record<string, unknown>, type: string): boolean {
  const t = o['@type'];
  const list = Array.isArray(t) ? t : [t];
  return list.some((x) => typeof x === 'string' && x.replace(/^.*[/:#]/, '').toLowerCase() === type.toLowerCase());
}

const decodeHtml = (s: string): string => {
  if (!/[<&]/.test(s)) return s.replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  const $ = cheerio.load(`<div>${s.replace(/<br\s*\/?>/gi, '\n')}</div>`);
  return $('div').text().replace(/[ \t ]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
};

function str(v: unknown): string | undefined {
  if (typeof v === 'string') return decodeHtml(v) || undefined;
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) return str(v[0]);
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return str(o.name ?? o.text ?? o['@value'] ?? o.url);
  }
  return undefined;
}

function imageOf(v: unknown): string | undefined {
  if (!v) return undefined;
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) {
    for (const x of v) {
      const r = imageOf(x);
      if (r) return r;
    }
    return undefined;
  }
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return imageOf(o.url ?? o.contentUrl ?? o['@id']);
  }
  return undefined;
}

function namesOf(v: unknown): string | undefined {
  const arr = Array.isArray(v) ? v : [v];
  const names = arr.map((x) => str(x)).filter((x): x is string => !!x);
  return names.length ? [...new Set(names)].join(', ') : undefined;
}

function splitSteps(s: string): string[] {
  let parts = s.split(/\n+/);
  // A single blob like "1. Mix … 2. Bake …" → split on the numbering (only if it starts with 1.)
  if (parts.length === 1 && /^\s*1[.)]\s/.test(s) && /\s2[.)]\s/.test(s)) parts = s.split(/\s(?=\d{1,2}[.)]\s)/);
  return parts.map((x) => x.replace(/^\s*\d{1,2}[.)]\s+/, '').trim()).filter(Boolean);
}

/** Flatten recipeInstructions into sections of steps. Handles string, string[], HowToStep, HowToSection, ItemList, nested arrays. */
export function parseInstructions(v: unknown): { name?: string; steps: string[] }[] {
  const sections: { name?: string; steps: string[] }[] = [];
  let current: { name?: string; steps: string[] } = { steps: [] };
  const pushStep = (s: string | undefined) => {
    if (s) current.steps.push(...splitSteps(s));
  };
  const walk = (x: unknown, depth: number): void => {
    if (depth > 6 || x == null) return;
    if (typeof x === 'string') return pushStep(decodeHtml(x));
    if (Array.isArray(x)) return x.forEach((y) => walk(y, depth + 1));
    if (typeof x !== 'object') return;
    const o = x as Record<string, unknown>;
    if (hasType(o, 'HowToSection') || (o.itemListElement && !hasType(o, 'HowToStep'))) {
      if (current.steps.length || current.name) sections.push(current);
      current = { name: str(o.name), steps: [] };
      walk(o.itemListElement ?? o.steps, depth + 1);
      sections.push(current);
      current = { steps: [] };
      return;
    }
    if (hasType(o, 'HowToTip')) return pushStep(str(o.text));
    // HowToStep or untyped object
    const text = typeof o.text === 'string' ? o.text : undefined;
    if (text) return pushStep(decodeHtml(text));
    if (o.itemListElement) return walk(o.itemListElement, depth + 1);
    pushStep(str(o.name ?? o.description));
  };
  walk(v, 0);
  if (current.steps.length || current.name) sections.push(current);
  return sections.filter((s) => s.steps.length);
}

/** Recursively collect objects of @type Recipe from parsed JSON-LD (handles @graph, arrays, mainEntity). */
export function findRecipeNodes(data: unknown): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const seen = new Set<unknown>();
  const walk = (x: unknown, depth: number) => {
    if (depth > 8 || x == null || typeof x !== 'object' || seen.has(x)) return;
    seen.add(x);
    if (Array.isArray(x)) return x.forEach((y) => walk(y, depth + 1));
    const o = x as Record<string, unknown>;
    if (hasType(o, 'Recipe')) {
      out.push(o);
      return;
    }
    for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item', 'hasPart']) {
      if (o[k]) walk(o[k], depth + 1);
    }
  };
  walk(data, 0);
  return out;
}

export function recipeFromNode(o: Record<string, unknown>): JsonLdRecipe {
  const ingRaw = o.recipeIngredient ?? o.ingredients;
  const ingredients = (Array.isArray(ingRaw) ? ingRaw : ingRaw ? [ingRaw] : [])
    .map((x) => str(x))
    .filter((x): x is string => !!x)
    .flatMap((x) => (Array.isArray(ingRaw) ? [x] : x.split(/\n+/)))
    .map((x) => x.trim())
    .filter(Boolean);
  const y = parseYield(o.recipeYield ?? o.yield);
  return {
    name: str(o.name ?? o.headline),
    description: str(o.description),
    ingredients,
    instructions: parseInstructions(o.recipeInstructions),
    yieldText: y.text,
    servings: y.servings,
    prepMinutes: parseIsoDuration(o.prepTime),
    cookMinutes: parseIsoDuration(o.cookTime),
    totalMinutes: parseIsoDuration(o.totalTime),
    image: imageOf(o.image ?? o.thumbnailUrl),
    author: namesOf(o.author),
    publisher: namesOf(o.publisher),
    keywords: Array.isArray(o.keywords) ? o.keywords.map(String).join(', ') : str(o.keywords),
    category: namesOf(o.recipeCategory),
    cuisine: namesOf(o.recipeCuisine),
  };
}

function lenientParse(s: string): unknown {
  const cleaned = s
    .replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    // raw control characters inside strings (common breakage) → spaces
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    // Literal newlines inside strings
    try {
      return JSON.parse(cleaned.replace(/\r?\n/g, ' '));
    } catch {
      return undefined;
    }
  }
}

/** All JSON-LD Recipe objects in an HTML page (best = most complete first). */
export function parseRecipeJsonLd(html: string): JsonLdRecipe[] {
  const $ = cheerio.load(html);
  const recipes: JsonLdRecipe[] = [];
  $('script[type="application/ld+json"], script[type="application/json+ld"]').each((_, el) => {
    const data = lenientParse($(el).text());
    for (const node of findRecipeNodes(data)) recipes.push(recipeFromNode(node));
  });
  const score = (r: JsonLdRecipe) => r.ingredients.length + r.instructions.reduce((a, s) => a + s.steps.length, 0) + (r.name ? 1 : 0);
  return recipes.sort((a, b) => score(b) - score(a));
}

/** "Good" = enough structure that the page text isn't needed. */
export function isGoodJsonLd(r: JsonLdRecipe | undefined): r is JsonLdRecipe {
  return !!r && !!r.name && r.ingredients.length >= 2 && r.instructions.some((s) => s.steps.length >= 1);
}

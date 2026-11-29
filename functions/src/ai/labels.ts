import type { Recipe, RecipeText } from '@shared/types';
import { callModel, fastModel, resolveClient, systemBlocks, toolInput } from './client';
import { labelListBlock, LABELS_SYSTEM } from './prompts';
import { LABELS_TOOL } from './schema';
import type { AiOptions, LabelLike } from './types';
import { filterLabelIds } from './validate';

/** Compact recipe summary for tagging (keeps the fast-model call cheap). */
export function recipeSummary(recipe: Pick<Recipe, 'text' | 'source'>): string {
  const t: RecipeText = recipe.text.en ?? recipe.text.de ?? recipe.text.original;
  const ings = t.ingredients.map((i) => i.name).slice(0, 40).join(', ');
  const steps = t.steps.join(' ').slice(0, 1500);
  return [
    `Title: ${t.title}`,
    recipe.text.original.title !== t.title ? `Original title: ${recipe.text.original.title}` : '',
    t.description ? `Description: ${t.description.slice(0, 300)}` : '',
    `Ingredients: ${ings}`,
    `Steps: ${steps}`,
    recipe.source?.name ? `Source: ${recipe.source.name}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Pick label ids for an existing recipe (backfill after a new label is approved).
 * Returns only ids of active labels in `labels`. The caller must still respect removedLabels.
 */
export async function assignLabels(
  recipe: Pick<Recipe, 'text' | 'source'>,
  labels: LabelLike[],
  opts: AiOptions = {},
): Promise<string[]> {
  const active = labels.filter((l) => !l.status || l.status === 'active');
  if (!active.length) return [];
  const res = await callModel(
    resolveClient(opts),
    {
      model: fastModel(opts),
      max_tokens: 400,
      system: systemBlocks(LABELS_SYSTEM, labelListBlock(active), opts),
      tools: [LABELS_TOOL],
      tool_choice: { type: 'tool', name: LABELS_TOOL.name },
      messages: [{ role: 'user', content: `<recipe>\n${recipeSummary(recipe)}\n</recipe>` }],
    },
    opts,
    'assignLabels',
  );
  const raw = toolInput(res, LABELS_TOOL.name) as { labels?: unknown } | undefined;
  return filterLabelIds(raw?.labels, active);
}

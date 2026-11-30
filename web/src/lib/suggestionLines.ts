import type { RecipeText, Suggestion } from '@shared/types';

type Meta = Partial<Pick<Suggestion['proposed'], 'servings' | 'prepMinutes' | 'cookMinutes' | 'totalMinutes' | 'labels' | 'source'>>;

const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const str = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');

/** Flattens the editable parts of a recipe into comparable lines (tolerates incomplete suggestion data). */
export function recipeLines(text: RecipeText | undefined, meta: Meta, labelText: (id: string) => string): string[] {
  if (!text || typeof text !== 'object') return [];
  const src = meta.source && typeof meta.source === 'object' ? meta.source : undefined;
  return [
    `# ${str(text.title)}`,
    ...(text.description ? [str(text.description)] : []),
    ...arr<RecipeText['ingredients'][number]>(text.ingredients).map(
      (i) => `• ${[i?.amount ?? '', i?.unit ?? '', str(i?.name), i?.note ? `(${str(i.note)})` : ''].filter(Boolean).join(' ')}`,
    ),
    ...arr<string>(text.steps).map((s, k) => `${k + 1}. ${str(s)}`),
    ...(text.notes ? [`✎ ${str(text.notes)}`] : []),
    `⏲ ${meta.servings ?? '–'} / ${meta.prepMinutes ?? '–'} / ${meta.cookMinutes ?? '–'} / ${meta.totalMinutes ?? '–'}`,
    `🏷 ${arr<string>(meta.labels).map(labelText).join(', ')}`,
    `↗ ${src ? [src.name, src.author, src.url].filter(Boolean).map(str).join(' · ') : ''}`,
  ];
}

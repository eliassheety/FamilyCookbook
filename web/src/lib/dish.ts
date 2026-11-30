// Which painted dish (and enamel tint) stands in for a recipe that has no photo.
// Labels decide first (dish type, cuisine refinements), the title is a weaker hint,
// then cooking method and diet / main ingredient; the steaming enamel pot is the fallback.

export type Dish =
  | 'hummus'
  | 'soup'
  | 'stew'
  | 'salad'
  | 'manakish'
  | 'bread'
  | 'rice'
  | 'pasta'
  | 'skewers'
  | 'chicken'
  | 'fish'
  | 'schnitzel'
  | 'cake'
  | 'kipferl'
  | 'baklava'
  | 'tea'
  | 'breakfast';
export type DishTone = 'cobalt' | 'saffron' | 'sumac' | 'herb';

export const DISHES: readonly Dish[] = [
  'hummus', 'soup', 'stew', 'salad', 'manakish', 'bread', 'rice', 'pasta', 'skewers',
  'chicken', 'fish', 'schnitzel', 'cake', 'kipferl', 'baklava', 'tea', 'breakfast',
];

export const DISH_TONE: Record<Dish, DishTone> = {
  hummus: 'herb',
  salad: 'herb',
  manakish: 'herb',
  schnitzel: 'herb',
  soup: 'saffron',
  stew: 'saffron',
  bread: 'saffron',
  rice: 'saffron',
  skewers: 'saffron',
  chicken: 'saffron',
  breakfast: 'saffron',
  pasta: 'cobalt',
  fish: 'cobalt',
  baklava: 'cobalt',
  tea: 'cobalt',
  cake: 'sumac',
  kipferl: 'sumac',
};

/** The steaming enamel pot – "something warm from the family kitchen" – when nothing more specific fits. */
export const DEFAULT_DISH: Dish = 'stew';

type Rule = [labels: string[], dish: Dish];
const LEVANT = ['lebanese', 'middle-eastern', 'turkish'];
const ALPINE = ['austrian', 'german'];

/** 1. Cuisine-specific refinements of a dish type (all listed groups must match: one label from each). */
const REFINED: [groups: string[][], dish: Dish][] = [
  [[LEVANT, ['bread-baking']], 'manakish'],
  [[LEVANT, ['sweets', 'dessert', 'cake', 'cookies']], 'baklava'],
];
/** 2. Specific dish types. */
const BY_TYPE: Rule[] = [
  [['drink'], 'tea'],
  [['soup'], 'soup'],
  [['salad'], 'salad'],
  [['mezze', 'sauce-dip'], 'hummus'],
  [['cookies'], 'kipferl'],
  [['cake'], 'cake'],
  [['breakfast'], 'breakfast'],
  [['bread-baking'], 'bread'],
];
// 3. the title (see dishFromTitle)
/** 4. Broad types and cuisine + main-ingredient hints. */
const BROAD: [groups: string[][], dish: Dish][] = [
  [[['sweets', 'dessert']], 'cake'],
  [[['starter', 'snack']], 'hummus'],
  [[ALPINE, ['meat']], 'schnitzel'],
  [[LEVANT, ['meat', 'minced-meat']], 'skewers'],
];
/** 5. Cooking method. */
const BY_METHOD: Rule[] = [
  [['grill', 'bbq'], 'skewers'],
  [['one-pot', 'slow-cooker'], 'stew'],
];
/** 6. Diet / main ingredient. */
const BY_INGREDIENT: Rule[] = [
  [['fish'], 'fish'],
  [['chicken'], 'chicken'],
  [['pasta'], 'pasta'],
  [['rice', 'bulgur'], 'rice'],
  [['chickpeas'], 'hummus'],
  [['chocolate'], 'cake'],
  [['italian'], 'pasta'],
];

/**
 * Title keywords, first match in table order wins (dish forms before ingredients, so
 * "Hühnersuppe" is a soup and "Nudelsalat" a salad). Matched against the lower-cased title with
 * Arabic diacritics and tatweel removed. Keywords of up to 3 letters must stand as a whole word (an Arabic
 * one may carry the article ال); a leading ^ means "at the start of a word" ("Reisfleisch", not "Preiselbeeren").
 */
export const TITLE_KEYWORDS: [keywords: string[], dish: Dish][] = [
  [['hummus', 'humus', 'hommos', 'حمص', 'متبل', 'بابا غنوج', 'mutabbal', 'baba ganoush', 'labneh', 'لبنة'], 'hummus'],
  [['manakish', 'manaeesh', 'manousheh', 'مناقيش', 'منقوشة', 'منقوشه', 'fladenbrot', '^pita', 'flatbread'], 'manakish'],
  [['tabbouleh', 'taboulé', 'tabouleh', 'fattoush', 'fattusch', 'تبولة', 'تبوله', 'فتوش', 'سلطة', 'salat', 'salad'], 'salad'],
  [['suppe', 'soup', 'شوربة', 'شوربه', 'حساء', 'brühe', 'consommé'], 'soup'],
  [['schnitzel', 'شنيتزل', 'cordon bleu', 'backhendl', 'paniert'], 'schnitzel'],
  [['kipferl', 'kekse', 'plätzchen', 'cookie', 'lebkuchen', 'busserl', 'كعك', 'معمول', 'بسكويت'], 'kipferl'],
  [['baklava', 'baklawa', 'بقلاوة', 'بقلاوه', 'knafeh', 'كنافة', 'نمورة'], 'baklava'],
  [['gugelhupf', 'kuchen', 'torte', 'cake', 'strudel', 'schmarrn', 'كيك', 'كيكة', 'تورتة', 'muffin'], 'cake'],
  [['kebab', 'kebap', 'kofta', 'köfte', 'spieß', 'spiess', 'skewer', 'كباب', 'كفتة', 'مشاوي', 'طاووق', 'شقف', 'كبة', 'kibbeh', 'kibbe', 'cevapcici', 'ćevapčići'], 'skewers'],
  [['frühstück', 'breakfast', 'spiegelei', 'rührei', 'omelett', 'shakshuka', 'فطور', 'عجة', 'بيض'], 'breakfast'],
  [['brot', 'semmel', 'weckerl', 'zopf', 'bread', 'خبز'], 'bread'],
  [['tee', 'tea', 'kaffee', 'coffee', 'شاي', 'قهوة', 'جلاب', 'limonade', 'smoothie', 'سحلب'], 'tea'],
  [['gulasch', 'eintopf', 'goulash', 'stew', 'يخنة', 'طبخة'], 'stew'],
  [['fisch', 'lachs', 'forelle', 'zander', 'fish', 'salmon', 'سمك', 'سمكة', 'صيادية'], 'fish'],
  [['hendl', 'huhn', 'hähnchen', 'hühner', 'chicken', 'دجاج', 'فروج', 'جاج'], 'chicken'],
  [['risotto', 'pilaw', 'pilaf', '^reis', 'rice', 'رز', 'أرز', 'ارز', 'مجدرة', 'مقلوبة', 'كبسة'], 'rice'],
  [['nudel', 'pasta', 'spaghetti', 'lasagne', 'penne', 'spätzle', 'معكرونة', 'مكرونة'], 'pasta'],
];

const ARABIC_MARKS = /[ً-ٰٟـ]/g;
const normalise = (s: string) => s.toLowerCase().replace(ARABIC_MARKS, '').replace(/[إأآ]/g, 'ا');

export function dishFromTitle(title: string | undefined | null): Dish | null {
  if (!title) return null;
  const t = normalise(title);
  const words = new Set(t.split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  for (const [keywords, dish] of TITLE_KEYWORDS) {
    for (const k of keywords) {
      const key = normalise(k.replace(/^\^/, ''));
      const hit = k.startsWith('^')
        ? [...words].some((w) => w.startsWith(key))
        : [...key].length <= 3
          ? words.has(key) || words.has('ال' + key)
          : t.includes(key);
      if (hit) return dish;
    }
  }
  return null;
}

export function dishFor(labels: readonly string[], title?: string | null): { dish: Dish; tone: DishTone } {
  const has = new Set(labels);
  const out = (dish: Dish) => ({ dish, tone: DISH_TONE[dish] });
  const all = (groups: string[][]) => groups.every((g) => g.some((id) => has.has(id)));
  const any = (rules: Rule[]) => rules.find(([ids]) => ids.some((id) => has.has(id)))?.[1];

  const refined = REFINED.find(([g]) => all(g))?.[1] ?? any(BY_TYPE);
  if (refined) return out(refined);
  const fromTitle = dishFromTitle(title);
  if (fromTitle) return out(fromTitle);
  const rest = BROAD.find(([g]) => all(g))?.[1] ?? any(BY_METHOD) ?? any(BY_INGREDIENT);
  return out(rest ?? DEFAULT_DISH);
}

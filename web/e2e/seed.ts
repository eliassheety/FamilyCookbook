// Seeds the Firebase emulators with a realistic family cookbook for the mobile checks.
// Talks to the emulator REST APIs with the admin bypass token ("Bearer owner") — no firebase-admin needed.
// Usage: node e2e/seed.ts   (emulators must be running)
import sharp from 'sharp';
import { DEFAULT_LABELS } from '../../shared/labels.seed.ts';
import { BUCKET, HOST, LANGS, PASSWORD, PORTS, PROJECT_ID, userEmail, userUid, type Lang, type Role } from './env.ts';

const OWNER = { Authorization: 'Bearer owner' };
const FS = `http://${HOST}:${PORTS.firestore}`;
const DOCS = `projects/${PROJECT_ID}/databases/(default)/documents`;

// ───────────── Firestore REST encoding ─────────────
type V = unknown;
function enc(v: V): Record<string, unknown> {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  return { mapValue: { fields: fields(v as Record<string, V>) } };
}
const fields = (o: Record<string, V>) => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== undefined).map(([k, x]) => [k, enc(x)]));

const writes: { path: string; data: Record<string, V> }[] = [];
const put = (path: string, data: Record<string, V>) => writes.push({ path, data });

async function req(url: string, init: RequestInit & { headers?: Record<string, string> } = {}) {
  const res = await fetch(url, { ...init, headers: { ...OWNER, ...(init.headers ?? {}) } });
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${url} → ${res.status} ${await res.text()}`);
  return res;
}

async function commit() {
  for (let i = 0; i < writes.length; i += 400) {
    const chunk = writes.slice(i, i + 400).map((w) => ({ update: { name: `${DOCS}/${w.path}`, fields: fields(w.data) } }));
    await req(`${FS}/v1/${DOCS}:commit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: chunk }) });
  }
}

async function createUser(uid: string, email: string, displayName: string) {
  await req(`http://${HOST}:${PORTS.auth}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ localId: uid, email, password: PASSWORD, displayName, emailVerified: true }),
  });
}

async function upload(path: string, data: Buffer) {
  await req(`http://${HOST}:${PORTS.storage}/upload/storage/v1/b/${BUCKET}/o?uploadType=media&name=${encodeURIComponent(path)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg' },
    body: new Uint8Array(data),
  });
}

/** A plate of food as JPEG (no binary fixtures in the repo). */
async function dish([bg, food, garnish]: [string, string, string], w = 1200, h = 900): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><defs><radialGradient id="g"><stop offset="0" stop-color="${food}"/><stop offset="1" stop-color="${bg}"/></radialGradient></defs><rect width="1200" height="900" fill="${bg}"/><circle cx="600" cy="460" r="380" fill="#f3f5f8"/><circle cx="600" cy="460" r="370" fill="none" stroke="#2347b5" stroke-width="14"/><circle cx="600" cy="460" r="290" fill="url(#g)"/><circle cx="520" cy="400" r="40" fill="${garnish}"/><circle cx="690" cy="520" r="34" fill="${garnish}"/><circle cx="640" cy="360" r="22" fill="${garnish}"/></svg>`;
  return sharp(Buffer.from(svg)).resize(w, h).jpeg({ quality: 78 }).toBuffer();
}
/** A "handwritten notebook page" scan (portrait). */
async function page(lines: string[]): Promise<Buffer> {
  const text = lines.map((l, i) => `<text x="60" y="${140 + i * 70}" font-family="serif" font-size="44" fill="#1d2b6b">${l}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200"><rect width="900" height="1200" fill="#fbf6e6"/>${Array.from({ length: 16 }, (_, i) => `<line x1="40" x2="860" y1="${150 + i * 70}" y2="${150 + i * 70}" stroke="#b8c6e6"/>`).join('')}${text}</svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 70 }).toBuffer();
}

// ───────────── Content ─────────────
const now = Date.now();
const daysAgo = (d: number) => new Date(now - d * 86_400_000 - 3_600_000);

type Ing = [number | null, string | null, string, string, string, string?]; // amount, unit, de, en, ar, group(de)
const BASIC: Ing[] = [
  [500, 'g', 'Mehl (glatt)', 'Plain flour', 'طحين'],
  [250, 'ml', 'Milch', 'Milk', 'حليب'],
  [2, 'pc', 'Eier', 'Eggs', 'بيض'],
  [1, 'pinch', 'Salz', 'Salt', 'ملح'],
  [2, 'tbsp', 'Olivenöl', 'Olive oil', 'زيت زيتون'],
];
const LONG: Ing[] = [
  [250, 'g', 'Topfen (20 %)', 'Quark (20 %)', 'جبنة قريش', 'Für die Fülle'],
  [2, 'pc', 'Eidotter', 'Egg yolks', 'صفار بيض', 'Für die Fülle'],
  [60, 'g', 'Staubzucker', 'Icing sugar', 'سكر بودرة', 'Für die Fülle'],
  [1, 'pc', 'Bio-Zitrone, abgeriebene Schale', 'Organic lemon, grated zest', 'قشر ليمونة مبشور', 'Für die Fülle'],
  [1, 'pack', 'Vanillezucker', 'Vanilla sugar', 'سكر فانيليا', 'Für die Fülle'],
  [40, 'g', 'Rosinen, in Rum eingeweicht', 'Raisins soaked in rum', 'زبيب منقوع بالروم', 'Für die Fülle'],
  [160, 'g', 'Mehl (glatt)', 'Plain flour', 'طحين', 'Für die Palatschinken'],
  [300, 'ml', 'Milch', 'Milk', 'حليب', 'Für die Palatschinken'],
  [2, 'pc', 'Eier', 'Eggs', 'بيض', 'Für die Palatschinken'],
  [1, 'pinch', 'Salz', 'Salt', 'ملح', 'Für die Palatschinken'],
  [30, 'g', 'Butterschmalz zum Herausbacken', 'Clarified butter for frying', 'سمنة للقلي', 'Für die Palatschinken'],
  [500, 'g', 'Marillen (Aprikosen), entkernt und geviertelt', 'Apricots, pitted and quartered', 'مشمش منزوع النوى ومقطّع أرباع', 'Für den Marillenröster'],
  [80, 'g', 'Kristallzucker', 'Granulated sugar', 'سكر', 'Für den Marillenröster'],
  [1, 'pc', 'Zimtstange', 'Cinnamon stick', 'عود قرفة', 'Für den Marillenröster'],
  [2, 'cl', 'Marillenschnaps (optional)', 'Apricot brandy (optional)', 'عرق مشمش (اختياري)', 'Für den Marillenröster'],
  [125, 'ml', 'Sauerrahm für den Guss', 'Sour cream for the topping', 'قشطة حامضة للتغطية', 'Zum Überbacken'],
  [1, 'pc', 'Ei für den Guss', 'Egg for the topping', 'بيضة للتغطية', 'Zum Überbacken'],
  [null, null, 'Staubzucker zum Bestreuen', 'Icing sugar for dusting', 'سكر بودرة للرش', 'Zum Überbacken'],
];
// Pizza dough with everything the amount/unit parser handles: decimals, fractions, ranges, count units.
const PIZZA: Ing[] = [
  [500, 'g', 'Mehl (Type 00)', 'Flour (type 00)', 'طحين'],
  [1, 'cube', 'Germ (frische Hefe)', 'Fresh yeast', 'خميرة طازة'],
  [1.5, 'tsp', 'Salz', 'Salt', 'ملح'],
  [0.25, 'tsp', 'Zucker', 'Sugar', 'سكر'],
  [2, 'tbsp', 'Olivenöl', 'Olive oil', 'زيت زيتون'],
  [325, 'ml', 'lauwarmes Wasser', 'Lukewarm water', 'مي فاترة'],
  [1, 'knifetip', 'Oregano, getrocknet', 'Dried oregano', 'زعتر بري ناشف'],
  [2, 'clove', 'Knoblauch', 'Garlic', 'توم'],
];
const PIZZA_TITLE: Record<Lang, string> = { de: 'Pizzateig nach Neapler Art', en: 'Neapolitan pizza dough', ar: 'عجينة بيتزا نابوليتانية' };

const GROUP: Record<string, [string, string]> = {
  'Für die Fülle': ['For the filling', 'للحشوة'],
  'Für die Palatschinken': ['For the pancakes', 'للكريب'],
  'Für den Marillenröster': ['For the apricot compote', 'لمربى المشمش'],
  'Zum Überbacken': ['To bake on top', 'للتحمير بالفرن'],
};
const STEPS: Record<Lang, string[]> = {
  de: [
    'Für den Teig Mehl, Milch, Eier und Salz glatt rühren und 20 Minuten rasten lassen.',
    'In einer beschichteten Pfanne mit wenig Butterschmalz dünne Palatschinken herausbacken.',
    'Für die Fülle Topfen mit Eidottern, Zucker, Zitronenschale und Rosinen cremig rühren; die Fülle auf die Palatschinken streichen, einrollen und in eine befettete Auflaufform schichten.',
    'Sauerrahm mit Ei verquirlen, darübergießen und bei 180 °C Ober-/Unterhitze etwa 25 Minuten goldbraun überbacken.',
    'Inzwischen die Marillen mit Zucker und Zimtstange bei mittlerer Hitze 10–12 Minuten rösten, bis sie weich sind, aber nicht zerfallen.',
  ],
  en: [
    'Whisk flour, milk, eggs and salt into a smooth batter and let it rest for 20 minutes.',
    'Fry thin pancakes in a non-stick pan with a little clarified butter.',
    'Beat the quark with yolks, sugar, lemon zest and raisins; spread on the pancakes, roll up and layer in a greased baking dish.',
    'Whisk sour cream with the egg, pour over and bake at 180 °C for about 25 minutes until golden.',
    'Meanwhile cook the apricots with sugar and the cinnamon stick over medium heat for 10–12 minutes until soft but not falling apart.',
  ],
  ar: [
    'اخلطي الطحين والحليب والبيض والملح حتى يصير الخليط ناعم، واتركيه يرتاح ٢٠ دقيقة.',
    'اقلي كريب رقيق بمقلاة غير لاصقة مع شوية سمنة.',
    'اخفقي الجبنة مع الصفار والسكر وقشر الليمون والزبيب، ادهني الكريب ولفّيه وصفّيه بصينية مدهونة.',
    'اخفقي القشطة مع البيضة، كبّيها فوق وحطّي الصينية بالفرن على ١٨٠ درجة حوالي ٢٥ دقيقة لحتى يحمرّ.',
    'بهالوقت طبخي المشمش مع السكر وعود القرفة على نار وسط ١٠–١٢ دقيقة لحتى يطرى بس ما يتفتّت.',
  ],
};

function text(lang: Lang, title: string, ings: Ing[], opts: { description?: string; notes?: string } = {}) {
  const li = lang === 'de' ? 2 : lang === 'en' ? 3 : 4;
  return {
    title,
    description: opts.description,
    ingredients: ings.map((i) => ({
      ...(ings === PIZZA && i[1] === 'tbsp' ? { amountMax: 3 } : {}),
      amount: i[0],
      unit: i[1],
      name: i[li] as string,
      group: i[5] ? (lang === 'de' ? i[5] : GROUP[i[5]][lang === 'en' ? 0 : 1]) : undefined,
    })),
    steps: STEPS[lang].slice(0, ings === LONG ? 5 : 3),
    notes: opts.notes,
  };
}

type R = {
  id: string; days: number; by: string; lang: 'de' | 'ar' | 'ar-Latn'; titles: Partial<Record<Lang | 'o', string>>; labels: string[];
  mins?: number; cooked?: number; img?: [string, string, string]; src: Record<string, string>; long?: boolean; originals?: number; flags?: boolean; deleted?: boolean;
};
const AUTH = {
  elias: { uid: 'author-elias', email: 'elias@example.com', name: 'Elias', lang: 'de' as Lang },
  hilde: { uid: 'author-hilde', email: 'hilde@example.com', name: 'Oma Hilde', lang: 'de' as Lang },
  sara: { uid: 'author-sara', email: 'sara@example.com', name: 'سارة', lang: 'ar' as Lang },
};
const RECIPES: R[] = [
  { id: 'topfenpalatschinken', days: 1, by: 'hilde', lang: 'de', long: true, originals: 3, flags: true, titles: { o: 'Topfenpalatschinken mit Marillenröster', en: 'Baked quark crêpes with roasted apricots', ar: 'كريب بالجبنة مع مشمش محمّص' }, labels: ['dessert', 'sweets', 'austrian', 'oven', 'kids-favourite', 'summer', 'elaborate', 'make-ahead', 'birthday'], mins: 95, cooked: 4, img: ['#c98a2b', '#f4d58d', '#f39c34'], src: { type: 'photo', name: 'Omas Heft, Seite 42' } },
  { id: 'mjaddara', days: 2, by: 'sara', lang: 'ar', titles: { o: 'مجدّرة', de: 'Mujaddara (Linsen mit Reis und Röstzwiebeln)', en: 'Mujaddara' }, labels: ['main-course', 'lebanese', 'vegan', 'lentils', 'rice', 'weekday'], mins: 50, src: { type: 'photo', name: 'Teta Mariam' } },
  { id: 'kipferl', days: 2, by: 'hilde', lang: 'de', titles: { o: 'Vanillekipferl', en: 'Vanilla crescents', ar: 'كعك الفانيلا' }, labels: ['cookies', 'sweets', 'austrian', 'christmas', 'make-ahead'], mins: 75, cooked: 3, img: ['#d9b37a', '#f6e3b4', '#fff7e0'], src: { type: 'photo', name: 'Omas Heft' } },
  { id: 'airfryer-chicken', days: 3, by: 'elias', lang: 'de', titles: { o: 'Knusprige Airfryer-Hendlhaxerl', en: 'Crispy air-fryer drumsticks', ar: 'أفخاذ دجاج مقرمشة بالقلّاية الهوائية' }, labels: ['main-course', 'chicken', 'airfryer', 'quick', 'weekday', 'kids-favourite'], mins: 25, src: { type: 'url', url: 'https://www.instagram.com/p/abc' } },
  { id: 'tabbouleh', days: 5, by: 'sara', lang: 'ar', titles: { o: 'تبّولة', de: 'Taboulé', en: 'Tabbouleh' }, labels: ['salad', 'lebanese', 'vegan', 'vegetarian', 'quick', 'summer', 'no-cook', 'bulgur'], mins: 25, cooked: 5, img: ['#2f5d2a', '#8cc152', '#d9412b'], src: { type: 'text', name: 'Teta Mariam' } },
  { id: 'bircher', days: 8, by: 'elias', lang: 'de', titles: { o: 'Bircher-Müsli-Frühstücksgläser mit Heidelbeerkompott', en: 'Bircher muesli jars with blueberry compote', ar: 'برطمانات بيرشر موسلي مع كومبوت التوت' }, labels: ['breakfast', 'quick', 'no-cook', 'make-ahead', 'vegetarian'], mins: 10, src: { type: 'manual' } },
  { id: 'fattoush', days: 12, by: 'sara', lang: 'ar', titles: { o: 'فتّوش', de: 'Fattoush', en: 'Fattoush' }, labels: ['salad', 'lebanese', 'vegetarian', 'ramadan', 'quick'], mins: 20, cooked: 2, src: { type: 'text' } },
  { id: 'warak-enab', days: 15, by: 'sara', lang: 'ar-Latn', titles: { o: 'Warak 3enab b zeit', de: 'Gefüllte Weinblätter mit Reis und Zitrone', en: 'Stuffed vine leaves with rice and lemon', ar: 'ورق عنب بزيت' }, labels: ['mezze', 'lebanese', 'vegan', 'rice', 'elaborate', 'party'], mins: 150, img: ['#3d5a1e', '#9bb35a', '#f2e14b'], src: { type: 'text', name: 'WhatsApp von Tante Rima' } },
  { id: 'lebkuchen', days: 20, by: 'hilde', lang: 'de', titles: { o: 'Lebkuchen', en: 'Gingerbread', ar: 'كعك الزنجبيل' }, labels: ['cookies', 'christmas', 'german', 'make-ahead', 'sweets'], mins: 90, src: { type: 'photo', name: 'Omas Heft' } },
  { id: 'hummus', days: 25, by: 'sara', lang: 'ar', titles: { o: 'حمّص بطحينة', de: 'Hummus mit Tahini', en: 'Hummus with tahini' }, labels: ['mezze', 'lebanese', 'vegan', 'vegetarian', 'quick', 'chickpeas', 'party'], mins: 15, cooked: 3, src: { type: 'text' } },
  { id: 'manakish', days: 30, by: 'sara', lang: 'ar', titles: { o: 'منقوشة زعتر', de: 'Manakish mit Zaatar', en: "Za'atar manakish" }, labels: ['breakfast', 'bread-baking', 'lebanese', 'oven', 'vegetarian'], mins: 120, cooked: 6, img: ['#8a5a1f', '#e6c27a', '#4d6b2a'], src: { type: 'text' } },
  { id: 'schnitzel', days: 40, by: 'elias', lang: 'de', titles: { o: 'Wiener Schnitzel', en: 'Wiener schnitzel', ar: 'شنيتزل فييني' }, labels: ['main-course', 'austrian', 'meat', 'kids-favourite', 'stovetop'], mins: 30, cooked: 7, img: ['#9a5b14', '#f0b44c', '#f2e14b'], src: { type: 'url', url: 'https://www.chefkoch.de/rezepte/1/schnitzel.html' } },
  { id: 'samke', days: 45, by: 'sara', lang: 'ar', titles: { o: 'سمكة حرّة', de: 'Samke Harra (scharfer Fisch)', en: 'Samke harra (spicy fish)' }, labels: ['main-course', 'fish', 'lebanese', 'oven'], mins: 55, src: { type: 'text' } },
  { id: 'kaiserschmarrn', days: 60, by: 'hilde', lang: 'de', titles: { o: 'Kaiserschmarrn', en: 'Kaiserschmarrn (shredded pancake)', ar: 'كايزرشمارن' }, labels: ['sweets', 'dessert', 'austrian', 'kids-favourite', 'quick', 'stovetop'], mins: 25, cooked: 2, src: { type: 'photo', name: 'Omas Heft' } },
  { id: 'jallab', days: 80, by: 'sara', lang: 'ar', titles: { o: 'جلّاب', de: 'Jallab', en: 'Jallab' }, labels: ['drink', 'lebanese', 'ramadan', 'summer'], mins: 5, src: { type: 'text' } },
  { id: 'adas', days: 90, by: 'sara', lang: 'ar', titles: { o: 'شوربة عدس', de: 'Rote Linsensuppe', en: 'Red lentil soup' }, labels: ['soup', 'lebanese', 'ramadan', 'winter', 'lentils', 'vegan', 'one-pot'], mins: 40, cooked: 4, src: { type: 'text' } },
  { id: 'gulasch', days: 100, by: 'hilde', lang: 'de', titles: { o: 'Erdäpfelgulasch', en: 'Potato goulash', ar: 'غولاش بطاطا' }, labels: ['main-course', 'austrian', 'potatoes', 'one-pot', 'winter', 'weekday'], mins: 60, src: { type: 'photo', name: 'Omas Heft' } },
  { id: 'rindsuppe', days: 120, by: 'hilde', lang: 'de', titles: { o: 'Klare Rindsuppe mit Frittaten und Schnittlauch', en: 'Clear beef broth with pancake strips', ar: 'شوربة لحم صافية مع شرائح الكريب' }, labels: ['soup', 'austrian', 'meat', 'winter', 'elaborate'], mins: 210, src: { type: 'photo', name: 'Omas Heft' } },
  { id: 'trashed-torte', days: 130, by: 'elias', lang: 'de', deleted: true, titles: { o: 'Misslungene Sachertorte (Versuch 1)', en: 'Failed Sacher torte (attempt 1)', ar: 'كيكة زاخر (المحاولة الأولى)' }, labels: ['cake', 'austrian'], mins: 120, src: { type: 'manual' } },
];

const PROPOSED_LABELS = [
  { id: 'marillen', category: 'ingredient', names: { de: 'Marillen', en: 'Apricots', ar: 'مشمش' }, proposedFor: 'topfenpalatschinken' },
  { id: 'weinblaetter', category: 'ingredient', names: { de: 'Weinblätter', en: 'Vine leaves', ar: 'ورق عنب' }, proposedFor: 'warak-enab' },
  { id: 'festtagsmenue', category: 'occasion', names: { de: 'Festtagsmenü für die ganze Großfamilie', en: 'Holiday menu for the whole extended family', ar: 'سفرة العيد للعيلة الكبيرة كلها' }, proposedFor: 'rindsuppe' },
];

export async function seed(): Promise<void> {
  const t0 = Date.now();
  // Fresh state every run.
  await req(`${FS}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, { method: 'DELETE' });
  await req(`http://${HOST}:${PORTS.auth}/emulator/v1/projects/${PROJECT_ID}/accounts`, { method: 'DELETE' });

  // ── people ──
  const testers: { uid: string; email: string; name: string; lang: Lang; role: Role }[] = [];
  const NAMES: Record<Role, Record<Lang, string>> = {
    admin: { de: 'Elisabeth Administratorin', en: 'Alex Admin', ar: 'إلياس المدير' },
    member: { de: 'Maximilian Mitglied', en: 'Morgan Member', ar: 'مريم العضوة' },
    stranger: { de: 'Fremde Person', en: 'Stranger', ar: 'شخص غريب' },
  };
  for (const role of ['admin', 'member', 'stranger'] as Role[])
    for (const lang of LANGS) testers.push({ uid: userUid(role, lang), email: userEmail(role, lang), name: NAMES[role][lang], lang, role });
  const people = [...Object.values(AUTH).map((a) => ({ ...a, role: a.uid === 'author-elias' ? ('admin' as Role) : ('member' as Role) })), ...testers];
  await Promise.all(people.map((p) => createUser(p.uid, p.email, p.name)));
  for (const p of people) {
    if (p.role !== 'stranger') put(`members/${p.email}`, { email: p.email, role: p.role, uid: p.uid, displayName: p.name, addedAt: daysAgo(200), addedBy: 'bootstrap' });
    put(`users/${p.uid}`, { email: p.email, displayName: p.name, language: p.lang, createdAt: daysAgo(200) });
  }

  // ── labels ──
  for (const l of DEFAULT_LABELS) put(`labels/${l.id}`, { category: l.category, names: l.names, status: 'active', createdAt: daysAgo(300) });
  for (const l of PROPOSED_LABELS) put(`labels/${l.id}`, { category: l.category, names: l.names, status: 'proposed', proposedBy: 'ai', proposedFor: l.proposedFor, createdAt: daysAgo(1) });

  // ── recipes + images ──
  const uploads: Promise<void>[] = [];
  for (const r of RECIPES) {
    const by = AUTH[r.by as keyof typeof AUTH];
    const ings = r.long ? LONG : BASIC;
    const origLang: Lang = r.lang === 'de' ? 'de' : 'ar';
    const t: Record<string, unknown> = {
      original: text(origLang, r.titles.o!, ings, {
        description: r.long ? 'Omas Sonntagsklassiker – am besten mit frischen Wachauer Marillen aus dem eigenen Garten.' : undefined,
        notes: r.long ? 'Die Palatschinken lassen sich am Vortag backen; dann erst kurz vor dem Servieren füllen und überbacken.' : undefined,
      }),
    };
    for (const l of LANGS) if (r.titles[l] && !(l === origLang && r.lang !== 'ar-Latn')) t[l] = text(l, r.titles[l]!, ings);
    let mainImage: string | null = null;
    let thumbImage: string | null = null;
    if (r.img) {
      mainImage = `recipes/${r.id}/main.jpg`;
      thumbImage = `recipes/${r.id}/thumb.jpg`;
      uploads.push(dish(r.img).then((b) => upload(mainImage!, b)), dish(r.img, 600, 450).then((b) => upload(thumbImage!, b)));
    }
    const originalImages = Array.from({ length: r.originals ?? 0 }, (_, i) => `recipes/${r.id}/original/${i}.jpg`);
    originalImages.forEach((p, i) => uploads.push(page([`${r.titles.o} – Seite ${i + 1}`, '250 g Topfen, 2 Dotter', '60 g Staubzucker …']).then((b) => upload(p, b))));
    put(`recipes/${r.id}`, {
      originalLanguage: r.lang, text: t, servings: 4, prepMinutes: r.long ? 35 : null, cookMinutes: r.long ? 60 : null, totalMinutes: r.mins ?? null,
      labels: r.labels, removedLabels: [], manualLabels: [], source: r.src, addedBy: by.uid, addedByName: by.name,
      mainImage, thumbImage, thumbFor: mainImage, originalImages,
      flags: r.flags ? [{ field: 'ingredients[5].name', text: 'Rosinen', reason: 'Handschrift unklar', alternatives: ['Rosinen', 'Rasen'] }] : [],
      cookedCount: r.cooked ?? 0, commentCount: r.long ? 5 : (r.cooked ?? 0),
      createdAt: daysAgo(r.days), updatedAt: daysAgo(r.days), deletedAt: r.deleted ? daysAgo(3) : null, deletedBy: r.deleted ? by.uid : null, version: 2, visibility: 'family',
    });
  }

  // ── comments on the long recipe (with cooking photos, translations, a mention) ──
  const rid = 'topfenpalatschinken';
  const comments = [
    { id: 'c1', by: AUTH.sara, text: 'عملتها مبارح للولاد وما ضل شي! حطّيت مشمش مجفّف لأنه ما في طازة.', language: 'ar', tr: { de: 'Hab sie gestern für die Kinder gemacht und es blieb nichts übrig! Ich habe getrocknete Marillen genommen, weil es keine frischen gab.', en: 'Made them yesterday for the kids and nothing was left! I used dried apricots because there were no fresh ones.' }, photos: 3, days: 0.5 },
    { id: 'c2', by: AUTH.elias, text: '@Oma Hilde wie lange genau rasten lassen? Bei mir sind die ersten Palatschinken immer zerrissen.', language: 'de', tr: { en: '@Oma Hilde how long exactly to rest? My first pancakes always tore.', ar: '@Oma Hilde قدّيش لازم يرتاح بالضبط؟ أول كريب عندي دايمًا بيتمزّق.' }, photos: 0, days: 0.4, mentions: [AUTH.hilde.uid] },
    { id: 'c3', by: AUTH.hilde, text: 'Mindestens 20 Minuten, besser eine halbe Stunde. Und die Pfanne richtig heiß werden lassen!', language: 'de', tr: { en: 'At least 20 minutes, better half an hour. And let the pan get really hot!', ar: 'على الأقل ٢٠ دقيقة، والأحسن نص ساعة. وخلّي المقلاة تحمى منيح!' }, photos: 1, days: 0.3 },
    { id: 'c4', by: AUTH.elias, text: 'Donaudampfschifffahrtsgesellschaftskapitänsmützen-Test: sehr lange Wörter müssen sauber umbrechen.', language: 'de', tr: {}, photos: 0, days: 0.2 },
    { id: 'c5', by: AUTH.sara, text: 'Super Rezept 👍', language: 'de', tr: { en: 'Great recipe 👍', ar: 'وصفة كتير طيبة 👍' }, photos: 0, days: 0.1 },
  ];
  for (const c of comments) {
    const imagePaths = Array.from({ length: c.photos }, (_, i) => `comments/${rid}/${c.id}/${i}.jpg`);
    imagePaths.forEach((p, i) => uploads.push(dish(([['#c98a2b', '#f4d58d', '#f39c34'], ['#8a5a1f', '#e6c27a', '#4d6b2a'], ['#d9b37a', '#f6e3b4', '#fff7e0']] as const)[i % 3] as [string, string, string], 800, 600).then((b) => upload(p, b))));
    put(`recipes/${rid}/comments/${c.id}`, { authorUid: c.by.uid, authorName: c.by.name, text: c.text, language: c.language, translations: c.tr, imagePaths, mentions: c.mentions ?? [], createdAt: daysAgo(c.days), editedAt: null });
  }

  // ── open access requests ──
  put('accessRequests/req1', { email: 'cousine.lena.mit.langer.adresse@beispiel-familie.at', name: 'Lena Hofbauer-Schwarzenberger', note: 'Ich bin die Cousine von Elias und möchte Omas Rezepte für die Hochzeit sammeln.', type: 'referral', referredBy: AUTH.hilde.uid, referredByName: AUTH.hilde.name, status: 'open', createdAt: daysAgo(1) });
  put('accessRequests/req2', { email: 'rima@example.com', name: 'ريما', note: 'بدي شوف وصفات تيتا 🙏', type: 'self', requesterUid: 'stranger-ar', status: 'open', createdAt: daysAgo(2) });
  put('accessRequests/req3', { email: 'tom@example.com', type: 'self', requesterUid: 'stranger-en', status: 'open', createdAt: daysAgo(3) });

  // ── open suggestions ──
  const base = (id: string) => RECIPES.find((r) => r.id === id)!;
  const kipferl = base('kipferl');
  put('suggestions/s1', {
    recipeId: 'kipferl', suggestedBy: AUTH.sara.uid, suggestedByName: AUTH.sara.name, baseVersion: 2, status: 'open', createdAt: daysAgo(1),
    message: 'Bei uns kommen noch geriebene Haselnüsse dazu und weniger Zucker.',
    proposed: { text: { original: text('de', 'Vanillekipferl mit Haselnüssen', [...BASIC.slice(0, 3), [100, 'g', 'Haselnüsse, gerieben', 'Ground hazelnuts', 'بندق مطحون']]) }, servings: 6, prepMinutes: null, cookMinutes: null, totalMinutes: 80, labels: [...kipferl.labels, 'party'], source: kipferl.src },
  });
  const tab = base('tabbouleh');
  put('suggestions/s2', {
    recipeId: 'tabbouleh', suggestedBy: AUTH.elias.uid, suggestedByName: AUTH.elias.name, baseVersion: 2, status: 'open', createdAt: daysAgo(2),
    proposed: { text: { original: text('ar', 'تبّولة بالرمّان', BASIC) }, servings: 4, prepMinutes: null, cookMinutes: null, totalMinutes: 30, labels: tab.labels, source: tab.src },
  });

  // ── per tester: drafts, collections, favourites, import tokens ──
  for (const p of testers.filter((x) => x.role !== 'stranger')) {
    // A private "try first" recipe with fractions, ranges, count units and nutrition values.
    const pz = (lang: Lang) => text(lang, PIZZA_TITLE[lang], PIZZA);
    // (no Arabic version yet → the "Translate now" callout shows)
    put(`recipes/private-${p.uid}`, {
      originalLanguage: 'de', text: { original: pz('de'), en: pz('en') }, servings: 2, prepMinutes: 20, cookMinutes: 12, totalMinutes: 140,
      labels: ['bread-baking', 'oven', 'vegetarian'], removedLabels: [], manualLabels: [], source: { type: 'manual', name: 'Ausprobieren' },
      addedBy: p.uid, addedByName: p.name, mainImage: null, originalImages: [], flags: [], cookedCount: 0, commentCount: 0,
      createdAt: daysAgo(0.5), updatedAt: daysAgo(0.5), deletedAt: null, deletedBy: null, version: 1, visibility: 'private',
      nutrition: { perServing: { kcal: 1024, protein: 31.5, carbs: 182, sugar: 2.4, fat: 17.8, saturatedFat: 2.6, fiber: 7.9, salt: 3.12 }, source: 'ai', servings: 2, confidence: 'medium', updatedAt: daysAgo(0.5) },
    });
    // Two recipes found on one double page.
    put(`drafts/multi-${p.uid}`, {
      ownerUid: p.uid, status: 'ready', via: 'photo', createdAt: daysAgo(0.05), updatedAt: daysAgo(0.05),
      input: { imagePaths: [`recipes/${rid}/original/0.jpg`], note: 'Doppelseite aus dem Sacher-Kochbuch' },
      result: {
        originalLanguage: 'de', text: { original: pz('de'), en: pz('en'), ar: pz('ar') }, servings: 2, prepMinutes: 20, cookMinutes: 12, totalMinutes: 140,
        labels: ['bread-baking'], proposedLabels: [], source: { type: 'photo', name: 'Sacher-Kochbuch, S. 112–113' }, flags: [], imageUrl: null, isRecipe: true,
        warnings: [],
        recipes: [
          { originalLanguage: 'de', text: { original: pz('de'), en: pz('en'), ar: pz('ar') }, servings: 2, prepMinutes: 20, cookMinutes: 12, totalMinutes: 140, labels: ['bread-baking'], flags: [] },
          { originalLanguage: 'de', text: { original: text('de', 'Linzer Torte mit Ribiselmarmelade und Mandeln', BASIC), en: text('en', 'Linzer torte', BASIC), ar: text('ar', 'تورتة لينزر', BASIC) }, servings: 12, prepMinutes: null, cookMinutes: null, totalMinutes: 90, labels: ['cake', 'austrian'], flags: [] },
        ],
      },
    });
    put(`drafts/ready-${p.uid}`, {
      ownerUid: p.uid, status: 'ready', via: 'photo', createdAt: daysAgo(0.2), updatedAt: daysAgo(0.1),
      input: { imagePaths: [`recipes/${rid}/original/0.jpg`, `recipes/${rid}/original/1.jpg`], sourceName: 'Omas Heft, Seite 42', text: 'Topfenpalatschinken – siehe Foto. Marillen vom Nachbarn!' },
      result: {
        originalLanguage: 'de', text: { original: text('de', 'Topfenpalatschinken mit Marillenröster', LONG), en: text('en', 'Baked quark crêpes with roasted apricots', LONG), ar: text('ar', 'كريب بالجبنة مع مشمش محمّص', LONG) },
        servings: 4, prepMinutes: 35, cookMinutes: 60, totalMinutes: 95, labels: ['dessert', 'austrian', 'oven', 'sweets'], proposedLabels: [], source: { type: 'photo', name: 'Omas Heft, Seite 42' },
        flags: [{ field: 'ingredients[5].name', text: 'Rosinen, in Rum eingeweicht', reason: 'Handschrift unklar', alternatives: ['Rosinen', 'Rasen'] }],
        imageUrl: null, isRecipe: true, warnings: ['Seite 2 ist teilweise unscharf – bitte Mengen prüfen.'],
      },
      possibleDuplicates: [{ recipeId: rid, title: 'Topfenpalatschinken mit Marillenröster', reason: 'similar-title' }],
    });
    put(`drafts/voice-${p.uid}`, {
      ownerUid: p.uid, status: 'ready', via: 'voice', createdAt: daysAgo(0.05), updatedAt: daysAgo(0.04),
      input: { spoken: true, spokenLang: 'ar', sourceName: 'ماما' },
      result: {
        originalLanguage: 'ar',
        text: {
          original: text('ar', 'مجدرة بالرز والبصل المقرمش', BASIC),
          de: text('de', 'Mjadra mit Reis und Röstzwiebeln', BASIC),
          en: text('en', 'Mjadra with rice and crispy onions', BASIC),
        },
        servings: 4, prepMinutes: 15, cookMinutes: 40, totalMinutes: 55,
        labels: ['lebanese', 'vegan'], proposedLabels: [],
        source: { type: 'manual', name: 'ماما' },
        flags: [], imageUrl: null, isRecipe: true, warnings: [],
        transcript: 'يعني حطّي كبايتين عدس… لا لا كباية ونص مع 250 g Reis وملعقتين Olivenöl.\nUnd dann 3 Zwiebeln ganz dünn schneiden – قلي البصل منيح حتى يصير دهبي!\nآه نسيت قلّك، زيدي رشّة كمّون وملح حسب الذوق.',
      },
      possibleDuplicates: [],
    });
    put(`drafts/processing-${p.uid}`, { ownerUid: p.uid, status: 'processing', via: 'paste', input: { url: 'https://www.gutekueche.at/sehr-langer-link-zu-einem-rezept-fuer-marillenknoedel-aus-topfenteig' }, createdAt: daysAgo(0.01), updatedAt: daysAgo(0.01) });
    put(`drafts/failed-${p.uid}`, { ownerUid: p.uid, status: 'failed', via: 'paste', input: { text: 'Kein Rezept, nur Grüße aus dem Urlaub' }, error: 'Im Text wurde kein Rezept gefunden.', createdAt: daysAgo(1), updatedAt: daysAgo(1) });
    put(`collections/xmas-${p.uid}`, { ownerUid: p.uid, name: 'Weihnachtsbäckerei bei Oma Hilde in der Wachau', recipeIds: ['kipferl', 'lebkuchen', 'topfenpalatschinken'], sharedWith: [AUTH.hilde.uid], createdAt: daysAgo(10), updatedAt: daysAgo(2) });
    put(`collections/ramadan-${p.uid}`, { ownerUid: p.uid, name: 'سفرة رمضان', recipeIds: ['adas', 'fattoush', 'jallab', 'samke', 'mjaddara'], sharedWith: [], createdAt: daysAgo(20), updatedAt: daysAgo(5) });
    put(`collections/empty-${p.uid}`, { ownerUid: p.uid, name: 'Neu', recipeIds: [], sharedWith: [], createdAt: daysAgo(1), updatedAt: daysAgo(1) });
    for (const f of ['topfenpalatschinken', 'hummus', 'schnitzel']) put(`users/${p.uid}/favorites/${f}`, { createdAt: daysAgo(3) });
    put(`users/${p.uid}/importTokens/tok1`, { label: 'iPhone von Elisabeth (Kurzbefehl)', createdAt: daysAgo(30), lastUsedAt: daysAgo(2), revoked: false });
  }
  // A collection someone else shared with every tester.
  put('collections/shared-by-sara', { ownerUid: AUTH.sara.uid, name: 'مازة للعزايم', recipeIds: ['hummus', 'tabbouleh', 'warak-enab'], sharedWith: testers.map((x) => x.uid), createdAt: daysAgo(40), updatedAt: daysAgo(4) });

  await commit();
  await Promise.all(uploads);
  console.log(`[seed] ${RECIPES.length} recipes, ${people.length} users, ${writes.length} docs, ${uploads.length} files in ${Date.now() - t0} ms`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  seed().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

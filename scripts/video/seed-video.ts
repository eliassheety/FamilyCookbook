// Video-specific emulator overlay seed:
// - Uploads real editorial demo food photos (scripts/video/assets/) to the Storage emulator.
// - Enriches Hummus with authentic EN/DE/AR hummus ingredients + a handwritten original page so
//   servings scaling, language switching, and "Original pages" look genuine on camera.
// - Provides a deterministic stub for the photo-import draft (no external AI calls during recording).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOST, PORTS, PROJECT_ID, userUid } from '../../web/e2e/env.ts';

const DIR = dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = join(DIR, 'assets');
const FS = `http://${HOST}:${PORTS.firestore}`;
const ST = `http://${HOST}:${PORTS.storage}`;
const DOCS = `${FS}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const BUCKET = `${PROJECT_ID}.appspot.com`;
const OWNER = { Authorization: 'Bearer owner' };

function toVal(v: unknown): Record<string, unknown> {
  if (v === null) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toVal) } };
  if (typeof v === 'object') {
    const fields: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) if (val !== undefined) fields[k] = toVal(val);
    return { mapValue: { fields } };
  }
  throw new Error(`Unsupported Firestore value: ${typeof v}`);
}

function toFields(obj: Record<string, unknown>) {
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) fields[k] = toVal(v);
  return { fields };
}

async function req(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${init?.method ?? 'GET'} ${url} → ${res.status}: ${await res.text()}`);
  return res;
}

async function uploadAsset(storagePath: string, assetFilename: string) {
  const bytes = readFileSync(join(ASSETS_DIR, assetFilename));
  await req(`${ST}/upload/storage/v1/b/${BUCKET}/o?uploadType=media&name=${encodeURIComponent(storagePath)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg', ...OWNER },
    body: bytes,
  });
}

async function patchDoc(path: string, data: Record<string, unknown>) {
  const mask = Object.keys(data)
    .map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`)
    .join('&');
  await req(`${DOCS}/${path}?${mask}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...OWNER },
    body: JSON.stringify(toFields(data)),
  });
}

async function deleteDoc(path: string) {
  const res = await fetch(`${DOCS}/${path}`, { method: 'DELETE', headers: OWNER });
  if (!res.ok && res.status !== 404) throw new Error(`DELETE ${path} → ${res.status}`);
}

const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);

const HUMMUS_TEXT = {
  original: {
    title: 'حمّص بطحينة',
    description: 'حمّص كريمي لبناني بالطحينة والليمون وزيت الزيتون البلدي.',
    ingredients: [
      { amount: 400, unit: 'g', name: 'حمّص مسلوق' },
      { amount: 80, unit: 'g', name: 'طحينة' },
      { amount: 2, unit: 'tbsp', name: 'عصير حامض طازج' },
      { amount: 1, unit: 'clove', name: 'ثوم مهروس' },
      { amount: 3, unit: 'tbsp', name: 'زيت زيتون بلدي' },
      { amount: 1, unit: 'pinch', name: 'كمّون وملح' },
    ],
    steps: [
      'اطحني الحمّص المسلوق مع الثوم ومكعّبين ثلج لحتى يصير ناعم كتير.',
      'زيدي الطحينة وعصير الحامض والملح واخفقي منيح ليصير كريمي وأبيض.',
      'افرديه بالصحن وزيّنيه بزيت الزيتون البلدي وحبّات الحمّص والسماق.',
    ],
    notes: 'مكعّبات الثلج بتخلي الحمّص خفيف ولونه فاتح متل المطاعم.',
  },
  en: {
    title: 'Hummus with tahini',
    description: 'Silky Lebanese hummus with tahini, fresh lemon juice, and olive oil.',
    ingredients: [
      { amount: 400, unit: 'g', name: 'cooked chickpeas' },
      { amount: 80, unit: 'g', name: 'tahini' },
      { amount: 2, unit: 'tbsp', name: 'fresh lemon juice' },
      { amount: 1, unit: 'clove', name: 'garlic, minced' },
      { amount: 3, unit: 'tbsp', name: 'extra-virgin olive oil' },
      { amount: 1, unit: 'pinch', name: 'cumin & salt' },
    ],
    steps: [
      'Blend the cooked chickpeas with garlic and two ice cubes until completely smooth.',
      'Add tahini, fresh lemon juice, and salt, and whip until pale and creamy.',
      'Swirl onto a shallow plate and finish with olive oil, chickpeas, and sumac.',
    ],
    notes: 'Two ice cubes make the hummus extra fluffy and light.',
  },
  de: {
    title: 'Hummus mit Tahini',
    description: 'Cremiger libanesischer Hummus mit Tahini, Zitrone und Olivenöl.',
    ingredients: [
      { amount: 400, unit: 'g', name: 'gekochte Kichererbsen' },
      { amount: 80, unit: 'g', name: 'Tahini (Sesampaste)' },
      { amount: 2, unit: 'tbsp', name: 'frischer Zitronensaft' },
      { amount: 1, unit: 'clove', name: 'Knoblauchzehe' },
      { amount: 3, unit: 'tbsp', name: 'Olivenöl extra vergine' },
      { amount: 1, unit: 'pinch', name: 'Kreuzkümmel & Salz' },
    ],
    steps: [
      'Gekochte Kichererbsen mit Knoblauch und zwei Eiswürfeln fein pürieren.',
      'Tahini, Zitronensaft und Salz einrühren und cremig aufschlagen.',
      'Auf einem Teller verstreichen und mit Olivenöl, Kichererbsen und Sumach toppen.',
    ],
    notes: 'Die Eiswürfel machen den Hummus besonders hell und luftig.',
  },
};

export async function seedVideoOverlay(): Promise<void> {
  // Upload real editorial food photography to Storage emulator
  await Promise.all([
    uploadAsset('recipes/topfenpalatschinken/main.jpg', 'topfenpalatschinken.jpg'),
    uploadAsset('recipes/topfenpalatschinken/thumb.jpg', 'topfenpalatschinken.jpg'),
    uploadAsset('recipes/hummus/main.jpg', 'hummus.jpg'),
    uploadAsset('recipes/hummus/thumb.jpg', 'hummus.jpg'),
    uploadAsset('recipes/hummus/original/0.jpg', 'notebook_page.jpg'),
    uploadAsset('recipes/tabbouleh/main.jpg', 'tabbouleh.jpg'),
    uploadAsset('recipes/tabbouleh/thumb.jpg', 'tabbouleh.jpg'),
    uploadAsset('recipes/schnitzel/main.jpg', 'schnitzel.jpg'),
    uploadAsset('recipes/schnitzel/thumb.jpg', 'schnitzel.jpg'),
    uploadAsset('recipes/kaiserschmarrn/main.jpg', 'kaiserschmarrn.jpg'),
    uploadAsset('recipes/kaiserschmarrn/thumb.jpg', 'kaiserschmarrn.jpg'),
    uploadAsset('recipes/kaak-demo/main.jpg', 'kaak.jpg'),
  ]);

  // Give Hummus authentic ingredients, recent timestamp so it glows in "New", real photo + handwritten original page
  await patchDoc('recipes/hummus', {
    text: HUMMUS_TEXT,
    servings: 4,
    prepMinutes: 10,
    cookMinutes: 0,
    totalMinutes: 15,
    labels: ['mezze', 'lebanese', 'vegan', 'vegetarian', 'quick', 'chickpeas', 'party'],
    mainImage: 'recipes/hummus/main.jpg',
    thumbImage: 'recipes/hummus/thumb.jpg',
    thumbFor: 'recipes/hummus/main.jpg',
    originalImages: ['recipes/hummus/original/0.jpg'],
    source: { type: 'photo', name: 'Teta Mariam’s Notebook' },
    createdAt: daysAgo(1),
    updatedAt: daysAgo(1),
  });

  // Attach real photos to Kaiserschmarrn, Tabbouleh, Schnitzel, and Topfenpalatschinken
  await Promise.all([
    patchDoc('recipes/topfenpalatschinken', {
      mainImage: 'recipes/topfenpalatschinken/main.jpg',
      thumbImage: 'recipes/topfenpalatschinken/thumb.jpg',
      thumbFor: 'recipes/topfenpalatschinken/main.jpg',
    }),
    patchDoc('recipes/kaiserschmarrn', {
      mainImage: 'recipes/kaiserschmarrn/main.jpg',
      thumbImage: 'recipes/kaiserschmarrn/thumb.jpg',
      thumbFor: 'recipes/kaiserschmarrn/main.jpg',
      createdAt: daysAgo(2),
      updatedAt: daysAgo(2),
    }),
    patchDoc('recipes/tabbouleh', {
      mainImage: 'recipes/tabbouleh/main.jpg',
      thumbImage: 'recipes/tabbouleh/thumb.jpg',
      thumbFor: 'recipes/tabbouleh/main.jpg',
      createdAt: daysAgo(3),
      updatedAt: daysAgo(3),
    }),
    patchDoc('recipes/schnitzel', {
      mainImage: 'recipes/schnitzel/main.jpg',
      thumbImage: 'recipes/schnitzel/thumb.jpg',
      thumbFor: 'recipes/schnitzel/main.jpg',
      createdAt: daysAgo(4),
      updatedAt: daysAgo(4),
    }),
  ]);

  // Remove Hummus from tester favorites so tapping the heart during the video visibly fills it red!
  for (const lang of ['en', 'ar', 'de'] as const) {
    await deleteDoc(`users/${userUid('admin', lang)}/favorites/hummus`);
  }
}

/**
 * Deterministic stubbed AI extraction for the photo-import scene (30-44 s).
 * Populates the draft created from scripts/video/assets/notebook_page.jpg without calling external AI APIs.
 */
export async function stubKaakDraftReady(draftId: string): Promise<void> {
  const kaakResult = {
    isRecipe: true,
    warnings: [],
    originalLanguage: 'en',
    text: {
      original: {
        title: "Teta's Ka'ak (Beirut Sesame Bread)",
        description: 'Crisp sesame-crusted Lebanese street bread rings — warm from the oven with za’atar and labneh.',
        ingredients: [
          { amount: 500, unit: 'g', name: 'all-purpose flour' },
          { amount: 250, unit: 'ml', name: 'warm water' },
          { amount: 1, unit: 'tbsp', name: 'sugar' },
          { amount: 7, unit: 'g', name: 'instant yeast' },
          { amount: 2, unit: 'tbsp', name: 'olive oil' },
          { amount: 1, unit: 'tsp', name: 'salt' },
          { amount: 80, unit: 'g', name: 'toasted sesame seeds' },
        ],
        steps: [
          'Mix yeast, sugar, and warm water; let sit 10 minutes until foamy.',
          'Add flour, olive oil, and salt; knead until smooth (10 minutes) and let rise 1–2 hours.',
          'Shape into rings, dip in water then sesame seeds, rest 20 minutes, and bake at 200 °C for 15–20 minutes until golden.',
        ],
        notes: 'Best served warm with green za’atar, olive oil, and labneh.',
      },
      de: {
        title: 'Tetas Ka’ak (Beiruter Sesambrot)',
        description: 'Knusprige libanesische Sesamringe – ofenwarm mit Zaatar und Labneh.',
        ingredients: [
          { amount: 500, unit: 'g', name: 'Weizenmehl (glatt)' },
          { amount: 250, unit: 'ml', name: 'warmes Wasser' },
          { amount: 1, unit: 'tbsp', name: 'Zucker' },
          { amount: 7, unit: 'g', name: 'Trockengerm' },
          { amount: 2, unit: 'tbsp', name: 'Olivenöl' },
          { amount: 1, unit: 'tsp', name: 'Salz' },
          { amount: 80, unit: 'g', name: 'gerösteter Sesam' },
        ],
        steps: [
          'Germ, Zucker und warmes Wasser verrühren und 10 Minuten gehen lassen.',
          'Mehl, Olivenöl und Salz zugeben, 10 Minuten glatt kneten und 1–2 Stunden gehen lassen.',
          'Zu Ringen formen, in Wasser und Sesam tauchen, 20 Minuten ruhen lassen und bei 200 °C 15–20 Minuten goldbraun backen.',
        ],
        notes: 'Am besten warm mit Zaatar, Olivenöl und Labneh servieren.',
      },
      ar: {
        title: 'كعك تيتا بالسمسم (كعك بيروتي)',
        description: 'كعك بيروتي مقرمش بالسمسم المحمّص – أطيب شي سخن من الفرن مع زعتر ولبنة.',
        ingredients: [
          { amount: 500, unit: 'g', name: 'طحين متعدد الاستعمالات' },
          { amount: 250, unit: 'ml', name: 'مي دافية' },
          { amount: 1, unit: 'tbsp', name: 'سكر' },
          { amount: 7, unit: 'g', name: 'خميرة فورية' },
          { amount: 2, unit: 'tbsp', name: 'زيت زيتون' },
          { amount: 1, unit: 'tsp', name: 'ملح' },
          { amount: 80, unit: 'g', name: 'سمسم محمّص' },
        ],
        steps: [
          'اخلطي الخميرة والسكر مع المي الدافية واتركيهن ١٠ دقايق ليفوروا.',
          'زيدي الطحين وزيت الزيتون والملح، اعجني ١٠ دقايق واتركي العجينة تتخمّر ساعة لساعتين.',
          'شكّليها دوائر، غمّسيها بالمي والسمسم، ريّحيها ٢٠ دقيقة واخبزيها على ٢٠٠ درجة ١٥–٢٠ دقيقة لتتحمّر.',
        ],
        notes: 'بتتقدّم سخنة مع زعتر أخضر وزيت زيتون ولبنة.',
      },
    },
    servings: 6,
    prepMinutes: 25,
    cookMinutes: 20,
    totalMinutes: 120,
    labels: ['bread-baking', 'lebanese', 'oven', 'vegetarian', 'breakfast'],
    source: { type: 'photo', name: "Teta's Notebook" },
    flags: [],
  };

  await patchDoc(`drafts/${draftId}`, {
    status: 'ready',
    result: kaakResult,
    updatedAt: new Date(),
  });
}

// JSON schemas for the tool-use outputs (validated again in validate.ts — never trust the model blindly).
import { UNIT_CODES } from '@shared/units';

const ingredient = {
  type: 'object',
  properties: {
    amount: {
      type: ['number', 'string', 'null'],
      description: 'Amount as a decimal number (0.5, 1.5). Fractions as written ("1 1/2", "½") are accepted too. Lower bound of a range. null if none ("salt to taste").',
    },
    amountMax: { type: ['number', 'null'], description: 'Upper bound of a range ("2–3 eggs" → amount 2, amountMax 3); omit/null otherwise.' },
    unit: { type: ['string', 'null'], description: `Unit code (${UNIT_CODES.join(', ')}) or a short word; null if none.` },
    name: { type: 'string' },
    note: { type: 'string', description: 'Preparation note and/or short explanation of an unfamiliar ingredient or unit assumption.' },
    originalText: { type: 'string', description: 'Amount+unit exactly as written in the source, e.g. "2 kase", "1 cup", "½ TL". Only in translated versions when converted.' },
    group: { type: 'string', description: 'Ingredient group heading, e.g. "For the dough".' },
  },
  required: ['amount', 'unit', 'name'],
};

export const recipeTextSchema = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    description: { type: 'string' },
    ingredients: { type: 'array', items: ingredient },
    steps: { type: 'array', items: { type: 'string' } },
    notes: { type: 'string' },
  },
  required: ['title', 'ingredients', 'steps'],
};

const names = {
  type: 'object',
  properties: { de: { type: 'string' }, en: { type: 'string' }, ar: { type: 'string' } },
  required: ['de', 'en', 'ar'],
};

const flagSchema = {
  type: 'object',
  properties: {
    field: { type: 'string', description: 'Path inside text.original of THIS recipe, e.g. "ingredients[3].name", "steps[2]", "title".' },
    text: { type: 'string', description: 'The uncertain word/phrase as read.' },
    reason: { type: 'string' },
    alternatives: { type: 'array', items: { type: 'string' } },
  },
  required: ['field', 'text', 'reason'],
};

const extractedRecipeSchema = {
  type: 'object',
  properties: {
    isRecipe: { type: 'boolean', description: 'false if this entry is not actually a recipe.' },
    originalLanguage: { type: 'string', enum: ['de', 'en', 'ar', 'ar-Latn', 'other'] },
    text: {
      type: 'object',
      properties: {
        original: recipeTextSchema,
        de: recipeTextSchema,
        en: recipeTextSchema,
        ar: { ...recipeTextSchema, description: 'Arabic-script version. Omit when the original is already in Arabic script.' },
      },
      required: ['original', 'de', 'en'],
    },
    servings: { type: ['integer', 'null'] },
    prepMinutes: { type: ['integer', 'null'] },
    cookMinutes: { type: ['integer', 'null'] },
    totalMinutes: { type: ['integer', 'null'] },
    labels: { type: 'array', items: { type: 'string' }, description: 'Ids from the provided label list only.' },
    flags: { type: 'array', items: flagSchema },
  },
  required: ['originalLanguage', 'text', 'servings', 'labels', 'flags'],
};

export const EXTRACT_TOOL = {
  name: 'save_recipe',
  description: 'Save the extracted, translated and labelled recipe(s). One entry in recipes per separate recipe in the input (usually exactly one).',
  input_schema: {
    type: 'object',
    properties: {
      isRecipe: { type: 'boolean', description: 'false if the input does not contain any recipe (then recipes may be empty).' },
      recipes: {
        type: 'array',
        items: extractedRecipeSchema,
        description: 'Every separate recipe in the input, in reading order (left page before right page, top before bottom). Usually exactly one.',
      },
      proposedLabels: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'kebab-case slug' },
            category: { type: 'string', enum: ['type', 'cuisine', 'method', 'diet', 'occasion', 'effort', 'ingredient', 'other'] },
            names,
          },
          required: ['id', 'category', 'names'],
        },
      },
      source: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Where it comes from: "Instagram @account", "Chefkoch", book title + page, "Handwritten notebook".' },
          author: { type: 'string', description: 'Original creator if visible.' },
        },
      },
      warnings: { type: 'array', items: { type: 'string' }, description: 'Short English notes for the user: assumptions (e.g. "1 kase assumed = 240 ml"), missing parts, illegible pages.' },
    },
    required: ['isRecipe', 'recipes'],
  },
} as const;

export function translateTool(targets: string[]) {
  const props: Record<string, unknown> = {};
  for (const t of targets) props[t] = recipeTextSchema;
  return {
    name: 'save_translations',
    description: 'Save the translated recipe texts.',
    input_schema: { type: 'object', properties: props, required: targets },
  };
}

export const COMMENT_TOOL = {
  name: 'save_comment_translation',
  description: 'Save the detected language and translations of a comment.',
  input_schema: {
    type: 'object',
    properties: {
      language: { type: 'string', enum: ['de', 'en', 'ar', 'ar-Latn', 'other'] },
      translations: {
        type: 'object',
        properties: { de: { type: 'string' }, en: { type: 'string' }, ar: { type: 'string' } },
      },
    },
    required: ['language', 'translations'],
  },
} as const;

export const LABELS_TOOL = {
  name: 'set_labels',
  description: 'Set the label ids that apply to the recipe.',
  input_schema: {
    type: 'object',
    properties: { labels: { type: 'array', items: { type: 'string' } } },
    required: ['labels'],
  },
} as const;

const nutrientProps = {
  kcal: { type: ['number', 'null'], description: 'kcal for the whole amount of this ingredient' },
  protein: { type: ['number', 'null'], description: 'g' },
  carbs: { type: ['number', 'null'], description: 'g' },
  sugar: { type: ['number', 'null'], description: 'g, of which sugars' },
  fat: { type: ['number', 'null'], description: 'g' },
  saturatedFat: { type: ['number', 'null'], description: 'g, of which saturates' },
  fiber: { type: ['number', 'null'], description: 'g' },
  salt: { type: ['number', 'null'], description: 'g salt (sodium × 2.5)' },
};

export const NUTRITION_TOOL = {
  name: 'save_nutrition',
  description: 'Save the per-ingredient nutrition estimate.',
  input_schema: {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            index: { type: 'integer', description: 'Index of the ingredient line.' },
            grams: { type: ['number', 'null'], description: 'Metric amount you assumed (g; ml of liquids count as g).' },
            ...nutrientProps,
            unquantified: { type: 'boolean', description: 'true if the amount is missing or vague ("salt to taste", "a handful") and you had to guess or left it out.' },
            note: { type: 'string', description: 'Short English note on the assumption, e.g. "1 egg ≈ 55 g", "frying oil: ~15 ml absorbed".' },
          },
          required: ['index', 'grams', 'kcal', 'protein', 'carbs', 'fat', 'unquantified'],
        },
      },
      confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
      warnings: { type: 'array', items: { type: 'string' } },
    },
    required: ['items', 'confidence'],
  },
} as const;

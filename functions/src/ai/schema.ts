// JSON schemas for the tool-use outputs (validated again in validate.ts — never trust the model blindly).

const ingredient = {
  type: 'object',
  properties: {
    amount: { type: ['number', 'null'], description: 'Numeric amount (decimal, e.g. 0.5). null if none ("salt to taste").' },
    unit: { type: ['string', 'null'], description: 'Unit code (g, kg, ml, l, tsp, tbsp, cup, pc, pinch, clove, bunch, can, pack, slice) or a short word; null if none.' },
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

export const EXTRACT_TOOL = {
  name: 'save_recipe',
  description: 'Save the extracted, translated and labelled recipe.',
  input_schema: {
    type: 'object',
    properties: {
      isRecipe: { type: 'boolean', description: 'false if the input does not contain a recipe (then texts may be empty).' },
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
      flags: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            field: { type: 'string', description: 'Path inside text.original, e.g. "ingredients[3].name", "steps[2]", "title".' },
            text: { type: 'string', description: 'The uncertain word/phrase as read.' },
            reason: { type: 'string' },
            alternatives: { type: 'array', items: { type: 'string' } },
          },
          required: ['field', 'text', 'reason'],
        },
      },
      warnings: { type: 'array', items: { type: 'string' }, description: 'Short English notes for the user: assumptions (e.g. "1 kase assumed = 240 ml"), missing parts, illegible pages.' },
    },
    required: ['isRecipe', 'originalLanguage', 'text', 'servings', 'labels', 'flags'],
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

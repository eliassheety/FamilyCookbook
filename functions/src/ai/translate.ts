import type { Lang, RecipeText, SourceLang } from '@shared/types';
import { callModel, fastModel, mainModel, resolveClient, systemBlocks, toolInput } from './client';
import { COMMENT_SYSTEM, TRANSLATE_SYSTEM } from './prompts';
import { COMMENT_TOOL, translateTool } from './schema';
import type { AiOptions } from './types';
import { asRecipeText, asString, guessLanguage, repairTranslations } from './validate';

const ALL: Lang[] = ['de', 'en', 'ar'];

/** Which versions must be generated for a given source language. */
export function translationTargets(from: SourceLang): Lang[] {
  if (from === 'de') return ['en', 'ar'];
  if (from === 'en') return ['de', 'ar'];
  if (from === 'ar') return ['de', 'en'];
  return ALL; // ar-Latn (needs Arabic-script rendering) and other
}

/**
 * Translate an (edited) original recipe text. de/en are always returned; ar only when the
 * original is not Arabic script. For de/en originals the original itself is returned as that version.
 */
export async function translateRecipeText(
  text: RecipeText,
  from: SourceLang,
  opts: AiOptions = {},
): Promise<{ de: RecipeText; en: RecipeText; ar?: RecipeText }> {
  const source = asRecipeText(text);
  if (!source) throw new Error('translateRecipeText: invalid recipe text');
  const targets = translationTargets(from);
  const tool = translateTool(targets);
  const size = JSON.stringify(source).length;
  // Arabic script uses ~2x as many tokens per character as Latin; generous headroom prevents truncated JSON tool calls.
  const baseMaxTokens = Math.min(16_000, Math.max(4000, Math.ceil(size * targets.length)));
  const params = {
    model: mainModel(opts),
    max_tokens: baseMaxTokens,
    system: systemBlocks(TRANSLATE_SYSTEM, undefined, opts),
    tools: [tool],
    tool_choice: { type: 'tool', name: tool.name },
    messages: [
      {
        role: 'user',
        content: `Source language: ${from}. Targets: ${targets.join(', ')}.\n<recipe>\n${JSON.stringify(source)}\n</recipe>`,
      },
    ],
  };
  // A second attempt when the model answers without (complete) tool output — e.g. after max_tokens or tool_choice "auto" fallback.
  let de: RecipeText | undefined;
  let en: RecipeText | undefined;
  let out: Partial<Record<Lang, RecipeText>> = {};
  let lastStop: string | null | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const attemptParams = attempt === 0 ? { ...params } : { ...params, max_tokens: 16_000 };
    const res = await callModel(resolveClient(opts), attemptParams, opts, 'translateRecipe');
    lastStop = res.stop_reason;
    out = repairTranslations(toolInput(res, tool.name), targets);
    de = from === 'de' ? source : out.de;
    en = from === 'en' ? source : out.en;
    if (de && en) break;
  }
  if (!de || !en) throw new Error(`translateRecipeText: model returned incomplete translations (stop_reason=${lastStop ?? 'unknown'})`);
  const result: { de: RecipeText; en: RecipeText; ar?: RecipeText } = { de, en };
  if (from !== 'ar' && out.ar) result.ar = out.ar;
  return result;
}

// ───────────────────────────── Comments ─────────────────────────────

const ARABIC_RE = /[؀-ۿݐ-ݿ]/;

/** Letters left after removing emojis, mentions, URLs, digits and punctuation. */
export function meaningfulLetters(text: string): number {
  const stripped = text
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/@[\p{L}\p{N}_.-]+/gu, ' ')
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Component}‍️]/gu, ' ')
    .replace(/[^\p{L}]/gu, '');
  return [...stripped].length;
}

/** Skip translation for emoji-only, mention-only or very short text ("ok", "👍😍", "@Mama ❤️"). */
export function shouldSkipCommentTranslation(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  return meaningfulLetters(t) < 3;
}

export const MAX_COMMENT_CHARS = 4000;

/**
 * Detect a comment's language and translate it into the other two of de/en/ar
 * (Arabizi → de, en and Arabic script). Uses the fast model; no call for trivial text.
 */
export async function translateComment(
  text: string,
  opts: AiOptions = {},
): Promise<{ language: SourceLang; translations: Partial<Record<Lang, string>> }> {
  const t = (text ?? '').trim();
  if (shouldSkipCommentTranslation(t)) {
    return { language: ARABIC_RE.test(t) ? 'ar' : 'other', translations: {} };
  }
  const body = t.slice(0, MAX_COMMENT_CHARS);
  const res = await callModel(
    resolveClient(opts),
    {
      model: fastModel(opts),
      max_tokens: Math.min(4000, 300 + Math.ceil(body.length * 1.5)),
      system: systemBlocks(COMMENT_SYSTEM, undefined, { ...opts, promptCache: false }), // too short to cache
      tools: [COMMENT_TOOL],
      tool_choice: { type: 'tool', name: COMMENT_TOOL.name },
      messages: [
        {
          role: 'user',
          content: `Translate into every language of de, en, ar except the comment's own language (Arabizi: translate into all three).\n<comment>\n${body}\n</comment>`,
        },
      ],
    },
    opts,
    'translateComment',
  );
  const raw = toolInput(res, COMMENT_TOOL.name) as { language?: unknown; translations?: Record<string, unknown> } | undefined;
  const langs: SourceLang[] = ['de', 'en', 'ar', 'ar-Latn', 'other'];
  const language: SourceLang = langs.includes(raw?.language as SourceLang) ? (raw!.language as SourceLang) : guessLanguage(body);
  const translations: Partial<Record<Lang, string>> = {};
  for (const l of ALL) {
    if (l === language) continue;
    const v = asString(raw?.translations?.[l], MAX_COMMENT_CHARS * 2);
    if (v && v !== body) translations[l] = v;
  }
  return { language, translations };
}

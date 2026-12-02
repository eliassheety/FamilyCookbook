import type { ExtractionResult, ImportInput, RecipeSource } from '@shared/types';
import { callModel, mainModel, MissingToolOutputError, resolveClient, systemBlocks, toolInput } from './client';
import { hasUsableContent, parsePage, type PageInfo } from './page';
import { buildExtractUserText, EXTRACT_SYSTEM, labelListBlock } from './prompts';
import { EXTRACT_TOOL } from './schema';
import { MAX_AUDIO_CLIPS, transcribeAudioClips } from './transcribe';
import { defaultFetchUrl, findUrls, isMostlyUrl, normalizeUrl, platformOf, type Platform } from './url';
import { emptyRecipeText, repairExtraction } from './validate';
import type { AudioClip, ExtractContext, LabelLike } from './types';

export const MAX_IMAGES = 12;
/** API limit is 5 MB per image (base64). */
export const MAX_IMAGE_BASE64_BYTES = 5 * 1024 * 1024;
/** All photos of one request together (Messages API request limit is 32 MB). */
export const MAX_TOTAL_IMAGE_BASE64 = 20_000_000;
export const MAX_SHARED_TEXT = 40_000;
/** Room for several recipes × 3–4 language versions. Stays below the SDK's non-streaming limit (~21k tokens). */
export const EXTRACT_MAX_TOKENS = 20_000;
export const MAX_NAME_HINT = 200;
export const MAX_NOTE_HINT = 500;

const PLATFORM_NAME: Record<Platform, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  facebook: 'Facebook',
  pinterest: 'Pinterest',
  web: 'Web',
};

type ImageMedia = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';

/** Normalise the declared media type, falling back to magic-byte sniffing. null = unsupported (e.g. HEIC). */
export function imageMediaType(data: Buffer, declared?: string): ImageMedia | null {
  const d = (declared ?? '').toLowerCase().replace('image/jpg', 'image/jpeg');
  if (data.length >= 12) {
    if (data[0] === 0xff && data[1] === 0xd8) return 'image/jpeg';
    if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return 'image/png';
    if (data.subarray(0, 3).toString('ascii') === 'GIF') return 'image/gif';
    if (data.subarray(0, 4).toString('ascii') === 'RIFF' && data.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
    if (data.subarray(4, 8).toString('ascii') === 'ftyp') return null; // HEIC/HEIF/AVIF
  }
  return (['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const).find((t) => t === d) ?? null;
}

function activeLabels(labels: LabelLike[]): LabelLike[] {
  return labels.filter((l) => !l.status || l.status === 'active');
}

function isLoginOrConsent(url: string): boolean {
  try {
    const u = new URL(url);
    return /^consent\./.test(u.hostname) || /\/(accounts\/login|login|signin|challenge)\b/i.test(u.pathname);
  } catch {
    return true;
  }
}

function defaultSourceName(page: PageInfo | undefined, url: string | undefined): string | undefined {
  if (!url) return undefined;
  const platform = page?.platform ?? platformOf(url);
  if (platform !== 'web') {
    const a = page?.author;
    return a ? `${PLATFORM_NAME[platform]} ${a}` : PLATFORM_NAME[platform];
  }
  if (page?.siteName) return page.siteName;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return undefined;
  }
}

function noContentWarning(platform: Platform | undefined): string {
  if (platform && platform !== 'web') {
    return `The ${PLATFORM_NAME[platform]} caption could not be read. Share a screenshot of the post or paste the caption text instead.`;
  }
  return 'No recipe could be found on this page. Try sharing a screenshot or pasting the recipe text instead.';
}

function notRecipe(source: RecipeSource, warnings: string[], imageUrl?: string | null, transcript?: string): ExtractionResult {
  return {
    originalLanguage: 'other',
    text: { original: emptyRecipeText() },
    servings: null,
    prepMinutes: null,
    cookMinutes: null,
    totalMinutes: null,
    labels: [],
    proposedLabels: [],
    source,
    flags: [],
    imageUrl: imageUrl ?? null,
    ...(transcript ? { transcript } : {}),
    isRecipe: false,
    warnings: [...new Set(warnings)],
  };
}

/**
 * Turn an import (URL / text / photos / voice audio) into a structured, translated, labelled recipe.
 * One extraction model call at most (plus audio transcription when audioPaths are provided).
 * Never throws for "no recipe" cases — only for API/infra errors.
 */
export async function extractRecipe(input: ImportInput, ctx: ExtractContext): Promise<ExtractionResult> {
  const warnings: string[] = [];
  const labels = activeLabels(ctx.labels ?? []);

  // ── Voice audio clips (recorded or uploaded voice notes) ──
  const audioPaths = input.audioPaths ?? [];
  let audioTranscript: string | undefined;
  if (audioPaths.length) {
    if (!ctx.loadAudio) throw new Error('Audio loading is not available in this context.');
    if (audioPaths.length > MAX_AUDIO_CLIPS) warnings.push(`Only the first ${MAX_AUDIO_CLIPS} voice recordings were used.`);
    const loadedClips: AudioClip[] = [];
    for (const [i, path] of audioPaths.slice(0, MAX_AUDIO_CLIPS).entries()) {
      try {
        const clip = await ctx.loadAudio(path);
        loadedClips.push({ ...clip, path });
      } catch (e) {
        warnings.push(`Voice clip ${i + 1} could not be read (${(e as Error).message || 'error'}).`);
      }
    }
    if (!loadedClips.length) {
      throw new Error(`None of the voice recordings could be read (${warnings.filter((w) => /^Voice clip/.test(w)).join(' ') || 'unknown error'}). Please try recording again.`);
    }
    const transcribe = ctx.transcribeAudio ?? ((clips, opts) => transcribeAudioClips(clips, opts));
    const tr = await transcribe(loadedClips, { spokenLang: input.spokenLang });
    if (tr.warnings?.length) warnings.push(...tr.warnings);
    const cleaned = tr.transcript.trim().slice(0, MAX_SHARED_TEXT);
    if (cleaned) audioTranscript = cleaned;
  }

  // ── Resolve URL vs text ──
  const combinedText = [audioTranscript, input.text?.trim()].filter(Boolean).join('\n\n');
  let sharedText = combinedText ? combinedText.slice(0, MAX_SHARED_TEXT) : undefined;
  let rawUrl = input.url?.trim() || undefined;
  const isSpoken = Boolean(input.spoken || audioPaths.length);
  // Short text shared together with a link ("Omas Linzer Torte 😍 <url>") is kept as a hint (title/context).
  let shareContext: string | undefined;
  const restOf = (t: string) => {
    let r = t;
    for (const u of findUrls(t)) r = r.split(u).join(' ');
    return r.replace(/\s+/g, ' ').trim() || undefined;
  };
  if (!isSpoken) {
    if (!rawUrl && sharedText && isMostlyUrl(sharedText)) {
      rawUrl = findUrls(sharedText)[0];
      shareContext = restOf(sharedText);
      sharedText = undefined;
    } else if (rawUrl && sharedText && isMostlyUrl(sharedText) && normalizeUrl(findUrls(sharedText)[0]) === normalizeUrl(rawUrl)) {
      shareContext = restOf(sharedText); // Android share often sends the same URL in both fields
      sharedText = undefined;
    } else if (rawUrl && sharedText && !findUrls(sharedText).length && sharedText.length <= 80) {
      shareContext = sharedText; // url + a short note/title in separate fields
      sharedText = undefined;
    }
  }
  let url = rawUrl ? normalizeUrl(rawUrl) ?? undefined : undefined;
  if (rawUrl && !url) warnings.push('The shared link is not a valid web address.');

  // ── Fetch + parse page ──
  let page: PageInfo | undefined;
  if (url) {
    try {
      const { html, finalUrl } = await (ctx.fetchUrl ?? defaultFetchUrl)(url);
      const finalNorm = finalUrl ? normalizeUrl(finalUrl) : null;
      const loginWall = !!finalNorm && isLoginOrConsent(finalNorm);
      if (finalNorm && !loginWall) url = finalNorm;
      page = parsePage(html, url);
      if (loginWall) page = { ...page, caption: undefined, text: undefined };
    } catch (e) {
      warnings.push(`The page could not be loaded (${(e as Error).message || 'error'}).`);
    }
  }
  const platform = url ? page?.platform ?? platformOf(url) : undefined;
  const pageUsable = !!page && hasUsableContent(page);
  if (url && !pageUsable && !sharedText && !(input.imagePaths?.length)) warnings.push(noContentWarning(platform));

  // ── Images ──
  const imageBlocks: Record<string, unknown>[] = [];
  const paths = input.imagePaths ?? [];
  if (paths.length > MAX_IMAGES) warnings.push(`Only the first ${MAX_IMAGES} photos were read.`);
  const taken = paths.slice(0, MAX_IMAGES);
  const budget = Math.min(MAX_IMAGE_BASE64_BYTES - 500_000, Math.floor(MAX_TOTAL_IMAGE_BASE64 / Math.max(1, taken.length)));
  for (const [i, path] of taken.entries()) {
    try {
      let img = await ctx.loadImage(path);
      // Server-side normalisation: HEIC/AVIF/PNG/… → JPEG, EXIF-rotated, shrunk to the budget (never dropped for size).
      if (ctx.prepareImage) img = await ctx.prepareImage(img.data, budget);
      const media = imageMediaType(img.data, img.mediaType);
      if (!media) {
        warnings.push(`Photo ${i + 1} has an unsupported format and was skipped.`);
        continue;
      }
      const b64 = img.data.toString('base64');
      if (b64.length > MAX_IMAGE_BASE64_BYTES) {
        warnings.push(`Photo ${i + 1} is too large (over 5 MB) and was skipped.`);
        continue;
      }
      imageBlocks.push({ type: 'image', source: { type: 'base64', media_type: media, data: b64 } });
    } catch (e) {
      warnings.push(`Photo ${i + 1} could not be read (${(e as Error).message || 'error'}).`);
    }
  }
  if (taken.length && !imageBlocks.length) {
    // Every photo failed to load/decode: that's an error to retry, not "no recipe in the photos".
    throw new Error(`None of the photos could be read (${warnings.filter((w) => /^Photo/.test(w)).join(' ') || 'unknown error'}). Please try again or share them as JPEG.`);
  }

  const baseSource: RecipeSource = {
    type: url ? 'url' : imageBlocks.length || paths.length ? 'photo' : isSpoken ? 'manual' : 'text',
    ...(url ? { url } : {}),
  };
  const hintName = input.sourceName?.trim() || undefined;
  const fallbackName = hintName ?? defaultSourceName(page, url);
  if (fallbackName) baseSource.name = fallbackName;
  const pageAuthor = page?.jsonLd?.author ?? page?.author;
  if (pageAuthor) baseSource.author = pageAuthor;
  const imageUrl = page?.image && /^https?:\/\//.test(page.image) ? page.image : null;

  if (!pageUsable && !sharedText && imageBlocks.length === 0) {
    if (audioPaths.length) warnings.push('No clear speech could be heard in the recording. Please try again closer to the microphone.');
    else if (!url && !warnings.length) warnings.push('Nothing to import — share a link, text, photos or a voice recording.');
    return notRecipe(baseSource, warnings, imageUrl, audioTranscript);
  }

  // ── Model call ──
  const nameHint = input.name?.trim().slice(0, MAX_NAME_HINT) || undefined;
  const userNote = input.note?.trim().slice(0, MAX_NOTE_HINT) || undefined;
  const userText = buildExtractUserText({
    sourceHint: hintName,
    nameHint,
    userNote,
    shareContext,
    url,
    page: pageUsable ? page : undefined,
    sharedText,
    spoken: isSpoken,
    spokenLang: input.spokenLang,
    imageCount: imageBlocks.length,
    dialect: ctx.dialect,
  });
  const client = resolveClient(ctx);
  const model = mainModel(ctx);
  const res = await callModel(
    client,
    {
      model,
      max_tokens: EXTRACT_MAX_TOKENS,
      system: systemBlocks(EXTRACT_SYSTEM, labelListBlock(labels), ctx),
      tools: [EXTRACT_TOOL],
      tool_choice: { type: 'tool', name: EXTRACT_TOOL.name },
      messages: [{ role: 'user', content: [...imageBlocks, { type: 'text', text: userText }] }],
    },
    ctx,
    'extract',
  );
  if (res.stop_reason === 'max_tokens') warnings.push('The recipe was very long — parts of it may be missing. Please check.');
  if (res.stop_reason === 'refusal') warnings.push('The AI could not process this input.');

  const raw = toolInput(res, EXTRACT_TOOL.name);
  if (raw === undefined) {
    console.error('extractRecipe: no tool output', { stop_reason: res.stop_reason, blocks: res.content.map((b) => b.type) });
    throw new MissingToolOutputError(EXTRACT_TOOL.name, res.stop_reason);
  }
  const m = repairExtraction(raw, labels);

  // ── Merge computed fields ──
  const jl = page?.hasGoodJsonLd ? page.jsonLd : undefined;
  const source: RecipeSource = { ...baseSource };
  if (!hintName && m.source.name) source.name = m.source.name;
  if (m.source.author && !source.author) source.author = m.source.author;

  const [head, ...rest] = m.recipes;
  const first = {
    ...head,
    servings: jl?.servings ?? head.servings,
    prepMinutes: jl?.prepMinutes ?? head.prepMinutes,
    cookMinutes: jl?.cookMinutes ?? head.cookMinutes,
    totalMinutes: jl?.totalMinutes ?? head.totalMinutes ?? (jl?.prepMinutes && jl?.cookMinutes ? jl.prepMinutes + jl.cookMinutes : null),
  };
  // The user's name wins over the AI title of the original (only when there is exactly one recipe).
  if (nameHint && m.isRecipe && rest.length === 0) first.text = { ...first.text, original: { ...first.text.original, title: nameHint } };
  const recipes = [first, ...rest];

  const result: ExtractionResult = {
    ...first,
    recipes,
    proposedLabels: m.proposedLabels,
    source,
    imageUrl,
    ...(audioTranscript ? { transcript: audioTranscript } : {}),
    isRecipe: m.isRecipe,
    warnings: [...new Set([...warnings, ...m.warnings])],
  };
  if (!result.isRecipe && url && !sharedText && !imageBlocks.length) result.warnings.push(noContentWarning(platform));
  if (!result.isRecipe && imageBlocks.length && !url) result.warnings.push('No recipe could be recognised in the photos.');
  if (!result.isRecipe && isSpoken && !url && !imageBlocks.length) result.warnings.push('No recipe could be recognised in the spoken recording.');
  result.warnings = [...new Set(result.warnings)].slice(0, 12);
  return result;
}

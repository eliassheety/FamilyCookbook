import type { ExtractionResult, ImportInput, RecipeSource } from '@shared/types';
import { callModel, mainModel, resolveClient, systemBlocks, toolInput } from './client';
import { hasUsableContent, parsePage, type PageInfo } from './page';
import { buildExtractUserText, EXTRACT_SYSTEM, labelListBlock } from './prompts';
import { EXTRACT_TOOL } from './schema';
import { defaultFetchUrl, findUrls, isMostlyUrl, normalizeUrl, platformOf, type Platform } from './url';
import { emptyRecipeText, repairExtraction } from './validate';
import type { ExtractContext, LabelLike } from './types';

export const MAX_IMAGES = 12;
/** API limit is 5 MB per image (base64). */
export const MAX_IMAGE_BASE64_BYTES = 5 * 1024 * 1024;
export const MAX_SHARED_TEXT = 20_000;
export const EXTRACT_MAX_TOKENS = 16_000;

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

function notRecipe(source: RecipeSource, warnings: string[], imageUrl?: string | null): ExtractionResult {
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
    isRecipe: false,
    warnings: [...new Set(warnings)],
  };
}

/**
 * Turn an import (URL / text / photos) into a structured, translated, labelled recipe.
 * One model call at most. Never throws for "no recipe" cases — only for API/infra errors.
 */
export async function extractRecipe(input: ImportInput, ctx: ExtractContext): Promise<ExtractionResult> {
  const warnings: string[] = [];
  const labels = activeLabels(ctx.labels ?? []);

  // ── Resolve URL vs text ──
  let sharedText = input.text?.trim() ? input.text.trim().slice(0, MAX_SHARED_TEXT) : undefined;
  let rawUrl = input.url?.trim() || undefined;
  if (!rawUrl && sharedText && isMostlyUrl(sharedText)) {
    rawUrl = findUrls(sharedText)[0];
    sharedText = undefined; // "Look at this: <url>" carries nothing else
  } else if (rawUrl && sharedText && isMostlyUrl(sharedText) && normalizeUrl(findUrls(sharedText)[0]) === normalizeUrl(rawUrl)) {
    sharedText = undefined; // Android share often sends the same URL in both fields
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
  for (const [i, path] of paths.slice(0, MAX_IMAGES).entries()) {
    try {
      const img = await ctx.loadImage(path);
      const media = imageMediaType(img.data, img.mediaType);
      if (!media) {
        warnings.push(`Photo ${i + 1} has an unsupported format (use JPEG or PNG) and was skipped.`);
        continue;
      }
      const b64 = img.data.toString('base64');
      if (b64.length > MAX_IMAGE_BASE64_BYTES) {
        warnings.push(`Photo ${i + 1} is too large (over 5 MB) and was skipped.`);
        continue;
      }
      imageBlocks.push({ type: 'image', source: { type: 'base64', media_type: media, data: b64 } });
    } catch (e) {
      warnings.push(`Photo ${i + 1} could not be loaded (${(e as Error).message || 'error'}).`);
    }
  }

  const baseSource: RecipeSource = {
    type: url ? 'url' : imageBlocks.length || paths.length ? 'photo' : 'text',
    ...(url ? { url } : {}),
  };
  const hintName = input.sourceName?.trim() || undefined;
  const fallbackName = hintName ?? defaultSourceName(page, url);
  if (fallbackName) baseSource.name = fallbackName;
  const pageAuthor = page?.jsonLd?.author ?? page?.author;
  if (pageAuthor) baseSource.author = pageAuthor;
  const imageUrl = page?.image && /^https?:\/\//.test(page.image) ? page.image : null;

  if (!pageUsable && !sharedText && imageBlocks.length === 0) {
    if (!url && !warnings.length) warnings.push('Nothing to import — share a link, text or photos.');
    return notRecipe(baseSource, warnings, imageUrl);
  }

  // ── Model call ──
  const userText = buildExtractUserText({
    sourceHint: hintName,
    url,
    page: pageUsable ? page : undefined,
    sharedText,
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

  const m = repairExtraction(toolInput(res, EXTRACT_TOOL.name), labels);

  // ── Merge computed fields ──
  const jl = page?.hasGoodJsonLd ? page.jsonLd : undefined;
  const source: RecipeSource = { ...baseSource };
  if (!hintName && m.source.name) source.name = m.source.name;
  if (m.source.author && !source.author) source.author = m.source.author;

  const result: ExtractionResult = {
    ...m,
    servings: jl?.servings ?? m.servings,
    prepMinutes: jl?.prepMinutes ?? m.prepMinutes,
    cookMinutes: jl?.cookMinutes ?? m.cookMinutes,
    totalMinutes: jl?.totalMinutes ?? m.totalMinutes ?? (jl?.prepMinutes && jl?.cookMinutes ? jl.prepMinutes + jl.cookMinutes : null),
    source,
    imageUrl,
    warnings: [...new Set([...warnings, ...m.warnings])],
  };
  if (!result.isRecipe && url && !sharedText && !imageBlocks.length) result.warnings.push(noContentWarning(platform));
  if (!result.isRecipe && imageBlocks.length && !url) result.warnings.push('No recipe could be recognised in the photos.');
  result.warnings = [...new Set(result.warnings)].slice(0, 12);
  return result;
}

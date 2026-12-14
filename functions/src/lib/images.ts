// Image processing for recipe pictures: downscaled main images for web imports and card thumbnails.
// The pure helpers (paths, options, decisions) are unit-tested; `resizeToJpeg` wraps sharp.
import sharp, { type Sharp } from 'sharp';

export interface ResizeOptions {
  /** Longest edge in px; images are never upscaled. */
  maxEdge: number;
  /** JPEG quality 1–100. */
  quality: number;
}

/** Imported web photos (draft.result.imageUrl) → recipes/{id}/main.jpg. Matches the client's display compression. */
export const MAIN_IMAGE: ResizeOptions = { maxEdge: 1600, quality: 82 };
/** Card / list / strip thumbnails → recipes/{id}/thumb.jpg. */
export const THUMB_IMAGE: ResizeOptions = { maxEdge: 600, quality: 78 };
/** Decompression-bomb guard (~40 MP) — well inside the 512 MiB function memory. */
export const MAX_INPUT_PIXELS = 40_000_000;
/** Largest source object we read to make a thumbnail. */
export const THUMB_SOURCE_MAX_BYTES = 25 * 1024 * 1024;

export const mainPathFor = (recipeId: string) => `recipes/${recipeId}/main.jpg`;
export const thumbPathFor = (recipeId: string) => `recipes/${recipeId}/thumb.jpg`;

/** Thumbnails are only made from files of this recipe (its own folder or its comment photos). */
export function isThumbSource(recipeId: string, path: unknown): path is string {
  if (typeof path !== 'string' || !path || path.length > 500 || path.includes('..') || path.includes('//')) return false;
  if (path === thumbPathFor(recipeId)) return false;
  return path.startsWith(`recipes/${recipeId}/`) || path.startsWith(`comments/${recipeId}/`);
}

/**
 * When a draft has uploaded photos alongside a PDF, link, pasted text, or voice recording,
 * the first uploaded photo is almost certainly a dish photo (not a handwritten page) and can
 * be promoted directly to `mainImage` so the recipe overview card shows it automatically.
 */
export function defaultMainImageFromOriginals(
  originals: readonly string[],
  input?: { pdfPaths?: unknown[]; url?: string; text?: string; audioPaths?: unknown[] } | null,
): string | null {
  if (!originals.length || !input) return null;
  const hasOtherRecipeSource =
    (Array.isArray(input.pdfPaths) && input.pdfPaths.length > 0) ||
    (Array.isArray(input.audioPaths) && input.audioPaths.length > 0) ||
    Boolean(input.url?.trim()) ||
    Boolean(input.text?.trim());
  return hasOtherRecipeSource ? originals[0] : null;
}

/** sharp `resize` options for "fit inside maxEdge×maxEdge, never enlarge". */
export function resizeOptionsFor(o: ResizeOptions) {
  return { width: o.maxEdge, height: o.maxEdge, fit: 'inside' as const, withoutEnlargement: true };
}

/** Target size for a source of w×h (what sharp's fit:inside + withoutEnlargement yields). */
export function fitInside(w: number, h: number, maxEdge: number): { width: number; height: number } {
  const long = Math.max(w, h);
  if (long <= maxEdge) return { width: w, height: h };
  const s = maxEdge / long;
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

export type ThumbAction = 'none' | 'clear' | 'generate';

/**
 * What to do for a recipe's thumbnail. `force` = regenerate even if thumbFor already matches
 * (the source file was overwritten under the same path, or a concurrent run may have clobbered thumb.jpg).
 */
export function thumbAction(
  recipeId: string,
  r: { mainImage?: unknown; thumbImage?: unknown; thumbFor?: unknown },
  force = false,
): ThumbAction {
  const main = typeof r.mainImage === 'string' && r.mainImage ? r.mainImage : null;
  if (!main) return r.thumbImage != null || r.thumbFor != null ? 'clear' : 'none';
  if (!isThumbSource(recipeId, main)) {
    // Unsupported source: no thumb (cards fall back to mainImage) — but don't keep a stale one.
    return r.thumbImage != null || r.thumbFor != null ? 'clear' : 'none';
  }
  if (force) return 'generate';
  return r.thumbFor === main ? 'none' : 'generate';
}

export class NotAnImageError extends Error {
  constructor(message = 'Not a supported image') {
    super(message);
    this.name = 'NotAnImageError';
  }
}

/** Decodes any raster image sharp understands (no SVG), auto-rotates, downsizes, strips metadata, encodes JPEG. */
export async function resizeToJpeg(input: Buffer, o: ResizeOptions): Promise<{ data: Buffer; width: number; height: number }> {
  let img: Sharp;
  try {
    img = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' });
    const meta = await img.metadata();
    if (!meta.format || meta.format === 'svg' || !meta.width || !meta.height) throw new NotAnImageError(`Unsupported format ${meta.format ?? '?'}`);
  } catch (e) {
    if (e instanceof NotAnImageError) throw e;
    throw new NotAnImageError(String((e as Error)?.message ?? e));
  }
  try {
    // .rotate() without args applies EXIF orientation; metadata is dropped unless withMetadata() is called.
    const { data, info } = await img
      .rotate()
      .resize(resizeOptionsFor(o))
      .flatten({ background: '#ffffff' }) // transparent PNG/WebP → white, not black
      .jpeg({ quality: o.quality, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch (e) {
    throw new NotAnImageError(String((e as Error)?.message ?? e));
  }
}

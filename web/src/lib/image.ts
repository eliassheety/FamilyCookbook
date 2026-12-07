import type { TFunction } from 'i18next';

/** The browser couldn't decode a photo that the server can't take as-is either. */
export class ImageDecodeError extends Error {
  constructor(public fileName: string) {
    super(`Image could not be read: ${fileName || 'photo'}`);
    this.name = 'ImageDecodeError';
  }
}

/** A selected or shared PDF exceeds the 15 MB upload limit. */
export class PdfTooLargeError extends Error {
  constructor(public fileName: string) {
    super(`PDF too large: ${fileName || 'PDF'}`);
    this.name = 'PdfTooLargeError';
  }
}

/** HEIC/HEIF (iPhone photos): browsers other than Safari can't decode them; the server converts them (sharp/libheif). */
export function isHeic(file: Blob): boolean {
  const name = (file as File).name ?? '';
  return /^image\/hei[cf]/i.test(file.type) || /\.(heic|heif)$/i.test(name);
}

/** Upload plan for a photo that was not re-encoded: only HEIC may pass (storage.rules allow jpeg|png|webp|heic|heif). */
export function passThroughUpload(file: Blob): { blob: Blob; ext: string; contentType: string } | null {
  if (!isHeic(file)) return null;
  const heif = /heif/i.test(file.type) || /\.heif$/i.test((file as File).name ?? '');
  return { blob: file, ext: heif ? 'heif' : 'heic', contentType: heif ? 'image/heif' : 'image/heic' };
}

/**
 * Always re-encodes as JPEG, downscaled to fit maxEdge (never upscales), honoring EXIF orientation —
 * also for small JPEGs, so every photo stays well inside the AI's per-image limit, and for formats the
 * Storage rules don't take (AVIF, GIF, BMP, unknown/octet-stream). Returns null when the browser can't
 * decode the file (e.g. HEIC on Android) — see passThroughUpload.
 */
export async function compressImage(file: Blob, maxEdge: number, quality: number): Promise<Blob | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return null;
  }
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    return null;
  }
  ctx.fillStyle = '#fff'; // transparent PNG/GIF → white, not black
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
}

/**
 * Small picture for cards, list rows and strips: the function-made thumbnail (≤ 600px) when it was
 * made from the current mainImage, otherwise the main image itself (e.g. right after a change,
 * until the thumbnail is regenerated). null → the caller shows the dish illustration.
 */
export function cardImagePath(r: { mainImage?: string | null; thumbImage?: string | null; thumbFor?: string | null }): string | null {
  if (!r.mainImage) return null;
  return r.thumbImage && r.thumbFor === r.mainImage ? r.thumbImage : r.mainImage;
}

/** Localised message for a failed photo/PDF upload. */
export function uploadErrorMessage(e: unknown, t: TFunction): string {
  if (e instanceof ImageDecodeError) return t('import.decodeFailed', { name: e.fileName });
  if (e instanceof PdfTooLargeError) return t('import.pdfTooLarge', { name: e.fileName });
  const msg = e instanceof Error ? e.message.replace(/^Firebase: /, '') : String(e);
  return t('common.error', { message: msg });
}

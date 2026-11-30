/** Downscales an image to fit maxEdge (never upscales) and re-encodes as JPEG, honoring EXIF orientation. */
export async function compressImage(file: Blob, maxEdge: number, quality: number): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    // Format the browser can't decode (e.g. HEIC on Android): upload as-is.
    return file;
  }
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  if (scale === 1 && file.type === 'image/jpeg' && file.size < 4_000_000) {
    bitmap.close();
    return file;
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
  return blob ?? file;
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

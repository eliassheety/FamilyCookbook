// Every photo is normalised server-side before it goes to Claude or into Storage from the iPhone endpoint:
// any format (JPEG, PNG, WebP, GIF, AVIF, HEIC/HEIF from iPhones) → EXIF-rotated, downsized JPEG.
// Nothing is dropped for being too big — it is shrunk until it fits the per-image budget.
import { MAX_INPUT_PIXELS, NotAnImageError, resizeOptionsFor, resizeToJpeg, type ResizeOptions } from './images';

/** What Claude gets: ~1600 px long edge is plenty for handwriting; JPEG ~82. */
export const AI_IMAGE: ResizeOptions = { maxEdge: 1600, quality: 82 };
/** Originals stored from the iPhone Shortcut (kept forever): same as the web client's import compression. */
export const IMPORT_ORIGINAL: ResizeOptions = { maxEdge: 2400, quality: 88 };
/** API limit per image is 5 MB of base64; stay well below. */
export const AI_IMAGE_MAX_B64 = 3_500_000;
/** Whole request (all photos together) — the Messages API allows 32 MB; keep plenty of room for text. */
export const AI_TOTAL_MAX_B64 = 20_000_000;

const b64Len = (bytes: number) => Math.ceil(bytes / 3) * 4;

/** ISO-BMFF image (HEIC/HEIF/AVIF): "ftyp" box at offset 4. */
export function isHeifFamily(buf: Buffer): boolean {
  return buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
}

export type HeicDecoder = (buf: Buffer) => Promise<{ width: number; height: number; data: Uint8ClampedArray | Buffer }>;

/** libheif (WASM) — sharp's prebuilt binaries can read AVIF but not HEVC-coded HEIC from iPhones. */
export const defaultHeicDecoder: HeicDecoder = async (buf) => {
  const mod = (await import('heic-decode')) as unknown as { default?: HeicDecoderFn } & HeicDecoderFn;
  const decode = (mod.default ?? mod) as HeicDecoderFn;
  return decode({ buffer: new Uint8Array(buf) });
};
type HeicDecoderFn = (o: { buffer: Uint8Array }) => Promise<{ width: number; height: number; data: Uint8ClampedArray }>;

async function toJpeg(input: Buffer, o: ResizeOptions, decodeHeic: HeicDecoder): Promise<Buffer> {
  try {
    return (await resizeToJpeg(input, o)).data;
  } catch (e) {
    if (!isHeifFamily(input)) throw e;
    // HEIC: decode to raw RGBA with libheif (libheif applies HEIF orientation), then resize & encode directly to JPEG.
    const { default: sharp } = await import('sharp');
    let img: { width: number; height: number; data: Uint8ClampedArray | Buffer };
    try {
      img = await decodeHeic(input);
    } catch (heicErr) {
      throw new NotAnImageError(String((heicErr as Error)?.message ?? heicErr));
    }
    if (!Number.isInteger(img.width) || !Number.isInteger(img.height) || img.width <= 0 || img.height <= 0 || img.width * img.height > MAX_INPUT_PIXELS) {
      throw new NotAnImageError(`Invalid HEIC dimensions: ${img.width}x${img.height}`);
    }
    if (img.data.byteLength < img.width * img.height * 4) {
      throw new NotAnImageError('Truncated HEIC pixel buffer');
    }
    try {
      return await sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength), {
        raw: { width: img.width, height: img.height, channels: 4 },
        limitInputPixels: MAX_INPUT_PIXELS,
      })
        .resize(resizeOptionsFor(o))
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: o.quality, mozjpeg: true })
        .toBuffer();
    } catch (sharpErr) {
      throw new NotAnImageError(String((sharpErr as Error)?.message ?? sharpErr));
    }
  }
}

/**
 * Normalises one photo to JPEG within `maxB64` bytes of base64 (shrinks size/quality step by step).
 * Throws NotAnImageError when the bytes are no decodable image.
 */
export async function normalizeImage(
  input: Buffer,
  opts: { base?: ResizeOptions; maxB64?: number; decodeHeic?: HeicDecoder } = {},
): Promise<{ data: Buffer; mediaType: 'image/jpeg' }> {
  const base = opts.base ?? AI_IMAGE;
  const maxB64 = opts.maxB64 ?? AI_IMAGE_MAX_B64;
  const decode = opts.decodeHeic ?? defaultHeicDecoder;
  const steps: ResizeOptions[] = [base, { maxEdge: Math.round(base.maxEdge * 0.75), quality: 78 }, { maxEdge: Math.round(base.maxEdge * 0.55), quality: 72 }, { maxEdge: 700, quality: 65 }];
  let src = input;
  for (const [i, step] of steps.entries()) {
    const data = await toJpeg(src, step, decode);
    if (b64Len(data.length) <= maxB64 || i === steps.length - 1) return { data, mediaType: 'image/jpeg' };
    src = data; // already decoded + rotated: later steps only shrink further
  }
  throw new NotAnImageError('unreachable');
}

/** Per-photo base64 budget so that `count` photos together stay below the request limit. */
export function perImageBudget(count: number): number {
  return Math.min(AI_IMAGE_MAX_B64, Math.floor(AI_TOTAL_MAX_B64 / Math.max(1, count)));
}

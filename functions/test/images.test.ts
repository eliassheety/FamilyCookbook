import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import {
  MAIN_IMAGE, THUMB_IMAGE, NotAnImageError, defaultMainImageFromOriginals, fitInside, isThumbSource, mainPathFor, resizeOptionsFor,
  resizeToJpeg, thumbAction, thumbPathFor,
} from '../src/lib/images';

describe('paths', () => {
  it('builds main/thumb paths', () => {
    expect(mainPathFor('abc')).toBe('recipes/abc/main.jpg');
    expect(thumbPathFor('abc')).toBe('recipes/abc/thumb.jpg');
  });

  it('promotes the first uploaded photo to mainImage when imported alongside a PDF, link, text, or audio', () => {
    const orig = ['recipes/r1/original/0.jpg'];
    expect(defaultMainImageFromOriginals(orig, { pdfPaths: ['uploads/u/d/pdf-0.pdf'] })).toBe('recipes/r1/original/0.jpg');
    expect(defaultMainImageFromOriginals(orig, { url: 'https://example.com/r' })).toBe('recipes/r1/original/0.jpg');
    expect(defaultMainImageFromOriginals(orig, { text: '200 g flour' })).toBe('recipes/r1/original/0.jpg');
    expect(defaultMainImageFromOriginals(orig, { audioPaths: ['uploads/u/d/audio-0.webm'] })).toBe('recipes/r1/original/0.jpg');
    // Pure photo-only imports (handwritten notebook pages) stay null unless explicitly set.
    expect(defaultMainImageFromOriginals(orig, {})).toBeNull();
    expect(defaultMainImageFromOriginals([], { pdfPaths: ['uploads/u/d/pdf-0.pdf'] })).toBeNull();
  });

  it('accepts only this recipe’s files as thumbnail sources', () => {
    expect(isThumbSource('r1', 'recipes/r1/main.jpg')).toBe(true);
    expect(isThumbSource('r1', 'recipes/r1/main.webp')).toBe(true);
    expect(isThumbSource('r1', 'recipes/r1/original/0.jpg')).toBe(true);
    expect(isThumbSource('r1', 'comments/r1/c9/0.jpg')).toBe(true);
    expect(isThumbSource('r1', 'recipes/r2/main.jpg')).toBe(false);
    expect(isThumbSource('r1', 'recipes/r10/main.jpg')).toBe(false);
    expect(isThumbSource('r1', 'uploads/u/d/0.jpg')).toBe(false);
    expect(isThumbSource('r1', 'recipes/r1/../r2/main.jpg')).toBe(false);
    expect(isThumbSource('r1', 'recipes/r1/thumb.jpg')).toBe(false);
    expect(isThumbSource('r1', 'https://example.com/x.jpg')).toBe(false);
    expect(isThumbSource('r1', null)).toBe(false);
    expect(isThumbSource('r1', '')).toBe(false);
  });
});

describe('resize options', () => {
  it('fits inside the long edge without enlarging', () => {
    expect(resizeOptionsFor(MAIN_IMAGE)).toEqual({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true });
    expect(MAIN_IMAGE.quality).toBe(82);
    expect(THUMB_IMAGE).toEqual({ maxEdge: 600, quality: 78 });
    expect(fitInside(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitInside(3000, 4000, 600)).toEqual({ width: 450, height: 600 });
    expect(fitInside(800, 500, 1600)).toEqual({ width: 800, height: 500 });
  });
});

describe('thumbAction', () => {
  const id = 'r1';
  it('generates when mainImage is set and thumbFor differs', () => {
    expect(thumbAction(id, { mainImage: 'recipes/r1/main.jpg' })).toBe('generate');
    expect(thumbAction(id, { mainImage: 'comments/r1/c/0.jpg', thumbImage: 'recipes/r1/thumb.jpg', thumbFor: 'recipes/r1/main.jpg' })).toBe('generate');
  });
  it('does nothing when the thumb matches (loop guard)', () => {
    expect(thumbAction(id, { mainImage: 'recipes/r1/main.jpg', thumbImage: 'recipes/r1/thumb.jpg', thumbFor: 'recipes/r1/main.jpg' })).toBe('none');
    // failed attempt is remembered too
    expect(thumbAction(id, { mainImage: 'recipes/r1/main.jpg', thumbImage: null, thumbFor: 'recipes/r1/main.jpg' })).toBe('none');
    expect(thumbAction(id, { mainImage: null })).toBe('none');
    expect(thumbAction(id, {})).toBe('none');
  });
  it('force regenerates a matching thumb', () => {
    expect(thumbAction(id, { mainImage: 'recipes/r1/main.jpg', thumbFor: 'recipes/r1/main.jpg' }, true)).toBe('generate');
  });
  it('clears when mainImage is removed or unusable', () => {
    expect(thumbAction(id, { mainImage: null, thumbImage: 'recipes/r1/thumb.jpg', thumbFor: 'recipes/r1/main.jpg' })).toBe('clear');
    expect(thumbAction(id, { mainImage: '', thumbFor: 'x' })).toBe('clear');
    expect(thumbAction(id, { mainImage: 'recipes/other/main.jpg', thumbImage: 'recipes/r1/thumb.jpg', thumbFor: 'x' })).toBe('clear');
    expect(thumbAction(id, { mainImage: 'recipes/other/main.jpg' })).toBe('none');
  });
});

describe('resizeToJpeg (sharp)', () => {
  const png = (w: number, h: number, alpha = false) =>
    sharp({ create: { width: w, height: h, channels: alpha ? 4 : 3, background: alpha ? { r: 255, g: 0, b: 0, alpha: 0 } : '#c0392b' } }).png().toBuffer();

  it('downsizes to the long edge and encodes JPEG', async () => {
    const out = await resizeToJpeg(await png(2400, 1200), THUMB_IMAGE);
    expect([out.width, out.height]).toEqual([600, 300]);
    expect(out.data[0]).toBe(0xff);
    expect(out.data[1]).toBe(0xd8);
    expect((await sharp(out.data).metadata()).format).toBe('jpeg');
  });

  it('never upscales', async () => {
    const out = await resizeToJpeg(await png(320, 200), MAIN_IMAGE);
    expect([out.width, out.height]).toEqual([320, 200]);
  });

  it('applies EXIF orientation and strips metadata', async () => {
    // 400×200 stored, orientation 6 (rotate 90° CW) → displayed 200×400
    const src = await sharp({ create: { width: 400, height: 200, channels: 3, background: '#2e86de' } })
      .jpeg()
      .withMetadata({ orientation: 6, exif: { IFD0: { Copyright: 'someone' } } })
      .toBuffer();
    const out = await resizeToJpeg(src, MAIN_IMAGE);
    expect([out.width, out.height]).toEqual([200, 400]);
    const meta = await sharp(out.data).metadata();
    expect(meta.orientation).toBeUndefined();
    expect(meta.exif).toBeUndefined();
  });

  it('flattens transparency onto white', async () => {
    const out = await resizeToJpeg(await png(50, 50, true), THUMB_IMAGE);
    const { data } = await sharp(out.data).raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeGreaterThan(240);
  });

  it('rejects non-images and SVG', async () => {
    await expect(resizeToJpeg(Buffer.from('<html>not an image</html>'), THUMB_IMAGE)).rejects.toBeInstanceOf(NotAnImageError);
    await expect(resizeToJpeg(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'), THUMB_IMAGE)).rejects.toBeInstanceOf(NotAnImageError);
  });
});

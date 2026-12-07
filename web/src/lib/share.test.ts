import { describe, expect, it } from 'vitest';
import { inferAudioMime, isPdfFile, sharedInput, splitUrlAndText } from './shareInbox';
import { isHeic, passThroughUpload, PdfTooLargeError, uploadErrorMessage } from './image';
import { normalizeUploadAudioType } from './voice';

describe('Android share → draft input', () => {
  it('keeps the title also when there is no text', () => {
    expect(sharedInput({ title: 'Omas Linzer Torte', url: 'https://x.at/r/1' })).toEqual({ url: 'https://x.at/r/1', text: 'Omas Linzer Torte' });
  });
  it('removes every copy of the link from the text', () => {
    const r = sharedInput({ text: 'Schau mal https://x.at/r/1 lecker!\nhttps://x.at/r/1', url: 'https://x.at/r/1' });
    expect(r.url).toBe('https://x.at/r/1');
    expect(r.text).toBe('Schau mal lecker!');
    expect(splitUrlAndText('https://a.b/c https://a.b/c').text).toBeUndefined();
  });
  it('finds the link inside the text and does not duplicate a title that is already there', () => {
    expect(sharedInput({ title: 'Hummus', text: 'Hummus – so gut https://insta.com/p/1).' })).toEqual({ url: 'https://insta.com/p/1', text: 'Hummus – so gut ).' });
    expect(sharedInput({ text: 'Rezept: 200 g Mehl' })).toEqual({ url: undefined, text: 'Rezept: 200 g Mehl' });
  });
  it('drops bare WhatsApp audio filenames from title when audio clips are shared, but keeps real titles', () => {
    const clip = new Blob([new Uint8Array(4)], { type: 'audio/ogg' });
    expect(sharedInput({ title: 'PTT-20261202-WA0001.opus', audioFiles: [clip] })).toEqual({ url: undefined, text: undefined });
    expect(sharedInput({ title: 'Omas Kibbeh Rezept', audioFiles: [clip] })).toEqual({ url: undefined, text: 'Omas Kibbeh Rezept' });
  });
  it('drops bare PDF filenames from title when PDFs are shared, but keeps real titles', () => {
    const pdf = new Blob([new Uint8Array(4)], { type: 'application/pdf' });
    expect(isPdfFile('application/pdf', 'recipe.bin')).toBe(true);
    expect(isPdfFile('application/octet-stream', 'Omas_Torte.PDF')).toBe(true);
    expect(isPdfFile('image/jpeg', 'photo.jpg')).toBe(false);
    expect(sharedInput({ title: 'Omas_Torte.pdf', pdfFiles: [pdf] })).toEqual({ url: undefined, text: undefined });
    expect(sharedInput({ title: 'Omas Torte Rezept', pdfFiles: [pdf] })).toEqual({ url: undefined, text: 'Omas Torte Rezept' });
  });
  it('infers audio MIME types from WhatsApp .opus / application/ogg shares', () => {
    expect(inferAudioMime('audio/ogg; codecs=opus', 'PTT-20261202-WA0001.opus')).toBe('audio/ogg');
    expect(inferAudioMime('application/ogg', 'PTT-20261202-WA0001.opus')).toBe('audio/ogg');
    expect(inferAudioMime('', 'PTT-20261202-WA0001.opus')).toBe('audio/ogg');
    expect(inferAudioMime('application/octet-stream', 'voice.m4a')).toBe('audio/mp4');
    expect(normalizeUploadAudioType(new Blob([new Uint8Array(4)], { type: 'application/ogg' }))).toEqual({ contentType: 'audio/ogg', ext: 'ogg' });
  });
});

describe('photo & PDF formats', () => {
  it('HEIC passes through with the right name and type; others must be re-encoded', () => {
    const heic = new File([new Uint8Array(4)], 'IMG_1.HEIC', { type: '' });
    expect(isHeic(heic)).toBe(true);
    expect(passThroughUpload(heic)).toMatchObject({ ext: 'heic', contentType: 'image/heic' });
    expect(passThroughUpload(new Blob([new Uint8Array(4)], { type: 'image/heif' }))).toMatchObject({ ext: 'heif', contentType: 'image/heif' });
    expect(passThroughUpload(new File([new Uint8Array(4)], 'a.avif', { type: 'image/avif' }))).toBeNull();
    expect(passThroughUpload(new Blob([new Uint8Array(4)], { type: 'application/octet-stream' }))).toBeNull();
  });
  it('maps PdfTooLargeError to localized import.pdfTooLarge message', () => {
    const fakeT = ((k: string, opts?: Record<string, unknown>) => `${k}:${opts?.name ?? ''}`) as never;
    expect(uploadErrorMessage(new PdfTooLargeError('huge.pdf'), fakeT)).toBe('import.pdfTooLarge:huge.pdf');
  });
});

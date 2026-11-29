import { describe, it, expect } from 'vitest';
import { normalizeImportFields, parseBody } from '../src/lib/importParse';

describe('parseBody', () => {
  it('accepts parsed JSON, strings, buffers and text/plain raw bodies', () => {
    expect(parseBody({ url: 'x' })).toEqual({ url: 'x' });
    expect(parseBody('{"text":"hi"}')).toEqual({ text: 'hi' });
    expect(parseBody(Buffer.from('{"text":"hi"}'))).toEqual({ text: 'hi' });
    expect(parseBody({}, Buffer.from('{"url":"u"}'))).toEqual({ url: 'u' });
    expect(parseBody(undefined, Buffer.from('{"url":"u"}'))).toEqual({ url: 'u' });
    expect(parseBody('not json')).toBeNull();
    expect(parseBody('[1,2]')).toBeNull();
  });
});

describe('normalizeImportFields', () => {
  it('treats empty strings and "null" as absent', () => {
    expect(normalizeImportFields({ url: '', text: 'null' })).toEqual({ url: undefined, text: undefined });
  });
  it('extracts a URL from text and keeps the rest', () => {
    expect(normalizeImportFields({ url: '', text: 'Mamas Rezept https://www.instagram.com/reel/abc/ unbedingt probieren' })).toEqual({
      url: 'https://www.instagram.com/reel/abc/', text: 'Mamas Rezept  unbedingt probieren',
    });
    expect(normalizeImportFields({ text: 'https://chefkoch.de/r/1' })).toEqual({ url: 'https://chefkoch.de/r/1', text: undefined });
  });
  it('keeps an explicit url and text', () => {
    expect(normalizeImportFields({ url: 'https://a.com/x', text: 'see https://b.com' })).toEqual({ url: 'https://a.com/x', text: 'see https://b.com' });
  });
  it('moves non-URL url field content into text', () => {
    expect(normalizeImportFields({ url: 'Omas Kekse' })).toEqual({ url: undefined, text: 'Omas Kekse' });
  });
});

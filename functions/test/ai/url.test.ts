import { describe, expect, it } from 'vitest';
import { findUrls, isMostlyUrl, normalizeUrl, platformOf } from '../../src/ai/url';

describe('normalizeUrl', () => {
  it('strips tracking params, fragment and trailing slash', () => {
    expect(normalizeUrl('https://www.Chefkoch.de/rezepte/123/Kaiserschmarrn.html/?utm_source=x&utm_medium=y&fbclid=abc#comments')).toBe(
      'https://www.chefkoch.de/rezepte/123/Kaiserschmarrn.html',
    );
    expect(normalizeUrl('https://www.instagram.com/reel/C1abc/?igsh=MWx0dHk=')).toBe('https://www.instagram.com/reel/C1abc');
    expect(normalizeUrl('https://www.instagram.com/reel/DRgnG6oCLyj/?dmpr=MWV5OWtzejJxbzBjYQ==&ig_rid=123')).toBe('https://www.instagram.com/reel/DRgnG6oCLyj');
    expect(normalizeUrl('https://open.example.com/p?id=5&si=xyz')).toBe('https://open.example.com/p?id=5');
    expect(normalizeUrl('https://youtu.be/abc123?si=Qw&feature=shared&t=10')).toBe('https://youtu.be/abc123?t=10');
    expect(normalizeUrl('https://example.com/')).toBe('https://example.com');
  });
  it('keeps meaningful params and adds https', () => {
    expect(normalizeUrl('www.example.com/recipe?id=7&feature=x')).toBe('https://www.example.com/recipe?id=7&feature=x');
  });
  it('rejects garbage', () => {
    expect(normalizeUrl('not a url')).toBeNull();
    expect(normalizeUrl('ftp://x.org/a')).toBeNull();
    expect(normalizeUrl('')).toBeNull();
  });
});

describe('url helpers', () => {
  it('finds urls in shared text', () => {
    expect(findUrls('Schau mal: https://www.tiktok.com/@koch/video/1?_r=1.')).toEqual(['https://www.tiktok.com/@koch/video/1?_r=1']);
    expect(isMostlyUrl('Look at this recipe https://x.com/a')).toBe(true);
    expect(isMostlyUrl('https://x.com/a\n' + 'Zutaten: 200 g Mehl, 2 Eier, Milch, Zucker, Salz und etwas Butter für die Pfanne. Alles verrühren.')).toBe(false);
  });
  it('detects platforms', () => {
    expect(platformOf('https://www.instagram.com/p/x')).toBe('instagram');
    expect(platformOf('https://vm.tiktok.com/abc')).toBe('tiktok');
    expect(platformOf('https://youtu.be/abc')).toBe('youtube');
    expect(platformOf('https://m.youtube.com/watch?v=1')).toBe('youtube');
    expect(platformOf('https://www.chefkoch.de/x')).toBe('web');
  });
});

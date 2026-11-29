import { describe, expect, it } from 'vitest';
import { isGoodJsonLd, parseInstructions, parseIsoDuration, parseRecipeJsonLd, parseYield } from '../../src/ai/jsonld';

const page = (data: unknown) => `<html><head><script type="application/ld+json">${JSON.stringify(data)}</script></head><body></body></html>`;

describe('parseIsoDuration', () => {
  it('parses ISO 8601 durations', () => {
    expect(parseIsoDuration('PT1H30M')).toBe(90);
    expect(parseIsoDuration('PT90M')).toBe(90);
    expect(parseIsoDuration('P0DT2H')).toBe(120);
    expect(parseIsoDuration('P1D')).toBe(1440);
    expect(parseIsoDuration('PT1H5M30S')).toBe(66);
    expect(parseIsoDuration('pt20m')).toBe(20);
    expect(parseIsoDuration('PT0M')).toBeNull();
    expect(parseIsoDuration('PT')).toBeNull();
  });
  it('handles common non-ISO values', () => {
    expect(parseIsoDuration('45 min')).toBe(45);
    expect(parseIsoDuration('1 hour 20 minutes')).toBe(80);
    expect(parseIsoDuration('30')).toBe(30);
    expect(parseIsoDuration(undefined)).toBeNull();
    expect(parseIsoDuration('soon')).toBeNull();
  });
});

describe('parseYield', () => {
  it('extracts servings', () => {
    expect(parseYield('4 servings').servings).toBe(4);
    expect(parseYield('4-6 Portionen').servings).toBe(4);
    expect(parseYield(['4', '4 Portionen']).servings).toBe(4);
    expect(parseYield(['1 Kuchen (26 cm)', '12 Stück']).servings).toBe(12);
    expect(parseYield(6).servings).toBe(6);
    expect(parseYield('Für 4 Personen').servings).toBe(4);
    expect(parseYield(undefined).servings).toBeNull();
  });
});

describe('parseInstructions', () => {
  it('handles HowToSection with HowToSteps', () => {
    const secs = parseInstructions([
      { '@type': 'HowToSection', name: 'Teig', itemListElement: [{ '@type': 'HowToStep', text: 'Mehl sieben.' }, { '@type': 'HowToStep', text: 'Eier <b>unterrühren</b>.' }] },
      { '@type': 'HowToSection', name: 'Füllung', itemListElement: [{ '@type': 'HowToStep', text: 'Topfen mischen.' }] },
    ]);
    expect(secs).toEqual([
      { name: 'Teig', steps: ['Mehl sieben.', 'Eier unterrühren.'] },
      { name: 'Füllung', steps: ['Topfen mischen.'] },
    ]);
  });
  it('handles a single string with newlines or numbering', () => {
    expect(parseInstructions('Mix.\nBake 20 min at 180 °C.')).toEqual([{ steps: ['Mix.', 'Bake 20 min at 180 °C.'] }]);
    expect(parseInstructions('1. Mix flour. 2. Bake at 200. 3. Serve.')).toEqual([{ steps: ['Mix flour.', 'Bake at 200.', 'Serve.'] }]);
    expect(parseInstructions(['Step one', { '@type': 'HowToStep', name: 'Step two' }])).toEqual([{ steps: ['Step one', 'Step two'] }]);
  });
});

describe('parseRecipeJsonLd', () => {
  it('finds a Recipe inside @graph with type arrays', () => {
    const html = page({
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'WebSite', name: 'Site' },
        { '@type': 'BreadcrumbList', itemListElement: [] },
        {
          '@type': ['Recipe', 'NewsArticle'],
          name: 'Kaiserschmarrn',
          author: { '@type': 'Person', name: 'Oma Hilde' },
          image: [{ '@type': 'ImageObject', url: 'https://img.example.com/k.jpg' }],
          recipeYield: ['2', '2 Portionen'],
          prepTime: 'PT15M',
          cookTime: 'PT10M',
          totalTime: 'PT25M',
          recipeIngredient: ['4 Eier', '250 ml Milch', '150 g Mehl &amp; Salz'],
          recipeInstructions: [{ '@type': 'HowToStep', text: 'Eier trennen.' }, { '@type': 'HowToStep', text: 'Backen.' }],
        },
      ],
    });
    const [r] = parseRecipeJsonLd(html);
    expect(r.name).toBe('Kaiserschmarrn');
    expect(r.author).toBe('Oma Hilde');
    expect(r.image).toBe('https://img.example.com/k.jpg');
    expect(r.servings).toBe(2);
    expect([r.prepMinutes, r.cookMinutes, r.totalMinutes]).toEqual([15, 10, 25]);
    expect(r.ingredients).toEqual(['4 Eier', '250 ml Milch', '150 g Mehl & Salz']);
    expect(r.instructions[0].steps).toEqual(['Eier trennen.', 'Backen.']);
    expect(isGoodJsonLd(r)).toBe(true);
  });
  it('handles top-level arrays, broken scripts and missing recipes', () => {
    const html =
      '<script type="application/ld+json">{ broken </script>' +
      `<script type="application/ld+json">${JSON.stringify([{ '@type': 'Organization' }, { '@type': 'http://schema.org/Recipe', name: 'Hummus', recipeIngredient: 'Kichererbsen\nTahini' }])}</script>`;
    const [r] = parseRecipeJsonLd(html);
    expect(r.name).toBe('Hummus');
    expect(r.ingredients).toEqual(['Kichererbsen', 'Tahini']);
    expect(isGoodJsonLd(r)).toBe(false); // no instructions
    expect(parseRecipeJsonLd('<html><body>nothing</body></html>')).toEqual([]);
  });
});

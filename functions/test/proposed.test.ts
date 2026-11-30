import { describe, expect, it, vi } from 'vitest';
import { sanitizeProposed } from '../src/lib/proposed';
import { aiUsageDocId, withDeadline } from '../src/lib/util';

describe('sanitizeProposed', () => {
  it('keeps a well-formed proposal', () => {
    const p = sanitizeProposed({
      text: { original: { title: 'Strudel', ingredients: [{ amount: 2, unit: 'g', name: 'Zucker' }], steps: ['Backen'] }, de: { title: 'Strudel', ingredients: [], steps: ['Backen'] } },
      servings: 4, prepMinutes: null, labels: ['sweets', 'sweets'], source: { type: 'url', url: 'https://x.at/a', name: 'X' },
    });
    expect(p.text?.original.title).toBe('Strudel');
    expect(p.text?.de?.steps).toEqual(['Backen']);
    expect(p).toMatchObject({ servings: 4, prepMinutes: null, labels: ['sweets'], source: { type: 'url', url: 'https://x.at/a', name: 'X' } });
  });
  it('drops garbage text / source / labels / numbers', () => {
    const p = sanitizeProposed({
      text: { original: { title: { x: 1 }, ingredients: 'nope', steps: 5 } },
      source: { type: 'evil', extra: 'x'.repeat(50000) }, labels: 'x', servings: 'lots', cookMinutes: -3, evil: true,
    });
    expect(p.text).toBeUndefined();
    expect(p.source).toBeUndefined();
    expect(p.labels).toBeUndefined();
    expect(p.servings).toBeNull();
    expect(p.cookMinutes).toBeNull();
    expect('evil' in p).toBe(false);
  });
  it('whitelists source fields and strips non-http urls; filters label ids', () => {
    const p = sanitizeProposed({ source: { type: 'manual', url: 'javascript:alert(1)', extra: 1 }, labels: ['ok-1', 'Bad Id', 3, '../x'] });
    expect(p.source).toEqual({ type: 'manual' });
    expect(p.labels).toEqual(['ok-1']);
  });
  it('handles non-objects', () => {
    expect(sanitizeProposed(null)).toEqual({});
    expect(sanitizeProposed('x')).toEqual({});
  });
});

describe('withDeadline / aiUsageDocId', () => {
  it('rejects after the deadline and resolves before it', async () => {
    vi.useFakeTimers();
    const slow = withDeadline(new Promise(() => undefined), 1000, 'too slow');
    vi.advanceTimersByTime(1001);
    await expect(slow).rejects.toThrow('too slow');
    vi.useRealTimers();
    await expect(withDeadline(Promise.resolve(5), 1000, 'x')).resolves.toBe(5);
  });
  it('builds a per-day (Vienna) usage id', () => {
    expect(aiUsageDocId('u1', new Date('2026-03-01T23:30:00Z'))).toBe('u1_2026-03-02');
  });
});

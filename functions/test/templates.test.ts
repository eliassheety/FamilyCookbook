import { describe, it, expect } from 'vitest';
import { renderMail, type MailData } from '../src/email/templates';
import type { Lang } from '@shared/types';

const samples: MailData[] = [
  { kind: 'mention', authorName: 'Mama', recipeTitle: 'Kibbeh <b>', commentText: 'Probier das! <script>', link: 'https://app/r/1#c-2', photoCid: 'photo1' },
  { kind: 'accessRequest', email: 'a@b.at', name: 'Tante', note: 'bitte', referredByName: 'Elias', link: 'https://app/admin' },
  { kind: 'accessRequest', email: 'a@b.at', link: 'https://app/admin' },
  { kind: 'accessApproved', link: 'https://app' },
  { kind: 'accessDeclined', email: 'a@b.at' },
  { kind: 'suggestionNew', suggestedByName: 'Onkel', recipeTitle: 'Strudel', message: 'mehr Zimt', link: 'https://app/r/1' },
  { kind: 'suggestionDecided', recipeTitle: 'Strudel', accepted: true, link: 'https://app/r/1' },
  { kind: 'suggestionDecided', recipeTitle: 'Strudel', accepted: false, link: 'https://app/r/1' },
];

describe('email templates', () => {
  for (const lang of ['de', 'en', 'ar'] as Lang[]) {
    for (const d of samples) {
      it(`${d.kind} renders in ${lang}`, () => {
        const m = renderMail(lang, d);
        expect(m.subject.length).toBeGreaterThan(3);
        expect(m.text.length).toBeGreaterThan(10);
        expect(m.html).toContain(`dir="${lang === 'ar' ? 'rtl' : 'ltr'}"`);
        expect(m.html).not.toContain('<script>');
        if ('link' in d) {
          expect(m.text).toContain(d.link);
          expect(m.html).toContain(d.link);
        }
      });
    }
  }
  it('includes comment text, escapes html and references the inline photo', () => {
    const m = renderMail('de', samples[0]);
    expect(m.text).toContain('Probier das!');
    expect(m.html).toContain('&lt;script&gt;');
    expect(m.html).toContain('Kibbeh &lt;b&gt;');
    expect(m.html).toContain('cid:photo1');
    expect(m.subject).toContain('Mama');
  });
  it('localizes subjects', () => {
    expect(renderMail('de', samples[3]).subject).toBe('Willkommen im Familienkochbuch');
    expect(renderMail('en', samples[3]).subject).toBe('Welcome to the family cookbook');
    expect(renderMail('ar', samples[3]).subject).toMatch(/[؀-ۿ]/);
  });
});

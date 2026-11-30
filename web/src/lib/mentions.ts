export interface Mentionable {
  uid: string;
  name: string;
}

/** If the caret sits right after "@foo", returns where the "@" is and the typed query. */
export function findMentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf('@');
  if (at < 0) return null;
  if (at > 0 && !/\s/.test(before[at - 1])) return null; // e-mail addresses etc.
  const query = before.slice(at + 1);
  if (query.length > 30 || /[\n@]/.test(query)) return null;
  if (/\s\S*\s/.test(query)) return null; // allow at most one space ("Oma Hil")
  return { start: at, query };
}

export function insertMention(text: string, start: number, caret: number, name: string): { text: string; caret: number } {
  const insert = `@${name} `;
  const next = text.slice(0, start) + insert + text.slice(caret);
  return { text: next, caret: start + insert.length };
}

export function suggestMentions(people: Mentionable[], query: string, limit = 6): Mentionable[] {
  const q = query.toLocaleLowerCase().trim();
  return people
    .filter((p) => !q || p.name.toLocaleLowerCase().split(/\s+/).some((part) => part.startsWith(q)) || p.name.toLocaleLowerCase().startsWith(q))
    .slice(0, limit);
}

/** uids of everyone whose "@Name" appears in the text (longest names first so "Oma Hilde" beats "Oma"). */
export function extractMentions(text: string, people: Mentionable[]): string[] {
  const sorted = [...people].sort((a, b) => b.name.length - a.name.length);
  const found = new Set<string>();
  let rest = text;
  for (const p of sorted) {
    const needle = `@${p.name}`;
    if (!p.name) continue;
    let idx = rest.indexOf(needle);
    while (idx >= 0) {
      const after = rest[idx + needle.length];
      if (after === undefined || !/[\p{L}\p{N}]/u.test(after)) {
        found.add(p.uid);
        rest = rest.slice(0, idx) + ' '.repeat(needle.length) + rest.slice(idx + needle.length);
      }
      idx = rest.indexOf(needle, idx + 1);
    }
  }
  return [...found];
}

/** Splits text into plain and mention parts for rendering. */
export function splitMentions(text: string, names: string[]): { text: string; mention: boolean }[] {
  const sorted = names.filter(Boolean).sort((a, b) => b.length - a.length);
  if (!sorted.length) return [{ text, mention: false }];
  const esc = sorted.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`@(?:${esc.join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  const out: { text: string; mention: boolean }[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push({ text: text.slice(last, m.index), mention: false });
    out.push({ text: m[0], mention: true });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), mention: false });
  return out;
}

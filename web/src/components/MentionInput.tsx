import { useRef, useState } from 'react';
import { findMentionQuery, insertMention, suggestMentions, type Mentionable } from '../lib/mentions';

/** Textarea with @mention autocomplete. */
export function MentionInput({ value, onChange, people, placeholder, label }: { value: string; onChange: (v: string) => void; people: Mentionable[]; placeholder?: string; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [q, setQ] = useState<{ start: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const options = q ? suggestMentions(people, q.query) : [];

  const update = (text: string, caret: number) => {
    onChange(text);
    setQ(findMentionQuery(text, caret));
    setActive(0);
  };
  const pick = (p: Mentionable) => {
    const el = ref.current;
    if (!el || !q) return;
    const res = insertMention(value, q.start, el.selectionStart ?? value.length, p.name);
    onChange(res.text);
    setQ(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(res.caret, res.caret);
    });
  };

  return (
    <div className="mention-input">
      <textarea
        ref={ref}
        rows={2}
        dir="auto"
        value={value}
        aria-label={label}
        placeholder={placeholder}
        aria-autocomplete="list"
        aria-expanded={options.length > 0}
        aria-controls="mention-list"
        onChange={(e) => update(e.target.value, e.target.selectionStart ?? e.target.value.length)}
        onKeyDown={(e) => {
          if (!options.length) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => (a + 1) % options.length);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => (a - 1 + options.length) % options.length);
          } else if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault();
            pick(options[active]);
          } else if (e.key === 'Escape') setQ(null);
        }}
        onBlur={() => setTimeout(() => setQ(null), 150)}
      />
      {options.length > 0 && (
        <ul className="mention-list" id="mention-list" role="listbox">
          {options.map((p, i) => (
            <li key={p.uid} role="option" aria-selected={i === active}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p)}>
                @{p.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Lang, LabelCategory } from '@shared/types';
import { useCookbook } from '../data/cookbook';
import { useMemberSession } from '../data/session';
import { createManualLabel, slugify } from '../data/api';
import { LabelChip, labelName } from './LabelChip';
import { Icon } from './Icon';
import { errorMessage } from './States';

const CATS: LabelCategory[] = ['type', 'cuisine', 'method', 'diet', 'occasion', 'effort', 'ingredient', 'other'];

export interface LabelState {
  labels: string[];
  removedLabels: string[];
  manualLabels: string[];
}

export function LabelEditor({ value, onChange }: { value: LabelState; onChange: (v: LabelState) => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const { labels, labelById } = useCookbook();
  const { user } = useMemberSession();
  const [picking, setPicking] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCat, setNewCat] = useState<LabelCategory>('type');
  const [err, setErr] = useState<string | null>(null);

  const add = (id: string) =>
    onChange({
      labels: value.labels.includes(id) ? value.labels : [...value.labels, id],
      manualLabels: value.manualLabels.includes(id) ? value.manualLabels : [...value.manualLabels, id],
      removedLabels: value.removedLabels.filter((x) => x !== id),
    });
  const remove = (id: string) =>
    onChange({
      labels: value.labels.filter((x) => x !== id),
      manualLabels: value.manualLabels.filter((x) => x !== id),
      removedLabels: value.removedLabels.includes(id) ? value.removedLabels : [...value.removedLabels, id],
    });

  const available = useMemo(() => {
    const m = new Map<LabelCategory, typeof labels>();
    for (const l of labels) {
      if (l.status !== 'active' || value.labels.includes(l.id)) continue;
      m.set(l.category, [...(m.get(l.category) ?? []), l]);
    }
    return CATS.filter((c) => m.has(c)).map((c) => [c, m.get(c)!.sort((a, b) => labelName(a, a.id, lang).localeCompare(labelName(b, b.id, lang)))] as const);
  }, [labels, value.labels, lang]);

  async function create() {
    const name = newName.trim();
    if (!name) return;
    setErr(null);
    let id = slugify(name);
    if (labelById.has(id) && labelName(labelById.get(id), id, lang).toLowerCase() !== name.toLowerCase()) id = `${id.slice(0, 39).replace(/-+$/, '')}-${Date.now().toString(36)}`;
    try {
      if (!labelById.has(id)) await createManualLabel(id, user.uid, newCat, { de: name, en: name, ar: name });
      add(id);
      setNewName('');
      setCreating(false);
    } catch (e) {
      setErr(errorMessage(e));
    }
  }

  return (
    <div className="label-editor">
      <div className="chips">
        {value.labels.map((id) => (
          <LabelChip key={id} id={id} label={labelById.get(id)} onRemove={() => remove(id)} />
        ))}
        <button type="button" className="chip chip-add" onClick={() => setPicking((v) => !v)} aria-expanded={picking}>
          <Icon name="plus" size={16} /> {t('edit.addLabel')}
        </button>
      </div>
      {picking && (
        <div className="label-picker">
          {available.map(([cat, ls]) => (
            <div key={cat} className="filter-group">
              <h4>{t(`labelCat.${cat}`)}</h4>
              <div className="chips">
                {ls.map((l) => (
                  <LabelChip key={l.id} id={l.id} label={l} onClick={() => add(l.id)} />
                ))}
              </div>
            </div>
          ))}
          {creating ? (
            <div className="new-label">
              <label className="field">
                <span>{t('edit.newLabelName')}</span>
                <input value={newName} onChange={(e) => setNewName(e.target.value)} dir="auto" />
              </label>
              <label className="field">
                <span>{t('edit.category')}</span>
                <select value={newCat} onChange={(e) => setNewCat(e.target.value as LabelCategory)}>
                  {CATS.map((c) => (
                    <option key={c} value={c}>
                      {t(`labelCat.${c}`)}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="btn btn-primary" onClick={create} disabled={!newName.trim()}>
                {t('edit.createLabel')}
              </button>
              {err && <p className="form-error">{t('common.error', { message: err })}</p>}
            </div>
          ) : (
            <button type="button" className="btn btn-link" onClick={() => setCreating(true)}>
              <Icon name="plus" size={18} /> {t('edit.newLabel')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

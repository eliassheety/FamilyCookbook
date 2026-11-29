import type { Lang } from '@shared/types';
import { useTranslation } from 'react-i18next';
import type { LabelDoc } from '../data/types';

export function labelName(l: LabelDoc | undefined, id: string, lang: Lang): string {
  return l?.names?.[lang] || l?.names?.de || l?.names?.en || id;
}

export function LabelChip({ id, label, active, onClick, onRemove, count }: { id: string; label?: LabelDoc; active?: boolean; onClick?: () => void; onRemove?: () => void; count?: number }) {
  const { t, i18n } = useTranslation();
  const name = labelName(label, id, i18n.language as Lang);
  const cls = `chip cat-${label?.category ?? 'other'}${active ? ' is-active' : ''}${label?.status === 'proposed' ? ' is-proposed' : ''}`;
  if (onRemove)
    return (
      <span className={cls}>
        <span>{name}</span>
        <button type="button" className="chip-x" onClick={onRemove} aria-label={`${t('common.remove')}: ${name}`}>
          ×
        </button>
      </span>
    );
  if (onClick)
    return (
      <button type="button" className={cls} aria-pressed={!!active} onClick={onClick}>
        {name}
        {count != null && <span className="chip-count">{count}</span>}
      </button>
    );
  return <span className={cls}>{name}</span>;
}

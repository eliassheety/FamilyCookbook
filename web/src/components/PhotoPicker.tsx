import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from './Icon';

/** Pick photos from camera or gallery, preview, reorder, remove. */
export function PhotoPicker({ files, onChange, max, showPages = true }: { files: File[]; onChange: (f: File[]) => void; max: number; showPages?: boolean }) {
  const { t } = useTranslation();
  const cam = useRef<HTMLInputElement>(null);
  const gal = useRef<HTMLInputElement>(null);
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);

  const add = (list: FileList | null) => {
    if (!list) return;
    const next = [...files, ...Array.from(list).filter((f) => f.type.startsWith('image/') || f.type === '')];
    onChange(next.slice(0, max));
  };
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= files.length) return;
    const next = files.slice();
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  return (
    <div className="photo-picker">
      {files.length > 0 && (
        <ol className="photo-list">
          {files.map((f, i) => (
            <li key={`${f.name}-${f.size}-${i}`}>
              <img src={urls[i]} alt={showPages ? t('import.page', { n: i + 1 }) : ''} />
              {showPages && <span className="photo-page">{t('import.page', { n: i + 1 })}</span>}
              <div className="photo-actions">
                {showPages && (
                  <>
                    <button type="button" className="icon-btn sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label={t('common.moveUp')}>
                      <Icon name="back" className="flip-rtl" size={18} />
                    </button>
                    <button type="button" className="icon-btn sm" disabled={i === files.length - 1} onClick={() => move(i, 1)} aria-label={t('common.moveDown')}>
                      <Icon name="back" className="flip-ltr" size={18} />
                    </button>
                  </>
                )}
                <button type="button" className="icon-btn sm danger" onClick={() => onChange(files.filter((_, k) => k !== i))} aria-label={t('common.remove')}>
                  <Icon name="trash" size={18} />
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
      {files.length < max && (
        <div className="photo-buttons">
          <button type="button" className="btn btn-soft" onClick={() => cam.current?.click()}>
            <Icon name="camera" /> {t('import.takePhoto')}
          </button>
          <button type="button" className="btn btn-soft" onClick={() => gal.current?.click()}>
            <Icon name="image" /> {t('import.fromGallery')}
          </button>
        </div>
      )}
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => (add(e.target.files), (e.target.value = ''))} />
      <input ref={gal} type="file" accept="image/*" multiple hidden onChange={(e) => (add(e.target.files), (e.target.value = ''))} />
    </div>
  );
}

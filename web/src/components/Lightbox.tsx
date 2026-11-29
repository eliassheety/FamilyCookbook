import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useImageUrl } from './StorageImage';
import { Icon } from './Icon';

/** Full-screen photo viewer with pinch-zoom, double-tap zoom and drag-to-pan. */
export function Lightbox({ paths, index, onClose }: { paths: string[]; index: number; onClose: () => void }) {
  const { t } = useTranslation();
  const [i, setI] = useState(index);
  const [zoom, setZoom] = useState({ s: 1, x: 0, y: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef<{ dist: number; s: number; x: number; y: number; px: number; py: number } | null>(null);
  const lastTap = useRef(0);
  const url = useImageUrl(paths[i]);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function go(d: number) {
    setI((cur) => (cur + d + paths.length) % paths.length);
    setZoom({ s: 1, x: 0, y: 0 });
  }

  function down(e: RPointerEvent) {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length === 2) {
      start.current = { dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), s: zoom.s, x: zoom.x, y: zoom.y, px: 0, py: 0 };
    } else if (pts.length === 1) {
      const now = Date.now();
      if (now - lastTap.current < 280) setZoom((z) => (z.s > 1 ? { s: 1, x: 0, y: 0 } : { s: 2.5, x: 0, y: 0 }));
      lastTap.current = now;
      start.current = { dist: 0, s: zoom.s, x: zoom.x, y: zoom.y, px: e.clientX, py: e.clientY };
    }
  }
  function move(e: RPointerEvent) {
    if (!pointers.current.has(e.pointerId) || !start.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    const st = start.current;
    if (pts.length === 2 && st.dist) {
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      setZoom((z) => ({ ...z, s: Math.min(6, Math.max(1, (st.s * d) / st.dist)) }));
    } else if (pts.length === 1 && zoom.s > 1) {
      setZoom((z) => ({ ...z, x: st.x + (e.clientX - st.px), y: st.y + (e.clientY - st.py) }));
    }
  }
  function up(e: RPointerEvent) {
    const st = start.current;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) {
      // Swipe to change photo when not zoomed.
      if (st && zoom.s === 1 && st.px && Math.abs(e.clientX - st.px) > 60 && paths.length > 1) {
        const rtl = document.documentElement.dir === 'rtl';
        go((e.clientX < st.px) !== rtl ? 1 : -1);
      }
      start.current = null;
      if (zoom.s <= 1.02) setZoom({ s: 1, x: 0, y: 0 });
    }
  }

  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={`${i + 1} / ${paths.length}`}>
      <div className="lightbox-stage" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {url && (
          <img
            src={url}
            alt=""
            draggable={false}
            style={{ transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.s})` }}
          />
        )}
      </div>
      <div className="lightbox-bar">
        {paths.length > 1 && (
          <button className="icon-btn on-dark" onClick={() => go(-1)} aria-label={t('common.back')}>
            <Icon name="back" className="flip-rtl" />
          </button>
        )}
        <span className="lightbox-count">{paths.length > 1 ? `${i + 1} / ${paths.length}` : ''}</span>
        {paths.length > 1 && (
          <button className="icon-btn on-dark" onClick={() => go(1)} aria-label={t('common.open')}>
            <Icon name="back" className="flip-ltr" />
          </button>
        )}
        <button ref={closeRef} className="icon-btn on-dark" onClick={onClose} aria-label={t('common.close')}>
          <Icon name="close" />
        </button>
      </div>
    </div>
  );
}

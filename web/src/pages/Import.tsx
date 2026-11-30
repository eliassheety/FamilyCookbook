import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useMemberSession } from '../data/session';
import { createDraft } from '../data/api';
import { splitUrlAndText, takeSharedPayload } from '../lib/shareInbox';
import { PageHeader } from '../components/Layout';
import { PhotoPicker } from '../components/PhotoPicker';
import { Icon } from '../components/Icon';
import { Spinner, errorMessage } from '../components/States';
import { MAX_IMPORT_PHOTOS } from '../config';

type Tab = 'link' | 'photos' | 'manual';

export default function ImportPage() {
  const { t } = useTranslation();
  const { user } = useMemberSession();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>('link');
  const [raw, setRaw] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [sourceName, setSourceName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const sharedHandled = useRef(false);

  async function submit(via: 'paste' | 'photo' | 'share-target', input: { url?: string; text?: string }, photos: File[]) {
    if (!input.url && !input.text && !photos.length) {
      setErr(t('import.needInput'));
      return;
    }
    setErr(null);
    setBusy(t('app.loading'));
    try {
      const id = await createDraft({
        uid: user.uid,
        via,
        input: { ...input, sourceName: sourceName.trim() || undefined },
        files: photos,
        onProgress: (n, total) => setBusy(t('import.uploading', { n, total })),
      });
      nav(`/drafts/${id}`, { replace: true });
    } catch (e) {
      setErr(t('common.error', { message: errorMessage(e) }));
      setBusy(null);
    }
  }

  // Android share target: the service worker stashed the payload in IndexedDB.
  useEffect(() => {
    if (params.get('shared') !== '1' || sharedHandled.current) return;
    sharedHandled.current = true;
    void (async () => {
      const p = await takeSharedPayload();
      if (!p) return;
      const fromText = splitUrlAndText([p.text, p.url].filter(Boolean).join('\n'));
      const url = p.url || fromText.url;
      let text = fromText.text;
      if (p.title && text && !text.includes(p.title)) text = `${p.title}\n${text}`;
      setBusy(t('import.sharedReceived'));
      await submit('share-target', { url, text }, p.files.slice(0, MAX_IMPORT_PHOTOS));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  if (busy) return <Spinner label={busy} />;

  const tabs: [Tab, string, 'link' | 'camera' | 'pen'][] = [
    ['link', t('import.tabLink'), 'link'],
    ['photos', t('import.tabPhotos'), 'camera'],
    ['manual', t('import.tabManual'), 'pen'],
  ];

  const sourceField = (
    <label className="field">
      <span>
        {t('import.sourceLabel')} <small>({t('common.optional')})</small>
      </span>
      <input value={sourceName} onChange={(e) => setSourceName(e.target.value)} placeholder={t('import.sourcePlaceholder')} dir="auto" />
    </label>
  );

  return (
    <div className="page import">
      <PageHeader title={t('import.title')} />
      {/* All ways in, side by side as big equal cards – labels wrap instead of scrolling. */}
      <div className="choice-grid" role="tablist" aria-label={t('import.title')}>
        {tabs.map(([id, label, icon]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className="choice" onClick={() => setTab(id)}>
            <Icon name={icon} size={28} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {tab === 'link' && (
        <form
          className="panel stack"
          onSubmit={(e) => {
            e.preventDefault();
            void submit('paste', splitUrlAndText(raw), []);
          }}
        >
          <label className="field">
            <span>{t('import.linkLabel')}</span>
            <textarea rows={7} value={raw} onChange={(e) => setRaw(e.target.value)} placeholder={t('import.linkPlaceholder')} dir="auto" />
          </label>
          {'clipboard' in navigator && 'readText' in navigator.clipboard && (
            <button
              type="button"
              className="btn btn-soft align-start"
              onClick={async () => {
                try {
                  const txt = await navigator.clipboard.readText();
                  if (txt) setRaw((r) => (r ? `${r}\n${txt}` : txt));
                } catch {
                  /* permission denied */
                }
              }}
            >
              <Icon name="copy" /> {t('import.pasteFromClipboard')}
            </button>
          )}
          {sourceField}
          {err && <p className="form-error">{err}</p>}
          <button type="submit" className="btn btn-primary btn-lg">
            {t('import.start')}
          </button>
        </form>
      )}

      {tab === 'photos' && (
        <form
          className="panel stack"
          onSubmit={(e) => {
            e.preventDefault();
            void submit('photo', {}, files);
          }}
        >
          <div className="field">
            <span>{t('import.photosLabel')}</span>
            <small className="hint">{t('import.photosHint')}</small>
          </div>
          <PhotoPicker files={files} onChange={setFiles} max={MAX_IMPORT_PHOTOS} />
          {sourceField}
          {err && <p className="form-error">{err}</p>}
          <button type="submit" className="btn btn-primary btn-lg" disabled={!files.length}>
            {t('import.start')}
          </button>
        </form>
      )}

      {tab === 'manual' && (
        <div className="panel stack">
          <p>{t('import.manualBody')}</p>
          <button className="btn btn-primary btn-lg" onClick={() => nav('/new', { state: { sourceName } })}>
            <Icon name="pen" /> {t('import.manualStart')}
          </button>
        </div>
      )}
    </div>
  );
}

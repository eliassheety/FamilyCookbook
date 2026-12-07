import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { Lang } from '@shared/types';
import { useMemberSession } from '../data/session';
import { createDraft } from '../data/api';
import { clearSharedPayload, isPdfFile, peekSharedPayload, sharedInput, splitUrlAndText, type SharedPayload } from '../lib/shareInbox';
import { uploadErrorMessage } from '../lib/image';
import { PageHeader } from '../components/Layout';
import { PhotoPicker } from '../components/PhotoPicker';
import { Icon, type IconName } from '../components/Icon';
import { Spinner } from '../components/States';
import { MAX_IMPORT_AUDIO, MAX_IMPORT_PDFS, MAX_IMPORT_PDF_BYTES, MAX_IMPORT_PHOTOS } from '../config';

const VoiceImport = lazy(() => import('../components/VoiceImport'));

type Tab = 'link' | 'photos' | 'voice' | 'manual';

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function ImportPage() {
  const { t } = useTranslation();
  const { user } = useMemberSession();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => {
    const q = params.get('tab');
    return q === 'photos' || q === 'voice' || q === 'manual' ? q : 'link';
  });
  const [raw, setRaw] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [pdfFiles, setPdfFiles] = useState<File[]>([]);
  const [sourceName, setSourceName] = useState('');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [justMe, setJustMe] = useState(() => params.get('private') === '1');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const sharedHandled = useRef(false);
  /** A share from another app whose upload failed: kept in IndexedDB until it worked (retry / discard). */
  const [pendingShare, setPendingShare] = useState<SharedPayload | null>(null);

  function addPdfs(list: FileList | null) {
    if (!list) return;
    setErr(null);
    const picked = Array.from(list).filter((f) => isPdfFile(f.type, f.name));
    if (!picked.length) return;
    const tooLarge = picked.find((f) => f.size > MAX_IMPORT_PDF_BYTES);
    if (tooLarge) {
      setErr(t('import.pdfTooLarge', { name: tooLarge.name }));
      return;
    }
    setPdfFiles((prev) => {
      const next = [...prev, ...picked];
      if (next.length > MAX_IMPORT_PDFS) setErr(t('import.tooManyPdfs', { max: MAX_IMPORT_PDFS }));
      return next.slice(0, MAX_IMPORT_PDFS);
    });
  }

  async function submit(
    via: 'paste' | 'photo' | 'pdf' | 'voice' | 'share-target',
    input: { url?: string; text?: string; spoken?: boolean; spokenLang?: Lang },
    photos: Blob[],
    onCreated?: () => Promise<void>,
    audioFiles?: Blob[],
    pdfs?: Blob[],
  ): Promise<boolean> {
    if (!input.url && !input.text && !photos.length && !audioFiles?.length && !pdfs?.length) {
      setErr(t('import.needInput'));
      return false;
    }
    setErr(null);
    setBusy(t('app.loading'));
    try {
      const id = await createDraft({
        uid: user.uid,
        via,
        input: {
          ...input,
          sourceName: sourceName.trim() || undefined,
          name: name.trim().replace(/\s+/g, ' ') || undefined,
          note: via === 'photo' || via === 'pdf' ? note.trim() || undefined : undefined,
        },
        files: photos,
        pdfFiles: pdfs,
        audioFiles,
        visibility: justMe ? 'private' : undefined,
        onProgress: (n, total) => {
          const key =
            via === 'voice' || (audioFiles?.length && !photos.length && !pdfs?.length)
              ? 'voice.uploading'
              : pdfs?.length
                ? 'import.uploadingFile'
                : 'import.uploading';
          setBusy(t(key, { n, total }));
        },
      });
      await onCreated?.().catch(() => undefined);
      nav(`/drafts/${id}`, { replace: true });
      return true;
    } catch (e) {
      setErr(uploadErrorMessage(e, t));
      setBusy(null);
      return false;
    }
  }

  async function runShare(p: SharedPayload) {
    setPendingShare(null);
    setBusy(t('import.sharedReceived'));
    const audio = (p.audioFiles ?? []).slice(0, MAX_IMPORT_AUDIO);
    const pdfs = (p.pdfFiles ?? []).slice(0, MAX_IMPORT_PDFS);
    const baseInput = sharedInput(p);
    // Voice messages shared from WhatsApp etc. should use the spoken distillation prompt.
    const input = audio.length ? { ...baseInput, spoken: true } : baseInput;
    // The stash is removed only after the draft exists – a failed upload can be retried.
    const ok = await submit(
      'share-target',
      input,
      p.files.slice(0, MAX_IMPORT_PHOTOS),
      clearSharedPayload,
      audio.length ? audio : undefined,
      pdfs.length ? pdfs : undefined,
    );
    if (!ok) setPendingShare(p);
  }

  // Android share target: the service worker stashed the payload in IndexedDB.
  useEffect(() => {
    if (params.get('shared') !== '1' || sharedHandled.current) return;
    sharedHandled.current = true;
    void (async () => {
      const p = await peekSharedPayload();
      if (p) await runShare(p);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  if (busy) return <Spinner label={busy} />;

  if (pendingShare)
    return (
      <div className="page import">
        <PageHeader title={t('import.title')} />
        <div className="callout callout-warn" role="alert">
          <Icon name="alert" />
          <div>
            <p>
              <strong>{t('import.shareFailed')}</strong>
            </p>
            {err && <p>{err}</p>}
            <div className="btn-row">
              <button type="button" className="btn btn-primary" onClick={() => void runShare(pendingShare)}>
                <Icon name="refresh" /> {t('app.retry')}
              </button>
              <button
                type="button"
                className="btn btn-soft"
                onClick={async () => {
                  await clearSharedPayload();
                  setPendingShare(null);
                  setErr(null);
                }}
              >
                {t('import.shareDiscard')}
              </button>
            </div>
          </div>
        </div>
      </div>
    );

  const tabs: [Tab, string, IconName][] = [
    ['link', t('import.tabLink'), 'link'],
    ['photos', t('import.tabPhotos'), 'camera'],
    ['voice', t('import.tabVoice'), 'mic'],
    ['manual', t('import.tabManual'), 'pen'],
  ];

  const nameField = (
    <label className="field">
      <span>
        {t('import.nameLabel')} <small>({t('common.optional')})</small>
      </span>
      <input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} placeholder={t('import.namePlaceholder')} dir="auto" />
    </label>
  );
  const justMeField = (
    <label className="toggle-row">
      <input type="checkbox" checked={justMe} onChange={(e) => setJustMe(e.target.checked)} />
      <Icon name="lock" />
      <span>
        {t('privacy.importToggle')}
        <small>{t('privacy.privateHint')}</small>
      </span>
    </label>
  );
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
          {nameField}
          {sourceField}
          {justMeField}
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
            const via = pdfFiles.length && !files.length ? 'pdf' : 'photo';
            void submit(via, {}, files, undefined, undefined, pdfFiles.length ? pdfFiles : undefined);
          }}
        >
          <div className="field">
            <span>{t('import.photosLabel')}</span>
            <small className="hint">{t('import.photosHint')}</small>
          </div>
          <PhotoPicker files={files} onChange={setFiles} max={MAX_IMPORT_PHOTOS} />
          <div className="pdf-picker">
            {pdfFiles.length > 0 && (
              <ul className="pdf-list">
                {pdfFiles.map((f, i) => (
                  <li key={`${f.name}-${f.size}-${i}`} className="pdf-item">
                    <Icon name="file" size={22} className="pdf-icon" />
                    <div className="pdf-meta">
                      <strong dir="auto">{f.name}</strong>
                      <small>{formatFileSize(f.size)}</small>
                    </div>
                    <button
                      type="button"
                      className="icon-btn sm danger"
                      onClick={() => setPdfFiles((prev) => prev.filter((_, k) => k !== i))}
                      aria-label={t('common.remove')}
                    >
                      <Icon name="trash" size={18} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {pdfFiles.length < MAX_IMPORT_PDFS && (
              <button type="button" className="btn btn-soft pdf-pick-btn" onClick={() => pdfInputRef.current?.click()}>
                <Icon name="file" size={20} /> {t('import.pickPdf')}
              </button>
            )}
            <input
              ref={pdfInputRef}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              hidden
              onChange={(e) => {
                addPdfs(e.target.files);
                e.target.value = '';
              }}
            />
          </div>
          {nameField}
          <label className="field">
            <span>
              {t('import.noteLabel')} <small>({t('common.optional')})</small>
            </span>
            <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={t('import.notePlaceholder')} dir="auto" />
          </label>
          {sourceField}
          {justMeField}
          {err && <p className="form-error">{err}</p>}
          <button type="submit" className="btn btn-primary btn-lg" disabled={!files.length && !pdfFiles.length}>
            {t('import.start')}
          </button>
        </form>
      )}

      {tab === 'voice' && (
        <Suspense fallback={<Spinner />}>
          <VoiceImport
            nameField={nameField}
            sourceField={sourceField}
            justMeField={justMeField}
            err={err}
            onSubmit={async ({ audioFiles, text, spokenLang }) =>
              submit('voice', { ...(text ? { text } : {}), spoken: true, spokenLang }, [], undefined, audioFiles)
            }
          />
        </Suspense>
      )}

      {tab === 'manual' && (
        <div className="panel stack">
          <p>{t('import.manualBody')}</p>
          {nameField}
          {justMeField}
          <button className="btn btn-primary btn-lg" onClick={() => nav('/new', { state: { sourceName, name, visibility: justMe ? 'private' : 'family' } })}>
            <Icon name="pen" /> {t('import.manualStart')}
          </button>
        </div>
      )}
    </div>
  );
}

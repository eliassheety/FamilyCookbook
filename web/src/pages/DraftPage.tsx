import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { doc, onSnapshot } from 'firebase/firestore';
import type { ExtractedRecipe, Lang } from '@shared/types';
import { db, call, AI_CALL_TIMEOUT } from '../firebase';
import { useMemberSession } from '../data/session';
import { useCookbook } from '../data/cookbook';
import { createRecipe, setDraftStatus, type EditableRecipe } from '../data/api';

/** A draft still 'processing' after this long gets a "Try again" (the server sweep fails it after 10 min). */
const STUCK_AFTER_MS = 5 * 60 * 1000;
import { tsToDate, type DraftDoc } from '../data/types';
import { emptyText } from '../lib/recipeText';
import { PageHeader } from '../components/Layout';
import { RecipeEditor } from '../components/RecipeEditor';
import { DraftKeepAudio } from '../components/RecipeAudioEditor';
import { Empty, ErrorState, Spinner, errorMessage } from '../components/States';
import { useToast } from '../components/Toast';
import { Icon } from '../components/Icon';

/** Every recipe found in the draft (older drafts only have the top-level one). */
export function draftRecipes(d: Pick<DraftDoc, 'result'>): ExtractedRecipe[] {
  const r = d.result;
  if (!r) return [];
  return r.recipes?.length ? r.recipes : [r];
}

/** Recipe id for the n-th recipe of a draft: the draft id, then "<draftId>-1", "<draftId>-2" … (firestore.rules). */
export function draftRecipeId(draftId: string, index: number): string {
  return index === 0 ? draftId : `${draftId}-${index}`;
}

export function draftToEditable(d: DraftDoc, uiLang: Lang, index = 0): EditableRecipe {
  const r = draftRecipes(d)[index] ?? d.result;
  const isVoice = d.via === 'voice' || !!d.input.audioPaths?.length || !!d.input.spoken;
  const fallbackType = d.input.url ? 'url' : d.input.imagePaths?.length ? 'photo' : d.input.pdfPaths?.length ? 'text' : isVoice ? 'manual' : d.input.text ? 'text' : 'manual';
  const src = d.result?.source;
  const source = { ...(src ?? { type: fallbackType }), url: src?.url ?? d.input.url };
  if (d.input.sourceName && !source.name) source.name = d.input.sourceName;
  const hasExtractedContent = (r?.text?.original?.ingredients?.length ?? 0) > 0 || (r?.text?.original?.steps?.length ?? 0) > 0;
  const originalLanguage = !r?.originalLanguage || (r.originalLanguage === 'other' && !hasExtractedContent) ? uiLang : r.originalLanguage;
  return {
    originalLanguage,
    text: r?.text ?? { original: emptyText() },
    servings: r?.servings ?? null,
    prepMinutes: r?.prepMinutes ?? null,
    cookMinutes: r?.cookMinutes ?? null,
    totalMinutes: r?.totalMinutes ?? null,
    labels: r?.labels ?? [],
    removedLabels: [],
    manualLabels: [],
    source,
    flags: r?.flags ?? [],
    nutrition: null,
  };
}

export default function DraftPage() {
  const { id = '' } = useParams();
  const { t, i18n } = useTranslation();
  const { user, displayName } = useMemberSession();
  const nav = useNavigate();
  const toast = useToast();
  const [draft, setDraft] = useState<DraftDoc | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [pick, setPick] = useState<number | null>(null);
  const [keepAudio, setKeepAudio] = useState(true);
  const [keptAnyAudio, setKeptAnyAudio] = useState(false);
  const { recipeById } = useCookbook();
  const processing = draft?.status === 'processing';
  useEffect(() => {
    if (!processing) return;
    const h = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(h);
  }, [processing]);

  useEffect(
    () =>
      onSnapshot(
        doc(db, 'drafts', id),
        (s) => setDraft(s.exists() ? ({ id: s.id, ...s.data() } as DraftDoc) : null),
        (e) => setError(e.message),
      ),
    [id],
  );

  if (error) return <ErrorState message={error} />;
  if (draft === undefined) return <Spinner />;
  if (draft === null) return <Empty title={t('common.notFound')} />;

  async function discard() {
    if (!confirm(t('drafts.discardConfirm'))) return;
    try {
      await setDraftStatus(id, 'discarded');
      toast(t('draft.discarded'));
      nav('/drafts', { replace: true });
    } catch (e) {
      toast(t('common.error', { message: errorMessage(e) }), 'error');
    }
  }

  async function retry() {
    setRetrying(true);
    try {
      await call('reprocessDraft', { draftId: id }, { timeout: AI_CALL_TIMEOUT });
    } catch (e) {
      toast(t('common.error', { message: errorMessage(e) }), 'error');
    } finally {
      setRetrying(false);
    }
  }

  const retryBtn = (
    <button className="btn btn-primary" disabled={retrying} onClick={retry}>
      <Icon name="refresh" /> {t('draft.reprocess')}
    </button>
  );
  const since = tsToDate(draft.updatedAt ?? draft.createdAt)?.getTime();
  const stuck = draft.status === 'processing' && since != null && now - since > STUCK_AFTER_MS && !retrying;

  const discardBtn = (
    <button className="icon-btn" onClick={discard} aria-label={t('drafts.discard')} title={t('drafts.discard')}>
      <Icon name="trash" />
    </button>
  );

  if (draft.status === 'saved' || draft.status === 'discarded')
    return (
      <Empty
        title={t('draft.gone')}
        action={
          <Link className="btn" to={draft.status === 'saved' ? `/r/${id}` : '/drafts'}>
            {t('common.open')}
          </Link>
        }
      />
    );

  if (draft.status === 'processing')
    return (
      <div className="page">
        <PageHeader title={t('drafts.processing')} back>
          {discardBtn}
        </PageHeader>
        <div className="processing">
          <div className="processing-pot" aria-hidden="true">
            <span className="steam">
              <i />
              <i />
              <i />
            </span>
            <img src="/icons/icon-192.png" alt="" width={120} height={120} />
          </div>
          <h2>{t('draft.processingTitle')}</h2>
          <p>{stuck ? t('draft.stuck') : t('draft.processingBody')}</p>
          <div className="btn-row">
            {stuck && retryBtn}
            <Link to="/" className="btn btn-soft">
              {t('common.toHome')}
            </Link>
          </div>
        </div>
      </div>
    );

  if (draft.status === 'failed' && !manual)
    return (
      <div className="page">
        <PageHeader title={t('drafts.failed')} back>
          {discardBtn}
        </PageHeader>
        <Empty
          title={t('draft.failedTitle')}
          body={draft.error ? `${t('draft.failedBody')} (${draft.error})` : t('draft.failedBody')}
          action={
            <div className="btn-row">
              {retryBtn}
              <button className="btn btn-soft" onClick={() => setManual(true)}>
                <Icon name="pen" /> {t('draft.editManually')}
              </button>
            </div>
          }
        />
      </div>
    );

  const warnings = [...(draft.result?.warnings ?? [])];
  if (draft.result && !draft.result.isRecipe) warnings.unshift(t('draft.notRecipe'));

  const found = draftRecipes(draft);
  const multi = found.length > 1;
  const savedId = (i: number) => (recipeById.has(draftRecipeId(id, i)) ? draftRecipeId(id, i) : null);
  const uiLang = i18n.language as Lang;

  async function finish() {
    const any = found.some((_, i) => savedId(i));
    if (found.some((_, i) => !savedId(i)) && !confirm(t('draft.finishConfirm'))) return;
    try {
      const hasAudio = (draft?.input.audioPaths?.length ?? 0) > 0;
      await setDraftStatus(id, any ? 'saved' : 'discarded', any && hasAudio ? keptAnyAudio : undefined);
      nav(any ? '/' : '/drafts', { replace: true });
    } catch (e) {
      toast(t('common.error', { message: errorMessage(e) }), 'error');
    }
  }

  // Several recipes on the photos/page: choose which to check & save (each one on its own).
  if (multi && pick == null)
    return (
      <div className="page">
        <PageHeader title={t('draft.multiFound', { count: found.length })} back>
          {discardBtn}
        </PageHeader>
        <p className="muted">{t('draft.multiHint')}</p>
        {warnings.length > 0 && (
          <div className="callout callout-warn" role="note">
            <Icon name="alert" />
            <ul>
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        )}
        <ol className="multi-list">
          {found.map((r, i) => {
            const done = savedId(i);
            const title = r.text?.[uiLang]?.title || r.text?.original?.title || t('draft.recipeN', { n: i + 1 });
            return (
              <li key={i} className={`multi-item${done ? ' is-saved' : ''}`}>
                <span className="multi-num" aria-hidden="true">
                  {done ? <Icon name="check" size={18} /> : i + 1}
                </span>
                <div className="multi-body">
                  <strong dir="auto">{title}</strong>
                  <small>
                    {t('draft.recipeN', { n: i + 1 })}
                    {r.text?.original?.ingredients?.length ? ` · ${t('edit.ingredients')}: ${r.text.original.ingredients.length}` : ''}
                    {done ? ` · ${t('draft.savedOne')}` : ''}
                  </small>
                </div>
                {done ? (
                  <Link className="btn btn-soft" to={`/r/${done}`}>
                    {t('draft.openSaved')}
                  </Link>
                ) : (
                  <button type="button" className="btn btn-primary" onClick={() => setPick(i)}>
                    {t('draft.review')}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
        <div className="btn-row">
          <button type="button" className="btn btn-soft" onClick={finish}>
            <Icon name="check" /> {t('draft.finish')}
          </button>
        </div>
      </div>
    );

  const index = pick ?? 0;
  const draftAudioPaths = draft.input.audioPaths ?? [];
  return (
    <div className="page page-wide">
      <PageHeader title={multi ? t('draft.recipeN', { n: index + 1 }) : t('edit.newTitle')} back>
        {discardBtn}
      </PageHeader>
      <RecipeEditor
        key={index}
        initial={draftToEditable(draft, uiLang, index)}
        mode="new"
        visibility={draft.visibility ?? 'family'}
        header={
          multi ? (
            <button type="button" className="btn btn-soft align-start" onClick={() => setPick(null)}>
              <Icon name="back" className="flip-rtl" /> {t('draft.allRecipes')} ({found.length})
            </button>
          ) : undefined
        }
        sourcePhotos={draft.input.imagePaths ?? []}
        sourceText={[draft.input.url, draft.input.text, draft.result?.transcript].filter(Boolean).join('\n\n') || undefined}
        warnings={multi ? [] : warnings}
        duplicates={draft.possibleDuplicates ?? []}
        extraSection={
          draftAudioPaths.length > 0 ? (
            <DraftKeepAudio audioPaths={draftAudioPaths} keep={keepAudio} onChange={setKeepAudio} />
          ) : undefined
        }
        onSave={async (data, _message, visibility) => {
          const keepThisAudio = draftAudioPaths.length > 0 && keepAudio;
          const recipeId = await createRecipe({
            id: draftRecipeId(id, index),
            draftId: id,
            data,
            uid: user.uid,
            name: displayName,
            originalImages: draft.input.imagePaths ?? [],
            originalAudio: keepThisAudio ? draftAudioPaths : undefined,
            visibility,
          });
          const nextKeptAny = keptAnyAudio || keepThisAudio;
          if (keepThisAudio) setKeptAnyAudio(true);
          toast(t('edit.saved'));
          const rest = found.filter((_, i) => i !== index && !savedId(i));
          if (!multi || rest.length === 0) {
            await setDraftStatus(id, 'saved', draftAudioPaths.length > 0 ? nextKeptAny : undefined);
            nav(`/r/${recipeId}`, { replace: true });
          } else setPick(null);
        }}
      />
    </div>
  );
}

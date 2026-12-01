import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { collection, deleteDoc, doc, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import type { Lang } from '@shared/types';
import { db } from '../firebase';
import { useCookbook } from '../data/cookbook';
import { useMemberSession } from '../data/session';
import { uploadDisplayPhoto } from '../data/api';
import { uploadErrorMessage } from '../lib/image';
import { tsToDate, type CommentDoc } from '../data/types';
import { extractMentions, splitMentions } from '../lib/mentions';
import { intlLocale } from '../i18n';
import { MAX_COMMENT_PHOTOS } from '../config';
import { MentionInput } from './MentionInput';
import { PhotoPicker } from './PhotoPicker';
import { StorageImage } from './StorageImage';
import { Lightbox } from './Lightbox';
import { Icon } from './Icon';
import { errorMessage } from './States';
import { useToast } from './Toast';

export function useComments(recipeId: string) {
  const [comments, setComments] = useState<CommentDoc[] | null>(null);
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'recipes', recipeId, 'comments'), orderBy('createdAt', 'asc')),
        (s) => setComments(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommentDoc, 'id'>) }))),
        () => setComments([]),
      ),
    [recipeId],
  );
  return comments;
}

function CommentText({ text, names }: { text: string; names: string[] }) {
  return (
    <p className="comment-text" dir="auto">
      {splitMentions(text, names).map((p, i) => (p.mention ? <bdi key={i} className="mention">{p.text}</bdi> : <span key={i}>{p.text}</span>))}
    </p>
  );
}

function CommentItem({ c, recipeId, names }: { c: CommentDoc; recipeId: string; names: string[] }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const { user, isAdmin } = useMemberSession();
  const { people, personByUid } = useCookbook();
  const toast = useToast();
  const authorName = personByUid.get(c.authorUid)?.name ?? c.authorName;
  const [showOriginal, setShowOriginal] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(c.text);
  const [lightbox, setLightbox] = useState<number | null>(null);
  const mine = c.authorUid === user.uid;
  const translated = c.language && c.language !== lang ? c.translations?.[lang] : undefined;
  const date = tsToDate(c.createdAt);

  async function saveEdit() {
    try {
      await updateDoc(doc(db, 'recipes', recipeId, 'comments', c.id), { text: draft.trim(), mentions: extractMentions(draft, people), editedAt: serverTimestamp() });
      setEditing(false);
    } catch (e) {
      toast(t('common.error', { message: errorMessage(e) }), 'error');
    }
  }

  return (
    <li className="comment">
      <div className="comment-head">
        <strong>{authorName}</strong>
        {date && <time dateTime={date.toISOString()}>{new Intl.DateTimeFormat(intlLocale(lang), { dateStyle: 'medium' }).format(date)}</time>}
        {c.editedAt && <small>({t('comments.edited')})</small>}
        <span className="grow" />
        {mine && !editing && (
          <button className="icon-btn sm" onClick={() => setEditing(true)} aria-label={t('comments.editComment')}>
            <Icon name="pen" size={18} />
          </button>
        )}
        {(mine || isAdmin) && (
          <button
            className="icon-btn sm danger"
            aria-label={t('common.delete')}
            onClick={() => confirm(t('comments.deleteConfirm')) && deleteDoc(doc(db, 'recipes', recipeId, 'comments', c.id)).catch((e) => toast(errorMessage(e), 'error'))}
          >
            <Icon name="trash" size={18} />
          </button>
        )}
      </div>
      {editing ? (
        <div className="stack">
          <MentionInput value={draft} onChange={setDraft} people={people} label={t('comments.editComment')} />
          <div className="btn-row">
            <button className="btn btn-primary" onClick={saveEdit} disabled={!draft.trim()}>
              {t('common.save')}
            </button>
            <button className="btn btn-soft" onClick={() => (setEditing(false), setDraft(c.text))}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      ) : (
        <>
          <CommentText text={translated && !showOriginal ? translated : c.text} names={names} />
          {translated && (
            <button className="btn btn-link sm" onClick={() => setShowOriginal((v) => !v)}>
              <Icon name="translate" size={16} /> {showOriginal ? t('comments.showTranslation') : t('comments.showOriginal')}
            </button>
          )}
        </>
      )}
      {c.imagePaths?.length > 0 && (
        <div className="comment-photos" data-carousel>
          {c.imagePaths.map((p, i) => (
            <button key={p} className="thumb" onClick={() => setLightbox(i)} aria-label={`${authorName} ${i + 1}`}>
              <StorageImage path={p} alt="" />
            </button>
          ))}
        </div>
      )}
      {lightbox != null && <Lightbox paths={c.imagePaths} index={lightbox} onClose={() => setLightbox(null)} />}
    </li>
  );
}

export function Comments({ recipeId, comments }: { recipeId: string; comments: CommentDoc[] | null }) {
  const { t } = useTranslation();
  const { user, displayName } = useMemberSession();
  const { people } = useCookbook();
  const toast = useToast();
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [showPhotos, setShowPhotos] = useState(false);
  const [busy, setBusy] = useState(false);
  const names = useMemo(() => people.map((p) => p.name), [people]);
  const mentionable = useMemo(() => people.filter((p) => p.uid !== user.uid), [people, user.uid]);

  async function send() {
    if (!text.trim() && !files.length) return;
    setBusy(true);
    try {
      const ref = doc(collection(db, 'recipes', recipeId, 'comments'));
      const imagePaths: string[] = [];
      for (let i = 0; i < files.length; i++) imagePaths.push(await uploadDisplayPhoto(`comments/${recipeId}/${ref.id}/${i}.jpg`, files[i]));
      await setDoc(ref, {
        authorUid: user.uid,
        authorName: displayName,
        text: text.trim(),
        imagePaths,
        mentions: extractMentions(text, mentionable),
        createdAt: serverTimestamp(),
        editedAt: null,
      });
      setText('');
      setFiles([]);
      setShowPhotos(false);
    } catch (e) {
      toast(uploadErrorMessage(e, t), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="comments" aria-labelledby="comments-h">
      <h2 id="comments-h">
        {t('comments.title')} {comments?.length ? <span className="pill">{comments.length}</span> : null}
      </h2>
      {comments && comments.length === 0 && <p className="muted">{t('comments.empty')}</p>}
      <ul className="comment-list">
        {comments?.map((c) => (
          <CommentItem key={c.id} c={c} recipeId={recipeId} names={names} />
        ))}
      </ul>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <MentionInput value={text} onChange={setText} people={mentionable} placeholder={t('comments.placeholder')} label={t('comments.placeholder')} />
        {showPhotos && <PhotoPicker files={files} onChange={setFiles} max={MAX_COMMENT_PHOTOS} showPages={false} />}
        <div className="composer-bar">
          <button type="button" className="icon-btn" onClick={() => setShowPhotos((v) => !v)} aria-label={t('comments.addPhoto')} aria-pressed={showPhotos}>
            <Icon name="camera" />
          </button>
          <small className="muted">{t('comments.mentionHint')}</small>
          <span className="grow" />
          <button type="submit" className="btn btn-primary" disabled={busy || (!text.trim() && !files.length)}>
            <Icon name="send" className="flip-rtl" /> {busy ? t('common.sending') : t('comments.send')}
          </button>
        </div>
      </form>
    </section>
  );
}

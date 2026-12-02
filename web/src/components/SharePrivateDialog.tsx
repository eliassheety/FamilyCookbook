// Lazy-loaded "Share with the family" dialog for private recipes (keeps PhotoPicker out of initial RecipeView JS).
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { useMemberSession } from '../data/session';
import { publishRecipe, uploadDisplayPhoto } from '../data/api';
import { uploadErrorMessage } from '../lib/image';
import { Modal } from './Modal';
import { PhotoPicker } from './PhotoPicker';
import { Icon } from './Icon';
import { useToast } from './Toast';

export default function SharePrivateDialog({ recipeId, onClose }: { recipeId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { user, displayName } = useMemberSession();
  const toast = useToast();
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);

  async function share() {
    setBusy(true);
    try {
      await publishRecipe(recipeId);
      if (text.trim() || files.length) {
        const ref = doc(collection(db, 'recipes', recipeId, 'comments'));
        const imagePaths: string[] = [];
        for (let i = 0; i < files.length; i++) imagePaths.push(await uploadDisplayPhoto(`comments/${recipeId}/${ref.id}/${i}.jpg`, files[i]));
        await setDoc(ref, { authorUid: user.uid, authorName: displayName, text: text.trim(), imagePaths, mentions: [], createdAt: serverTimestamp(), editedAt: null });
      }
      toast(t('privacy.shared'));
      onClose();
    } catch (e) {
      toast(uploadErrorMessage(e, t), 'error');
      setBusy(false);
    }
  }

  return (
    <Modal
      title={t('privacy.shareTitle')}
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-primary btn-lg" onClick={share} disabled={busy}>
          <Icon name="share" /> {busy ? t('common.saving') : t('privacy.shareNow')}
        </button>
      }
    >
      <div className="stack">
        <p>{t('privacy.shareBody')}</p>
        <div className="field">
          <span>
            {t('privacy.sharePhoto')} <small>({t('common.optional')})</small>
          </span>
          <PhotoPicker files={files} onChange={setFiles} max={1} showPages={false} />
        </div>
        <label className="field">
          <span>{t('privacy.shareComment')}</span>
          <textarea rows={3} dir="auto" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
      </div>
    </Modal>
  );
}

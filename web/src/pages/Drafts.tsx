import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { Lang } from '@shared/types';
import { useCookbook } from '../data/cookbook';
import { setDraftStatus } from '../data/api';
import { tsMillis, tsToDate } from '../data/types';
import { intlLocale } from '../i18n';
import { PageHeader } from '../components/Layout';
import { Empty, errorMessage } from '../components/States';
import { useToast } from '../components/Toast';
import { StorageImage } from '../components/StorageImage';
import { Icon } from '../components/Icon';

export default function Drafts() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const { openDrafts } = useCookbook();
  const toast = useToast();
  const drafts = [...openDrafts].sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
  const fmt = new Intl.DateTimeFormat(intlLocale(lang), { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="page">
      <PageHeader title={t('drafts.title')} />
      {drafts.length === 0 ? (
        <Empty
          title={t('drafts.empty')}
          body={t('drafts.emptyBody')}
          action={
            <Link to="/import" className="btn btn-primary">
              <Icon name="plus" /> {t('home.addRecipe')}
            </Link>
          }
        />
      ) : (
        <ul className="draft-list">
          {drafts.map((d) => {
            const title = d.result?.text?.original?.title || d.input.name || d.input.url || d.input.text?.slice(0, 60) || t('drafts.untitled');
            const date = tsToDate(d.createdAt);
            const icon = d.via === 'voice' || d.input.audioPaths?.length ? 'mic' : d.input.url ? 'link' : 'pen';
            return (
              <li key={d.id} className={`draft-item status-${d.status}`}>
                <Link to={`/drafts/${d.id}`} className="draft-link">
                  <span className="draft-thumb">{d.input.imagePaths?.[0] ? <StorageImage path={d.input.imagePaths[0]} alt="" /> : <Icon name={icon} />}</span>
                  <span className="draft-text">
                    <strong dir="auto">{title}</strong>
                    <small>
                      <span className="status-dot" /> {t(`drafts.${d.status as 'processing' | 'ready' | 'failed'}`)} · {t(`drafts.via.${d.via}`)}
                      {date ? ` · ${fmt.format(date)}` : ''}
                    </small>
                  </span>
                </Link>
                <button
                  className="icon-btn danger"
                  aria-label={t('drafts.discard')}
                  onClick={() => {
                    if (confirm(t('drafts.discardConfirm'))) setDraftStatus(d.id, 'discarded').catch((e) => toast(t('common.error', { message: errorMessage(e) }), 'error'));
                  }}
                >
                  <Icon name="trash" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

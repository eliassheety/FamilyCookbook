import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import type { Lang, Member } from '@shared/types';
import { db, call } from '../firebase';
import { useMemberSession } from '../data/session';
import { useCookbook } from '../data/cookbook';
import { restoreRecipe } from '../data/api';
import { tsMillis, tsToDate, type RequestDoc, type SuggestionDoc } from '../data/types';
import { displayTitle, iso } from '../lib/recipeText';
import { intlLocale } from '../i18n';
import { PageHeader } from '../components/Layout';
import { LabelChip } from '../components/LabelChip';
import { SuggestionCard } from '../components/SuggestionCard';
import { Empty, Spinner, errorMessage } from '../components/States';
import { Icon, type IconName } from '../components/Icon';
import { useToast } from '../components/Toast';

type Tab = 'requests' | 'members' | 'suggestions' | 'labels' | 'trash';
const SECTIONS: { id: Tab; icon: IconName }[] = [
  { id: 'requests', icon: 'users' },
  { id: 'suggestions', icon: 'pen' },
  { id: 'labels', icon: 'tag' },
  { id: 'members', icon: 'shield' },
  { id: 'trash', icon: 'trash' },
];

function useOpen<T>(col: string, field = 'status', value = 'open') {
  const [items, setItems] = useState<(T & { id: string })[] | null>(null);
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, col), where(field, '==', value)),
        (s) => setItems(s.docs.map((d) => ({ id: d.id, ...(d.data() as T) }))),
        () => setItems([]),
      ),
    [col, field, value],
  );
  return items;
}

function useAction() {
  const toast = useToast();
  const { t } = useTranslation();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, fn: () => Promise<unknown>, okText?: string) => {
    setBusy(key);
    try {
      await fn();
      toast(okText ?? t('admin.done'));
    } catch (e) {
      toast(t('common.error', { message: errorMessage(e) }), 'error');
    } finally {
      setBusy(null);
    }
  };
  return { busy, run };
}

function Requests() {
  const { t } = useTranslation();
  const items = useOpen<RequestDoc>('accessRequests');
  const { personByUid } = useCookbook();
  const { busy, run } = useAction();
  if (!items) return <Spinner />;
  if (!items.length) return <Empty title={t('admin.noRequests')} />;
  const referrer = (r: RequestDoc) => (r.referredBy && personByUid.get(r.referredBy)?.name) || r.referredByName || '';
  return (
    <ul className="admin-list">
      {items.map((r) => (
        <li key={r.id}>
          <div>
            <strong>{r.name || r.email}</strong>
            <small dir="ltr">{r.email}</small>
            <small>{r.type === 'referral' ? t('admin.referredBy', { name: iso(referrer(r)) }) : t('admin.selfRequest')}</small>
            {r.note && <p dir="auto">{r.note}</p>}
          </div>
          <div className="btn-row">
            <button className="btn btn-primary" disabled={!!busy} onClick={() => run(r.id, () => call('decideAccessRequest', { requestId: r.id, approve: true, role: 'member' }))}>
              {t('admin.approveMember')}
            </button>
            <button className="btn btn-soft" disabled={!!busy} onClick={() => run(r.id, () => call('decideAccessRequest', { requestId: r.id, approve: true, role: 'admin' }))}>
              {t('admin.approveAdmin')}
            </button>
            <button className="btn btn-soft danger" disabled={!!busy} onClick={() => run(r.id, () => call('decideAccessRequest', { requestId: r.id, approve: false }))}>
              {t('admin.decline')}
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Members() {
  const { t } = useTranslation();
  const { user } = useMemberSession();
  const [members, setMembers] = useState<(Member & { id: string })[] | null>(null);
  const { people } = useCookbook();
  const { busy, run } = useAction();
  useEffect(() => onSnapshot(collection(db, 'members'), (s) => setMembers(s.docs.map((d) => ({ id: d.id, ...(d.data() as Member) })))), []);
  if (!members) return <Spinner />;
  const nameOf = (email: string) => people.find((p) => p.email === email)?.name;
  const me = (user.email ?? '').toLowerCase();
  return (
    <ul className="admin-list">
      {[...members]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((m) => (
          <li key={m.id}>
            <div>
              <strong>
                {nameOf(m.id) ?? m.displayName ?? m.id} {m.id === me && <small>({t('admin.you')})</small>}
              </strong>
              <small dir="ltr">{m.id}</small>
              <span className={`role role-${m.role}`}>{t(`settings.role.${m.role}`)}</span>
            </div>
            {m.id !== me && (
              <div className="btn-row">
                <button
                  className="btn btn-soft"
                  disabled={!!busy}
                  onClick={() => run(m.id, () => call('setMemberRole', { email: m.id, role: m.role === 'admin' ? 'member' : 'admin' }))}
                >
                  {m.role === 'admin' ? t('admin.makeMember') : t('admin.makeAdmin')}
                </button>
                <button
                  className="btn btn-soft danger"
                  disabled={!!busy}
                  onClick={() => confirm(t('admin.removeConfirm', { email: m.id })) && run(m.id, () => call('setMemberRole', { email: m.id, role: 'remove' }))}
                >
                  {t('admin.removeMember')}
                </button>
              </div>
            )}
          </li>
        ))}
    </ul>
  );
}

function Suggestions() {
  const { t } = useTranslation();
  const items = useOpen<SuggestionDoc>('suggestions');
  const { recipeById } = useCookbook();
  if (!items) return <Spinner />;
  if (!items.length) return <Empty title={t('admin.noSuggestions')} />;
  return (
    <ul className="admin-list">
      {items.map((s) => (
        <SuggestionCard key={s.id} s={s} recipe={recipeById.get(s.recipeId)} />
      ))}
    </ul>
  );
}

function ProposedLabels() {
  const { t } = useTranslation();
  const { labels, recipeById } = useCookbook();
  const { busy, run } = useAction();
  const { i18n } = useTranslation();
  const proposed = labels.filter((l) => l.status === 'proposed');
  if (!proposed.length) return <Empty title={t('admin.noLabels')} />;
  return (
    <ul className="admin-list">
      {proposed.map((l) => {
        const r = l.proposedFor ? recipeById.get(l.proposedFor) : undefined;
        return (
          <li key={l.id}>
            <div>
              <LabelChip id={l.id} label={l} />
              <small>
                {t(`labelCat.${l.category}`)} · {l.names.de} / {l.names.en} / <span lang="ar">{l.names.ar}</span>
              </small>
              {r && (
                <Link to={`/r/${r.id}`} className="small" dir="auto">
                  {displayTitle(r, i18n.language as Lang)}
                </Link>
              )}
            </div>
            <div className="btn-row">
              <button
                className="btn btn-primary"
                disabled={!!busy}
                onClick={() =>
                  run(l.id, async () => {
                    const res = await call('decideLabel', { labelId: l.id, approve: true });
                    if (res.backfilled) alert(t('admin.backfilled', { count: res.backfilled }));
                  })
                }
              >
                {t('admin.approveLabel')}
              </button>
              <button className="btn btn-soft danger" disabled={!!busy} onClick={() => run(l.id, () => call('decideLabel', { labelId: l.id, approve: false }))}>
                {t('admin.rejectLabel')}
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Trash() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const { recipes } = useCookbook();
  const { busy, run } = useAction();
  const trashed = recipes.filter((r) => r.deletedAt).sort((a, b) => tsMillis(b.deletedAt) - tsMillis(a.deletedAt));
  const fmt = new Intl.DateTimeFormat(intlLocale(lang), { dateStyle: 'medium' });
  return (
    <>
      <p className="muted">{t('admin.purgeHint')}</p>
      {!trashed.length ? (
        <Empty title={t('admin.trashEmpty')} />
      ) : (
        <ul className="admin-list">
          {trashed.map((r) => {
            const d = tsToDate(r.deletedAt);
            return (
              <li key={r.id}>
                <div>
                  <Link to={`/r/${r.id}`} dir="auto">
                    <strong>{displayTitle(r, lang)}</strong>
                  </Link>
                  {d && <small>{t('admin.deletedOn', { date: fmt.format(d) })}</small>}
                </div>
                <button className="btn btn-soft" disabled={!!busy} onClick={() => run(r.id, () => restoreRecipe(r.id), t('recipe.restored'))}>
                  <Icon name="refresh" /> {t('common.restore')}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export default function Admin() {
  const { t } = useTranslation();
  const { isAdmin } = useMemberSession();
  const { labels, recipes } = useCookbook();
  const requests = useOpen<RequestDoc>('accessRequests');
  const suggestions = useOpen<SuggestionDoc>('suggestions');
  const [params, setParams] = useSearchParams();
  const tab = (SECTIONS.find((x) => x.id === params.get('s'))?.id ?? null) as Tab | null;
  if (!isAdmin) return <Empty title={t('admin.notAdmin')} />;

  const counts: Record<Tab, number> = {
    requests: requests?.length ?? 0,
    members: 0,
    suggestions: suggestions?.length ?? 0,
    labels: labels.filter((l) => l.status === 'proposed').length,
    trash: recipes.filter((r) => r.deletedAt).length,
  };
  // Pushed (not replaced) so the phone's back button returns to the overview.
  const open = (id: Tab) => setParams({ s: id });

  if (!tab)
    return (
      <div className="page admin">
        <PageHeader title={t('admin.title')}>
          <Link className="icon-btn" to="/settings" aria-label={t('nav.settings')}>
            <Icon name="gear" />
          </Link>
        </PageHeader>
        <ul className="section-list">
          {SECTIONS.map(({ id, icon }) => (
            <li key={id}>
              <button type="button" className={`section-card${counts[id] > 0 && id !== 'trash' ? ' has-todo' : ''}`} onClick={() => open(id)}>
                <span className="section-icon">
                  <Icon name={icon} />
                </span>
                <span className="section-text">
                  <strong>{t(`admin.${id}`)}</strong>
                  <small>{t(`admin.sectionHint.${id}`)}</small>
                </span>
                {counts[id] > 0 && <span className={`pill${id === 'trash' ? ' muted-pill' : ''}`}>{counts[id]}</span>}
                <Icon name="back" className="section-chevron flip-ltr" size={20} />
              </button>
            </li>
          ))}
        </ul>
      </div>
    );

  return (
    <div className="page page-wide admin">
      <PageHeader title={t(`admin.${tab}`)} back onBack={() => (history.state?.idx > 0 ? history.back() : setParams({}, { replace: true }))} />
      {tab === 'requests' && <Requests />}
      {tab === 'members' && <Members />}
      {tab === 'suggestions' && <Suggestions />}
      {tab === 'labels' && <ProposedLabels />}
      {tab === 'trash' && <Trash />}
    </div>
  );
}

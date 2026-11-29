import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import type { Lang, Member, RecipeText, Suggestion } from '@shared/types';
import { db, call } from '../firebase';
import { useMemberSession } from '../data/session';
import { useCookbook } from '../data/cookbook';
import { restoreRecipe } from '../data/api';
import { tsMillis, tsToDate, type RecipeDoc, type RequestDoc, type SuggestionDoc } from '../data/types';
import { diffLines, type DiffLine } from '../lib/diff';
import { displayTitle, iso } from '../lib/recipeText';
import { intlLocale } from '../i18n';
import { PageHeader } from '../components/Layout';
import { LabelChip, labelName } from '../components/LabelChip';
import { Empty, Spinner, errorMessage } from '../components/States';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';

type Tab = 'requests' | 'members' | 'suggestions' | 'labels' | 'trash';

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
  const { busy, run } = useAction();
  if (!items) return <Spinner />;
  if (!items.length) return <Empty title={t('admin.noRequests')} />;
  return (
    <ul className="admin-list">
      {items.map((r) => (
        <li key={r.id}>
          <div>
            <strong>{r.name || r.email}</strong>
            <small dir="ltr">{r.email}</small>
            <small>{r.type === 'referral' ? t('admin.referredBy', { name: iso(r.referredByName ?? '') }) : t('admin.selfRequest')}</small>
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

/** Flattens the editable parts of a recipe into comparable lines. */
function recipeLines(text: RecipeText | undefined, meta: Pick<Suggestion['proposed'], 'servings' | 'prepMinutes' | 'cookMinutes' | 'totalMinutes' | 'labels' | 'source'>, labelText: (id: string) => string): string[] {
  if (!text) return [];
  return [
    `# ${text.title}`,
    ...(text.description ? [text.description] : []),
    ...text.ingredients.map((i) => `• ${[i.amount ?? '', i.unit ?? '', i.name, i.note ? `(${i.note})` : ''].filter(Boolean).join(' ')}`),
    ...text.steps.map((s, k) => `${k + 1}. ${s}`),
    ...(text.notes ? [`✎ ${text.notes}`] : []),
    `⏲ ${meta.servings ?? '–'} / ${meta.prepMinutes ?? '–'} / ${meta.cookMinutes ?? '–'} / ${meta.totalMinutes ?? '–'}`,
    `🏷 ${meta.labels.map(labelText).join(', ')}`,
    `↗ ${[meta.source.name, meta.source.author, meta.source.url].filter(Boolean).join(' · ')}`,
  ];
}

function DiffColumn({ lines, side }: { lines: DiffLine[]; side: 'old' | 'new' }) {
  return (
    <div className="diff-col" dir="auto">
      {lines
        .filter((l) => l.kind === 'same' || (side === 'old' ? l.kind === 'del' : l.kind === 'add'))
        .map((l, i) => (
          <div key={i} className={`diff-line diff-${l.kind}`}>
            {l.text}
          </div>
        ))}
    </div>
  );
}

function SuggestionCard({ s, recipe }: { s: SuggestionDoc; recipe?: RecipeDoc }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const { labelById } = useCookbook();
  const { busy, run } = useAction();
  const lt = (id: string) => labelName(labelById.get(id), id, lang);
  const before = recipe ? recipeLines(recipe.text.original, { ...recipe, servings: recipe.servings ?? null, prepMinutes: recipe.prepMinutes ?? null, cookMinutes: recipe.cookMinutes ?? null, totalMinutes: recipe.totalMinutes ?? null }, lt) : [];
  const after = recipeLines(s.proposed.text.original, s.proposed, lt);
  const diff = diffLines(before, after);
  return (
    <li className="suggestion">
      <header>
        <strong>{t('admin.suggestedBy', { name: iso(s.suggestedByName) })}</strong>{' '}
        {recipe && (
          <Link to={`/r/${recipe.id}`} dir="auto">
            {t('admin.forRecipe', { title: iso(displayTitle(recipe, lang)) })}
          </Link>
        )}
        {s.message && <p dir="auto">“{s.message}”</p>}
        {recipe && recipe.version !== s.baseVersion && <p className="muted small">v{s.baseVersion} → v{recipe.version}</p>}
      </header>
      <div className="diff">
        <div>
          <h4>{t('admin.current')}</h4>
          <DiffColumn lines={diff} side="old" />
        </div>
        <div>
          <h4>{t('admin.proposed')}</h4>
          <DiffColumn lines={diff} side="new" />
        </div>
      </div>
      <div className="btn-row">
        <button className="btn btn-primary" disabled={!!busy} onClick={() => run(s.id, () => call('decideSuggestion', { suggestionId: s.id, accept: true }))}>
          <Icon name="check" /> {t('admin.accept')}
        </button>
        <button className="btn btn-soft danger" disabled={!!busy} onClick={() => run(s.id, () => call('decideSuggestion', { suggestionId: s.id, accept: false }))}>
          {t('admin.reject')}
        </button>
      </div>
    </li>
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
  const [tab, setTab] = useState<Tab>('requests');
  if (!isAdmin) return <Empty title={t('admin.notAdmin')} />;

  const counts: Record<Tab, number> = {
    requests: requests?.length ?? 0,
    members: 0,
    suggestions: suggestions?.length ?? 0,
    labels: labels.filter((l) => l.status === 'proposed').length,
    trash: recipes.filter((r) => r.deletedAt).length,
  };
  const tabs: [Tab, string][] = [
    ['requests', t('admin.requests')],
    ['suggestions', t('admin.suggestions')],
    ['labels', t('admin.labels')],
    ['members', t('admin.members')],
    ['trash', t('admin.trash')],
  ];

  return (
    <div className="page page-wide admin">
      <PageHeader title={t('admin.title')}>
        <Link className="icon-btn" to="/settings" aria-label={t('nav.settings')}>
          <Icon name="gear" />
        </Link>
      </PageHeader>
      <div className="tabs scroll" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className="tab" onClick={() => setTab(id)}>
            {label}
            {counts[id] > 0 && <span className="pill">{counts[id]}</span>}
          </button>
        ))}
      </div>
      {tab === 'requests' && <Requests />}
      {tab === 'members' && <Members />}
      {tab === 'suggestions' && <Suggestions />}
      {tab === 'labels' && <ProposedLabels />}
      {tab === 'trash' && <Trash />}
    </div>
  );
}

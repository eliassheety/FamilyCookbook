import { useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { Lang, Suggestion } from '@shared/types';
import { call } from '../firebase';
import { useCookbook } from '../data/cookbook';
import type { RecipeDoc, SuggestionDoc } from '../data/types';
import { diffLines, type DiffLine } from '../lib/diff';
import { recipeLines } from '../lib/suggestionLines';
import { displayTitle, iso } from '../lib/recipeText';
import { labelName } from './LabelChip';
import { errorMessage } from './States';
import { Icon } from './Icon';
import { useToast } from './Toast';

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

const isStaleError = (e: unknown) =>
  (e as { code?: string })?.code === 'functions/failed-precondition' && (e as { details?: { reason?: string } })?.details?.reason === 'stale';

/** One open suggestion with a current/proposed diff and accept/reject (used in Admin and RecipeView). */
export function SuggestionCard({ s, recipe, showRecipeLink = true, highlight = false }: { s: SuggestionDoc; recipe?: RecipeDoc; showRecipeLink?: boolean; highlight?: boolean }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const toast = useToast();
  const { labelById, personByUid } = useCookbook();
  const [busy, setBusy] = useState(false);
  const [serverStale, setServerStale] = useState(false);
  const lt = (id: string) => labelName(labelById.get(id), id, lang);

  const proposed = (s.proposed && typeof s.proposed === 'object' ? s.proposed : {}) as Partial<Suggestion['proposed']>;
  const proposedText = proposed.text && typeof proposed.text === 'object' ? proposed.text.original : undefined;
  const complete = !!proposedText && typeof proposedText.title === 'string' && !!proposedText.title;
  const before = recipe ? recipeLines(recipe.text?.original, recipe, lt) : [];
  const after = recipeLines(proposedText, proposed, lt);
  const diff = diffLines(before, after);
  const currentVersion = recipe?.version ?? 1;
  const stale = serverStale || (!!recipe && currentVersion !== s.baseVersion);
  const name = personByUid.get(s.suggestedBy)?.name ?? s.suggestedByName ?? '?';

  async function decide(accept: boolean, force = false) {
    setBusy(true);
    try {
      await call('decideSuggestion', { suggestionId: s.id, accept, ...(force ? { force: true } : {}) });
      toast(t('admin.done'));
    } catch (e) {
      if (isStaleError(e)) setServerStale(true);
      toast(t('common.error', { message: errorMessage(e) }), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={`suggestion${highlight ? ' is-highlighted' : ''}`} id={`suggestion-${s.id}`}>
      <header>
        <strong>{t('admin.suggestedBy', { name: iso(name) })}</strong>{' '}
        {recipe && showRecipeLink && (
          <Link to={`/r/${recipe.id}?suggestion=${s.id}`} dir="auto">
            {t('admin.forRecipe', { title: iso(displayTitle(recipe, lang)) })}
          </Link>
        )}
        {s.message && <p dir="auto">“{s.message}”</p>}
        {stale && (
          <p className="callout callout-warn small" role="alert">
            {t('admin.stale', { from: s.baseVersion, to: currentVersion })}
          </p>
        )}
        {!complete && <p className="callout callout-warn small">{t('admin.incomplete')}</p>}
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
        {stale ? (
          <button className="btn btn-primary" disabled={busy || !complete} onClick={() => decide(true, true)}>
            <Icon name="check" /> {t('admin.applyAnyway')}
          </button>
        ) : (
          <button className="btn btn-primary" disabled={busy || !complete} onClick={() => decide(true)}>
            <Icon name="check" /> {t('admin.accept')}
          </button>
        )}
        <button className="btn btn-soft danger" disabled={busy} onClick={() => decide(false)}>
          {t('admin.reject')}
        </button>
      </div>
    </li>
  );
}

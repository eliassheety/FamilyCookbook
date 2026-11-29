import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

export function Spinner({ label }: { label?: string }) {
  const { t } = useTranslation();
  return (
    <div className="state state-loading" role="status">
      <span className="steam" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span>{label ?? t('app.loading')}</span>
    </div>
  );
}

export function Empty({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="state state-empty">
      <h2>{title}</h2>
      {body && <p>{body}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="state state-error" role="alert">
      <p>{t('common.error', { message })}</p>
      {onRetry && (
        <button className="btn" onClick={onRetry}>
          {t('app.retry')}
        </button>
      )}
    </div>
  );
}

export function NotFound({ text }: { text?: string }) {
  const { t } = useTranslation();
  return (
    <Empty
      title={text ?? t('common.notFound')}
      action={
        <Link className="btn" to="/">
          {t('common.toHome')}
        </Link>
      }
    />
  );
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message.replace(/^Firebase: /, '');
  return String(e);
}

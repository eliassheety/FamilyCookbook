// Maps AI/infra failures of callables to HttpsErrors with a clear code + message (the web app localises by code + details.reason).
import { HttpsError } from 'firebase-functions/v2/https';

export type AiFailReason = 'no-key' | 'busy' | 'rejected' | 'incomplete' | 'unknown';

export function aiFailReason(e: unknown): AiFailReason {
  const err = e as { status?: number; message?: string; name?: string; code?: string } | undefined;
  const msg = `${err?.message ?? ''} ${err?.name ?? ''} ${err?.code ?? ''}`;
  if (/ANTHROPIC_API_KEY|api[_ -]?key|authentication/i.test(msg) || err?.status === 401 || err?.status === 403) return 'no-key';
  if (typeof err?.status === 'number') {
    if (err.status === 429 || err.status === 529 || err.status >= 500) return 'busy';
    if (err.status === 400 || err.status === 413) return 'rejected';
  }
  if (/APIConnection|Timeout|ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch failed|overloaded/i.test(msg)) return 'busy';
  if (/incomplete|invalid recipe text|no ingredients|MissingToolOutput|without the expected result/i.test(msg)) return 'incomplete';
  return 'unknown';
}

const MESSAGES: Record<AiFailReason, [ConstructorParameters<typeof HttpsError>[0], string]> = {
  'no-key': ['failed-precondition', 'The AI is not set up (API key missing or invalid) — an admin needs to check ANTHROPIC_API_KEY (docs/SETUP.md).'],
  busy: ['unavailable', 'The AI service is busy right now — please try again in a minute.'],
  rejected: ['invalid-argument', 'The AI could not process this recipe text — please check it and try again.'],
  incomplete: ['internal', 'The AI returned an incomplete result — please try again.'],
  unknown: ['internal', 'The AI request failed — please try again.'],
};

/** Wraps any error from an AI call into an HttpsError (HttpsErrors pass through unchanged). */
export function aiHttpsError(e: unknown): HttpsError {
  if (e instanceof HttpsError) return e;
  const reason = aiFailReason(e);
  const [code, message] = MESSAGES[reason];
  return new HttpsError(code, message, { reason });
}

export function aiKeyConfigured(): boolean {
  const key = process.env.ANTHROPIC_API_KEY ?? '';
  return !!key && key !== 'unset';
}

// Global options, params and secrets. Imported first by src/index.ts.
import { setGlobalOptions } from 'firebase-functions/v2';
import { defineSecret, defineString } from 'firebase-functions/params';

export const REGION = 'europe-west3';
setGlobalOptions({ region: REGION, maxInstances: 10 });

export const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');
export const GEMINI_API_KEY = defineSecret('GEMINI_API_KEY');
export const GMAIL_USER = defineSecret('GMAIL_USER');
export const GMAIL_APP_PASSWORD = defineSecret('GMAIL_APP_PASSWORD');
export const MAIL_SECRETS = [GMAIL_USER, GMAIL_APP_PASSWORD];

export const INITIAL_ADMINS = defineString('INITIAL_ADMINS', {
  default: '',
  description: 'Comma-separated emails allowed to claim admin while no admin exists',
});
export const APP_URL = defineString('APP_URL', {
  default: '',
  description: 'Public app URL for email links (default https://<project>.web.app)',
});

// Read by src/ai via process.env (declared here so deploy knows them).
export const AI_MODEL = defineString('AI_MODEL', { default: 'claude-sonnet-5-5' });
export const AI_MODEL_FAST = defineString('AI_MODEL_FAST', { default: 'claude-haiku-5-5' });
export const GEMINI_MODEL = defineString('GEMINI_MODEL', { default: 'gemini-2.5-flash' });

export function appUrl(): string {
  let v = '';
  try {
    v = APP_URL.value();
  } catch {
    /* not resolvable outside a function runtime */
  }
  if (v) return v.replace(/\/+$/, '');
  const project = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || 'localhost';
  return `https://${project}.web.app`;
}

export function initialAdmins(): string[] {
  let v = '';
  try {
    v = INITIAL_ADMINS.value();
  } catch {
    /* ignore */
  }
  return v
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

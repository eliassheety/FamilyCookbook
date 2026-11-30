// iPhone Shortcut import endpoint + import token management.
import { onRequest, onCall, HttpsError } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { db, bucket, auth, FieldValue, Timestamp } from './lib/firebase';
import { requireMember, reqString, reqDocId } from './lib/auth';
import {
  asLang, detectImageType, generateToken, hashToken, isBase64, parseBearer, rateLimitStep, splitBase64Images,
} from './lib/util';
import { normalizeImportFields, parseBody } from './lib/importParse';
import type { Draft, ImportInput, ImportToken, Lang } from '@shared/types';

const MAX_IMAGES = 6;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_TOKENS_PER_USER = 10;

const MSG: Record<string, Record<Lang, string>> = {
  ok: { de: 'Gespeichert – im Kochbuch prüfen', en: 'Saved – review it in the cookbook', ar: 'تم الحفظ – راجعها في كتاب الطبخ' },
  empty: { de: 'Nichts zum Importieren gefunden', en: 'Nothing to import', ar: 'لا يوجد شيء للاستيراد' },
  bad: { de: 'Ungültige Anfrage', en: 'Invalid request', ar: 'طلب غير صالح' },
  tooMany: { de: 'Zu viele Importe – bitte später erneut versuchen', en: 'Too many imports – try again later', ar: 'عمليات استيراد كثيرة – حاول لاحقاً' },
  image: { de: 'Bild ungültig oder zu groß (max. 6 Bilder, je 8 MB)', en: 'Invalid or too large image (max 6 images, 8 MB each)', ar: 'صورة غير صالحة أو كبيرة جداً (حد أقصى 6 صور، 8 ميغابايت لكل منها)' },
  error: { de: 'Fehler beim Speichern', en: 'Error while saving', ar: 'حدث خطأ أثناء الحفظ' },
};
const UNAUTH = 'Ungültiger oder widerrufener Import-Schlüssel / Invalid or revoked import token';

export const importHttp = onRequest(
  { invoker: 'public', memory: '512MiB', timeoutSeconds: 60, maxInstances: 5 },
  async (req, res) => {
    let lang: Lang = 'de';
    const reply = (status: number, ok: boolean, msgKey: keyof typeof MSG | null, extra: Record<string, unknown> = {}, raw?: string) =>
      res.status(status).json({ ok, ...extra, message: raw ?? (msgKey ? MSG[msgKey][lang] : '') });

    if (req.method !== 'POST') {
      res.set('Allow', 'POST');
      return void reply(405, false, 'bad');
    }

    const token = parseBearer(req.headers.authorization);
    if (!token) return void reply(401, false, null, {}, UNAUTH);
    const hash = hashToken(token);
    const tokRef = db.doc(`importTokens/${hash}`);
    const tokSnap = await tokRef.get();
    const tok = tokSnap.data() as (ImportToken & { tokenId?: string }) | undefined;
    if (!tok || tok.revoked) return void reply(401, false, null, {}, UNAUTH);

    // Still a member? (email from Auth is authoritative)
    let email = '';
    try {
      const u = await auth().getUser(tok.uid);
      if (u.emailVerified && u.email) email = u.email.toLowerCase();
    } catch {
      /* user deleted */
    }
    if (!email || !(await db.doc(`members/${email}`).get()).exists) return void reply(401, false, null, {}, UNAUTH);
    const profile = await db.doc(`users/${tok.uid}`).get();
    lang = asLang(profile.get('language'));

    // Rate limit (fixed window per token).
    const rlRef = db.doc(`importRateLimits/${hash}`);
    const allowed = await db.runTransaction(async (tx) => {
      const s = await tx.get(rlRef);
      const step = rateLimitStep(s.data() as { windowStart: number; count: number } | undefined, Date.now(), RATE_LIMIT, RATE_WINDOW_MS);
      if (step.allowed) tx.set(rlRef, step.state);
      return step.allowed;
    });
    if (!allowed) return void reply(429, false, 'tooMany');

    const body = parseBody(req.body, (req as { rawBody?: Buffer }).rawBody);
    if (!body) return void reply(400, false, 'bad');
    const { url, text } = normalizeImportFields(body);
    const b64 = splitBase64Images(body.images);
    if (b64.length > MAX_IMAGES) return void reply(400, false, 'image');
    const images: { data: Buffer; mediaType: string; ext: string }[] = [];
    for (const s of b64) {
      if (!isBase64(s) || s.length > Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 4) return void reply(400, false, 'image');
      const data = Buffer.from(s, s.includes('-') || s.includes('_') ? 'base64url' : 'base64');
      const type = detectImageType(data);
      if (!type || data.length > MAX_IMAGE_BYTES) return void reply(400, false, 'image');
      images.push({ data, ...type });
    }
    if (!url && !text && !images.length) return void reply(400, false, 'empty');

    try {
      const draftRef = db.collection('drafts').doc();
      const imagePaths: string[] = [];
      for (const [i, img] of images.entries()) {
        const path = `uploads/${tok.uid}/${draftRef.id}/${i}.${img.ext}`;
        await bucket().file(path).save(img.data, { contentType: img.mediaType, resumable: false });
        imagePaths.push(path);
      }
      const input: ImportInput = {};
      if (url) input.url = url;
      if (text) input.text = text;
      if (imagePaths.length) input.imagePaths = imagePaths;
      const draft: Omit<Draft, 'createdAt' | 'updatedAt'> & Record<string, unknown> = {
        ownerUid: tok.uid,
        status: 'processing',
        via: 'shortcut',
        input,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };
      await draftRef.set(draft);
      const now = FieldValue.serverTimestamp();
      await tokRef.update({ lastUsedAt: now });
      if (tok.tokenId) await db.doc(`users/${tok.uid}/importTokens/${tok.tokenId}`).update({ lastUsedAt: now }).catch(() => undefined);
      return void reply(200, true, 'ok', { draftId: draftRef.id });
    } catch (e) {
      logger.error('importHttp failed', { error: String(e) });
      return void reply(500, false, 'error');
    }
  },
);

export const createImportToken = onCall({ invoker: "public" }, async (req) => {
  const caller = await requireMember(req);
  const label = reqString((req.data as { label?: unknown })?.label, 'label', 60);
  const active = await db.collection(`users/${caller.uid}/importTokens`).where('revoked', '==', false).count().get();
  if (active.data().count >= MAX_TOKENS_PER_USER) throw new HttpsError('resource-exhausted', 'Too many active import tokens');

  const token = generateToken();
  const hash = hashToken(token);
  const metaRef = db.collection(`users/${caller.uid}/importTokens`).doc();
  const batch = db.batch();
  batch.create(db.doc(`importTokens/${hash}`), {
    uid: caller.uid, label, tokenId: metaRef.id, createdAt: FieldValue.serverTimestamp(), lastUsedAt: null, revoked: false,
  });
  batch.create(metaRef, { label, createdAt: FieldValue.serverTimestamp(), lastUsedAt: null, revoked: false });
  await batch.commit();
  return { token, tokenId: metaRef.id };
});

export const revokeImportToken = onCall({ invoker: "public" }, async (req) => {
  const caller = await requireMember(req);
  const tokenId = reqDocId((req.data as { tokenId?: unknown })?.tokenId, 'tokenId');
  const metaRef = db.doc(`users/${caller.uid}/importTokens/${tokenId}`);
  if (!(await metaRef.get()).exists) throw new HttpsError('not-found', 'Token not found');
  const toks = await db.collection('importTokens').where('uid', '==', caller.uid).where('tokenId', '==', tokenId).get();
  const batch = db.batch();
  for (const d of toks.docs) batch.update(d.ref, { revoked: true, revokedAt: Timestamp.now() });
  batch.update(metaRef, { revoked: true });
  await batch.commit();
  return { ok: true };
});

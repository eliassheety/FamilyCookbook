// iPhone Shortcut import endpoint + import token management.
import { onRequest, onCall, HttpsError } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { db, bucket, auth, FieldValue, Timestamp } from './lib/firebase';
import { requireMember, reqString, reqDocId } from './lib/auth';
import {
  asLang, detectImageType, generateToken, hashToken, isBase64, parseBearer, rateLimitStep, splitBase64Images,
} from './lib/util';
import { importName, normalizeImportFields, parseBody } from './lib/importParse';
import { IMPORT_ORIGINAL, normalizeImage } from './lib/aiImage';
import type { Draft, ImportInput, ImportToken, Lang } from '@shared/types';

const MAX_IMAGES = 6;
/** Per photo (decoded bytes). The Shortcut shrinks photos to 2000 px JPEG (~1 MB) first. */
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
/** Whole request body. Cloud Run rejects HTTP/1 requests over 32 MiB before the function runs — stay below. */
export const MAX_BODY_BYTES = 30 * 1024 * 1024;
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_TOKENS_PER_USER = 10;

const MSG: Record<string, Record<Lang, string>> = {
  ok: { de: 'Gespeichert – im Kochbuch prüfen', en: 'Saved – review it in the cookbook', ar: 'تم الحفظ – راجعها في كتاب الطبخ' },
  empty: { de: 'Nichts zum Importieren gefunden', en: 'Nothing to import', ar: 'لا يوجد شيء للاستيراد' },
  bad: { de: 'Ungültige Anfrage', en: 'Invalid request', ar: 'طلب غير صالح' },
  tooMany: { de: 'Zu viele Importe – bitte später erneut versuchen', en: 'Too many imports – try again later', ar: 'عمليات استيراد كثيرة – حاول لاحقاً' },
  image: { de: 'Bild ungültig oder zu groß (max. 6 Bilder, je 4 MB)', en: 'Invalid or too large image (max 6 images, 4 MB each)', ar: 'صورة مش صالحة أو كبيرة كتير (بالكتير 6 صور، كل وحدة 4 ميغا)' },
  tooBig: {
    de: 'Zu viele oder zu große Fotos auf einmal (zusammen max. 30 MB) – bitte weniger Fotos teilen.',
    en: 'Too many or too large photos at once (30 MB in total at most) – please share fewer photos.',
    ar: 'صور كتير أو كبيرة كتير مرة وحدة (بالكتير 30 ميغا كلها سوا) – شارك صور أقل.',
  },
  error: { de: 'Fehler beim Speichern', en: 'Error while saving', ar: 'حدث خطأ أثناء الحفظ' },
};
const UNAUTH = 'Ungültiger oder widerrufener Import-Schlüssel / Invalid or revoked import token';

export const importHttp = onRequest(
  { invoker: 'public', memory: '1GiB', timeoutSeconds: 120, maxInstances: 5 }, // HEIC decoding (WASM) needs memory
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

    const rawLen = (req as { rawBody?: Buffer }).rawBody?.length ?? Number(req.headers['content-length'] ?? 0);
    if (rawLen > MAX_BODY_BYTES) return void reply(413, false, 'tooBig');
    const body = parseBody(req.body, (req as { rawBody?: Buffer }).rawBody);
    if (!body) return void reply(400, false, 'bad');
    const { url, text } = normalizeImportFields(body);
    const name = importName(body);
    const b64 = splitBase64Images(body.images);
    if (b64.length > MAX_IMAGES) return void reply(400, false, 'image');
    const images: { data: Buffer; mediaType: string; ext: string }[] = [];
    for (const s of b64) {
      if (!isBase64(s) || s.length > Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 4) return void reply(400, false, 'image');
      const data = Buffer.from(s, s.includes('-') || s.includes('_') ? 'base64url' : 'base64');
      const type = detectImageType(data);
      if (!type) return void reply(400, false, 'image');
      if (data.length > MAX_IMAGE_BYTES) return void reply(413, false, 'image');
      // Any format (HEIC from iPhones too) → EXIF-rotated JPEG ≤ 2400 px, so browsers can show the originals.
      try {
        const jpg = await normalizeImage(data, { base: IMPORT_ORIGINAL, maxB64: 8_000_000 });
        images.push({ data: jpg.data, mediaType: 'image/jpeg', ext: 'jpg' });
      } catch (e) {
        logger.warn('importHttp: image not decodable', { error: String(e) });
        return void reply(400, false, 'image');
      }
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
      if (name) input.name = name;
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

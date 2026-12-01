// One-off / idempotent data migration, run by .github/workflows/deploy.yml BEFORE each deploy:
// recipes created before private recipes existed have no `visibility` field. The app lists recipes with
// `where('visibility', '==', 'family')` (security rules require it), so they need visibility: 'family'.
// Uses Application Default Credentials (the keyless deploy identity). Usage: node scripts/backfill-visibility.mjs <projectId>
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const projectId = process.argv[2] || process.env.GCLOUD_PROJECT;
if (!projectId) throw new Error('project id missing');
initializeApp({ credential: applicationDefault(), projectId });
const db = getFirestore();
const snap = await db.collection('recipes').select('visibility').get();
const writer = db.bulkWriter();
let updated = 0;
let failed = 0;
writer.onWriteError((err) => {
  if (err.failedAttempts < 3) return true; // retry transient errors
  failed++;
  console.error(`visibility backfill failed for ${err.documentRef.path}:`, err.message);
  return false;
});
const writes = [];
for (const d of snap.docs) {
  const v = d.get('visibility');
  if (v === 'family' || v === 'private') continue;
  writes.push(
    writer
      .update(d.ref, { visibility: 'family', updatedBy: 'system' })
      .then(() => {
        updated++;
      })
      .catch(() => {
        /* logged and counted in onWriteError */
      }),
  );
}
await Promise.all(writes);
await writer.close();
console.log(`visibility backfill: ${updated} of ${snap.size} recipes updated${failed ? ` (${failed} failed)` : ''}`);
if (failed > 0) process.exit(1);

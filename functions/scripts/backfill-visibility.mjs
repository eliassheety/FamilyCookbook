// One-off / idempotent data migration, run by .github/workflows/deploy.yml right after each deploy:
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
let n = 0;
for (const d of snap.docs) {
  const v = d.get('visibility');
  if (v === 'family' || v === 'private') continue;
  writer.update(d.ref, { visibility: 'family', updatedBy: 'system' });
  n++;
}
await writer.close();
console.log(`visibility backfill: ${n} of ${snap.size} recipes updated`);

/** Archive the probe's published templates and drop its asset. */
import { MspClient, isMspApiError } from '@1440io/msp-api';
import { env } from '../env.ts';

const client = new MspClient({ apiKey: env.apiKey!, baseUrl: env.baseUrl });
const ids = process.argv.slice(2);
const assetId = process.env['PROBE_ASSET_ID'];

for (const id of ids) {
  await client.admin.templates.archive(id).then(
    (t) => console.log(`  archived ${id} → ${t.status}`),
    (e: unknown) => console.log(`  archive ${id} failed: ${isMspApiError(e) ? e.status : e}`),
  );
}
if (assetId) {
  await client.admin.templates.deleteAsset(assetId).then(
    () => console.log(`  deleted asset ${assetId}`),
    (e: unknown) => console.log(`  asset ${assetId}: ${isMspApiError(e) ? `${e.status} still bound` : e}`),
  );
}

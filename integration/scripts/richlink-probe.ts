/**
 * Can a published `rich_link` template carry a per-send URL?
 *
 * The spec documents template variables for `app_clip_rich_link`'s url and says
 * nothing for `rich_link`. That matters: a Stripe Checkout URL is unique per
 * session, so without a variable the template is useless for checkout.
 * Creates drafts, attempts publication, deletes whatever it made.
 */
import { MspClient, isMspApiError } from '@1440io/msp-api';
import { readFileSync } from 'node:fs';
import { env, RUN_ID } from '../env.ts';

const IMAGE = process.env['RICHLINK_IMAGE']!;

const client = new MspClient({ apiKey: env.apiKey!, baseUrl: env.baseUrl });
const made: string[] = [];

// A rich link is rejected without an image asset, so upload one first.
const asset = await client.admin.templates.uploadAsset({
  channel: 'amb',
  usage: 'rich_image_200',
  displayName: `${RUN_ID}-link-image`,
  file: readFileSync(IMAGE),
  filename: 'link.png',
  contentType: 'image/png',
});
console.log(`  asset uploaded: ${asset.id}\n`);

async function attempt(label: string, url: string, vars: unknown[] = []) {
  const name = `${RUN_ID}-${label}`;
  try {
    const draft = await client.admin.templates.create({
      name,
      definition: {
        mode: 'native',
        channel: 'amb',
        content: { kind: 'rich_link', title: 'Complete your purchase', url, imageSlot: 'hero', videoUrl: null },
        variables: vars,
      } as never,
      slotBindings: [{ slotName: 'hero', assetId: asset.id }],
    });
    made.push(draft.id);
    console.log(`  ${label}: draft created (${draft.id})`);
    const published = await client.admin.templates.publish(draft.id);
    console.log(`  ${label}: PUBLISHED  status=${published.status}  ✅ variable accepted`);
  } catch (error) {
    if (!isMspApiError(error)) throw error;
    const body = error.body as { code?: string; error?: string; issues?: unknown[] } | undefined;
    console.log(`  ${label}: ${error.status} ${body?.code ?? ''} ${body?.error ?? ''}`);
    if (body?.issues) console.log(`     issues: ${JSON.stringify(body.issues).slice(0, 400)}`);
  }
}

console.log('\nProbing rich_link url variable support\n');
const urlVar = [{ name: 'checkoutUrl', type: 'url', required: true, itemSchema: null }];
const textVar = [{ name: 'sessionId', type: 'text', required: true, itemSchema: null }];
await attempt('var-whole-url', '{{checkoutUrl}}', urlVar);
await attempt('var-in-path', 'https://checkout.stripe.com/c/pay/{{sessionId}}', textVar);
await attempt('static-url', 'https://checkout.stripe.com/c/pay/cs_test_static', []);

console.log('\ncleaning up drafts…');
for (const id of made) {
  await client.admin.templates.delete(id).then(
    () => console.log(`  deleted ${id}`),
    (e: unknown) => console.log(`  could not delete ${id}: ${isMspApiError(e) ? e.status : e}`),
  );
}
await client.admin.templates
  .deleteAsset(asset.id)
  .then(() => console.log(`  deleted asset ${asset.id}`), () => console.log('  asset left behind'));
console.log();

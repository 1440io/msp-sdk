/**
 * Can 1440 deliver Triumph Arcade's App Clip links and deeplinks into AMB?
 *
 * Two routes, deliberately compared:
 *   amb.url_payload  — Apple builds the card. Only Maps / Music / App Clip URLs.
 *   amb.rich_link    — we build the card. Any HTTPS URL, but the image is required.
 */
import { readFileSync } from 'node:fs';
import { MspClient, isMspApiError, uuidv7 } from '@1440io/msp-api';
import { env } from '../env.ts';

const client = new MspClient({ apiKey: env.apiKey!, baseUrl: env.baseUrl });
const conversationId = env.conversationId!;
const png = readFileSync(process.env['CARD_PNG']!).toString('base64');
const SEND = process.argv.includes('--send');

const urlPayload = (url: string) => ({ kind: 'amb.url_payload', url }) as never;
const richLink = (title: string, url: string) =>
  ({ kind: 'amb.rich_link', richLinkData: { title, url, assets: { image: { data: png, mimeType: 'image/png' } } } }) as never;

const cases: { label: string; content: never; expect: string }[] = [
  { label: 'url_payload · App Clip cold entry', expect: 'card if Apple renders App Clips',
    content: urlPayload('https://www.triumphlabs.com/appclip/arcade') },
  { label: 'url_payload · App Clip join',       expect: 'card if Apple renders App Clips',
    content: urlPayload('https://www.triumphlabs.com/appclip/arcade/join/demo-match-1440') },
  { label: 'url_payload · App Clip referral',   expect: 'card if Apple renders App Clips',
    content: urlPayload('https://www.triumphlabs.com/appclip/arcade/ref/demo1440') },
  { label: 'url_payload · plain deeplink',      expect: '422 — not Maps/Music/App Clip',
    content: urlPayload('https://www.triumphlabs.com/arcade/join/demo-match-1440') },
  { label: 'rich_link · join deeplink',         expect: 'card — we supply the image',
    content: richLink('Join the match', 'https://www.triumphlabs.com/arcade/join/demo-match-1440') },
  { label: 'rich_link · replay deeplink',       expect: 'card — we supply the image',
    content: richLink('Watch the replay', 'https://www.triumphlabs.com/arcade/replay/demo-replay-1440') },
];

console.log(`\nTriumph Arcade link delivery — ${env.baseUrl}`);
console.log(`  conversation ${conversationId}`);
if (!SEND) { console.log('\n  dry run; pass --send to deliver.\n'); process.exit(0); }
console.log();

for (const c of cases) {
  try {
    const r = await client.messaging.sendRaw({ conversationId, requestMessageId: uuidv7(), content: c.content });
    console.log(`  ✓ ${c.label}\n      messageId ${r.messageId}  (expected: ${c.expect})`);
  } catch (e) {
    if (!isMspApiError(e)) throw e;
    const b = e.body as { code?: string; error?: string; issues?: unknown[] } | undefined;
    console.log(`  ✗ ${c.label}\n      ${e.status} ${b?.code ?? ''} ${b?.error ?? ''}  (expected: ${c.expect})`);
    if (b?.issues) console.log(`      issues ${JSON.stringify(b.issues).slice(0, 220)}`);
  }
  await new Promise((r) => setTimeout(r, 1200));
}
console.log();

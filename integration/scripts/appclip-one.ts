/** Send one App Clip URL via amb.url_payload and read back how it stored. */
import { MspClient, isMspApiError, uuidv7 } from '@1440io/msp-api';
import { env } from '../env.ts';

const url = process.argv[2]!;
const client = new MspClient({ apiKey: env.apiKey!, baseUrl: env.baseUrl });
const conversationId = env.conversationId!;

console.log(`\n  url: ${url}`);
let sent: string | undefined;
try {
  const r = await client.messaging.sendRaw({
    conversationId, requestMessageId: uuidv7(),
    content: { kind: 'amb.url_payload', url } as never,
  });
  sent = r.messageId;
  console.log(`  ✓ accepted — messageId ${r.messageId}  duplicate ${r.duplicate}`);
} catch (e) {
  if (!isMspApiError(e)) throw e;
  const b = e.body as { code?: string; error?: string; issues?: unknown[] } | undefined;
  console.log(`  ✗ ${e.status} ${b?.code ?? ''} ${b?.error ?? ''}`);
  if (b?.issues) console.log(`    issues ${JSON.stringify(b.issues).slice(0, 300)}`);
  process.exit(1);
}

await new Promise((r) => setTimeout(r, 3000));
const detail = await client.conversations.messages(conversationId, { limit: 5 }).items();
const row = ((detail ?? []) as unknown as Record<string, any>[]).find((m) => m['id'] === sent);
console.log('\n  stored as:');
console.log(`    ${JSON.stringify(row?.['content'] ?? null, null, 2).replace(/\n/g, '\n    ').slice(0, 900)}\n`);

/** Send amb.url_payload to /api/v0/messaging/send-raw, printing the exact request. */
import { MspClient, isMspApiError, uuidv7 } from '@1440io/msp-api';
import { env } from '../env.ts';

const url = process.argv[2]!;
const logging: typeof fetch = async (input, init) => {
  const target = typeof input === 'string' ? input : (input as Request).url ?? String(input);
  console.log(`\n  → ${init?.method ?? 'GET'} ${target}`);
  if (init?.body) {
    const b = JSON.parse(String(init.body));
    console.log(`    body: ${JSON.stringify(b, null, 2).replace(/\n/g, '\n    ')}`);
  }
  const res = await globalThis.fetch(input as never, init as never);
  console.log(`  ← ${res.status} ${res.statusText}`);
  return res;
};

const client = new MspClient({ apiKey: env.apiKey!, baseUrl: env.baseUrl, fetch: logging as never });
try {
  const r = await client.messaging.sendRaw({
    conversationId: env.conversationId!,
    requestMessageId: uuidv7(),
    content: { kind: 'amb.url_payload', url } as never,
  });
  console.log(`\n  ✓ messageId ${r.messageId}  duplicate ${r.duplicate}\n`);
} catch (e) {
  if (!isMspApiError(e)) throw e;
  const b = e.body as { code?: string; error?: string; issues?: unknown[] } | undefined;
  console.log(`\n  ✗ ${e.status} ${b?.code ?? ''} ${b?.error ?? ''}`);
  if (b?.issues) console.log(`    issues ${JSON.stringify(b.issues).slice(0, 300)}\n`);
}

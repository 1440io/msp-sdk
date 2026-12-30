/** One-off: dump raw amb.payment / amb.payment_response content for inspection. */
import { MspClient } from '@1440io/msp-api';
import { env } from '../env.ts';

const client = new MspClient({ apiKey: env.apiKey!, baseUrl: env.baseUrl });
const detail = await client.conversations.messages(env.conversationId!, { limit: 25 }).items();
const rows = (detail ?? []) as unknown as Record<string, any>[];
for (const m of rows) {
  const kind = m['content']?.['kind'];
  if (kind === 'amb.payment' || kind === 'amb.payment_response') {
    console.log(`\n--- ${kind}  id=${m['id']}  ${m['createdAt']}`);
    console.log(JSON.stringify(m['content'], null, 2).slice(0, 1600));
  }
}

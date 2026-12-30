/** How did the Triumph link sends actually store? Stored kind is the truth, not the 200. */
import { MspClient } from '@1440io/msp-api';
import { env } from '../env.ts';
const client = new MspClient({ apiKey: env.apiKey!, baseUrl: env.baseUrl });
const detail = await client.conversations.messages(env.conversationId!, { limit: 12 }).items();
const rows = (detail ?? []) as unknown as Record<string, any>[];
for (const m of rows) {
  const c = m['content'] ?? {};
  const ref = c['richLinkDataRef'] ?? c['data']?.['richLinkDataRef'];
  console.log(`${String(m['createdAt']).slice(11,19)}  ${String(c['kind']).padEnd(18)} ${m['id']}`);
  if (ref) console.log(`            ref: ${JSON.stringify(ref).slice(0,200)}`);
  else if (String(c['kind']).includes('link') || String(c['kind']).includes('url'))
    console.log(`            content: ${JSON.stringify(c).slice(0,220)}`);
}

import { MspClient } from '@1440io/msp-api';
import { env } from '../env.ts';
const client = new MspClient({ apiKey: env.apiKey!, baseUrl: env.baseUrl });
const d = await client.conversations.messages(env.conversationId!, { limit: 20 }).items();
const rows = (d ?? []) as unknown as Record<string, any>[];
const m = rows.find(r => (r['attachments']??[]).length && String(r['createdAt']) >= '2026-10-15T00:30');
if (!m) { console.log('not found'); process.exit(0); }
console.log(`\n  message ${m['id']}  ${m['createdAt']}`);
console.log(`  kind=${m['content']?.['kind']}  body=${JSON.stringify(m['content']?.['body'])}`);
for (const a of m['attachments'] as Record<string, any>[]) {
  console.log(`  attachment ${a['id']}`);
  console.log(`    status=${a['status']} mime=${a['mimeType']} size=${a['sizeBytes']} name=${a['originalFileName']}`);
}
console.log();

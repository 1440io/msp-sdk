/** Do inbound attachments arrive ready, with a usable access URL? */
import { MspClient } from '@1440io/msp-api';
import { env } from '../env.ts';
const client = new MspClient({ apiKey: env.apiKey!, baseUrl: env.baseUrl });
const convs = ['01a03afc-3fa5-7cbc-b148-d4cce3bda3f6','01a13b89-a61d-7c23-811b-eba4fc87afef','01a13b85-2434-7d0a-a702-c19519691bb6','01a13826-e38e-7b4a-bed0-98cd780983f7'];
let found = 0;
for (const id of convs) {
  const d = await client.conversations.messages(id, { limit: 40 }).items();
  const rows = (d ?? []) as unknown as Record<string, any>[];
  for (const m of rows) {
    const att = (m['attachments'] ?? []) as Record<string, any>[];
    if (!att.length) continue;
    found++;
    console.log(`\n  conv ${id.slice(0,8)}  msg ${m['id']}  ${m['createdAt']}  kind=${m['content']?.['kind'] ?? '(none)'}`);
    console.log(`    text: ${JSON.stringify(m['content']?.['body'] ?? null)}`);
    for (const a of att) {
      console.log(`    attachment ${a['id']}`);
      console.log(`      status=${a['status']}  mime=${a['mimeType']}  size=${a['sizeBytes']}  name=${a['originalFileName']}`);
      console.log(`      accessUrl=${a['accessUrl'] ? String(a['accessUrl']).slice(0,70)+'…' : 'null'}  expires=${a['accessUrlExpiresAt'] ?? 'null'}`);
    }
  }
}
if (!found) console.log('\n  no messages with attachments found in the last 40 of each conversation\n');

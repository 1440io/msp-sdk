/**
 * What does 1440 actually deliver when Apple sends an Inline Reply or a Tapback?
 *
 * Apple enabled these per Business ID. The published production spec does not
 * declare `replyTo`, `parts` or `kind: "reaction"` yet, so the only way to know
 * what a beta-enabled account really receives is to watch one and print the raw
 * JSON — undeclared fields survive JSON parsing even when no type describes them.
 *
 * This answers Apple's question directly: does the platform fail on these
 * payloads, and if not, what shape do they arrive in?
 *
 *   node --experimental-strip-types integration/scripts/amb-beta-probe.ts <conversationId>
 *
 * Env:
 *   BETA_PROBE_TIMEOUT_MS  how long to watch   (default 1800000, 30 min)
 *   BETA_PROBE_POLL_MS     poll interval       (default 3000)
 */
import { env } from '../env.ts';

const requested = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const TIMEOUT_MS = Number(process.env['BETA_PROBE_TIMEOUT_MS'] ?? 1_800_000);
const POLL_MS = Number(process.env['BETA_PROBE_POLL_MS'] ?? 3_000);

/**
 * Raw fetch rather than the SDK: the typed client is generated from the live
 * spec, and the whole question is whether production sends fields that spec
 * does not declare.
 */
async function raw(path: string): Promise<any> {
  const res = await fetch(`${env.baseUrl}${path}`, {
    headers: {
      authorization: `Bearer ${env.apiKey}`,
      'x-organization-id': env.organizationId!,
    },
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json();
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The three things Apple's December update introduces. */
function classify(m: any): string[] {
  const found: string[] = [];
  if (m?.content?.kind === 'reaction') found.push('TAPBACK (kind: reaction)');
  if (m?.content?.replyTo) found.push('INLINE REPLY (content.replyTo)');
  if (Array.isArray(m?.parts)) found.push(`parts[${m.parts.length}]`);
  return found;
}

async function main(): Promise<void> {
  // No ids given: watch every conversation in the organization, since which
  // one the handset maps to is not known ahead of time.
  let ids = requested;
  if (ids.length === 0) {
    const page = await raw('/api/v0/conversations?limit=50');
    ids = (page.items ?? []).map((c: any) => c.id);
  }
  console.log(`\nWatching ${ids.length} conversation(s) for ${TIMEOUT_MS / 60000} min.\n`);

  const seen = new Set<string>();
  for (const id of ids) {
    const conv = await raw(`/api/v0/conversations/${id}`);
    const caps: string[] = conv.capabilityList ?? [];
    const beta = caps.filter((c) => c === 'REPLY' || c === 'TAPBACK');
    console.log(`  ${id}  ${conv.status}  caps=${caps.join(',') || '(none)'}${beta.length ? `  <<< ${beta.join('+')}` : ''}`);
    const first = await raw(`/api/v0/conversations/${id}/messages?limit=50`);
    for (const m of first.items ?? []) seen.add(m.id);
  }
  console.log(`\nKnown messages: ${seen.size}`);
  console.log('\n\u25b6 From the iPhone: send a plain text, then an inline reply to it, then a Tapback on it.');
  console.log('  Every new message is printed raw, with the new fields flagged.\n');

  const hits: Record<string, number> = {};
  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(POLL_MS);
    // Re-list every cycle: tapping an AMB link can open a conversation that
    // did not exist when the probe started, and that is exactly the one the
    // test is about.
    if (requested.length === 0) {
      try {
        const live = await raw('/api/v0/conversations?limit=50');
        for (const c of live.items ?? []) {
          if (!ids.includes(c.id)) {
            ids.push(c.id);
            console.log(`\n\u2726 new conversation appeared: ${c.id}  caps=${(c.capabilityList ?? []).join(',') || '(none)'}`);
            const seed = await raw(`/api/v0/conversations/${c.id}/messages?limit=50`);
            // Do not mark these as seen: a brand-new conversation's messages
            // are the point, so let them print.
            void seed;
          }
        }
      } catch { /* transient: next cycle retries */ }
    }
    for (const id of ids) {
      let page: any;
      try {
        page = await raw(`/api/v0/conversations/${id}/messages?limit=25`);
      } catch (e) {
        console.warn(`  ! poll failed on ${id}: ${String(e)}`);
        continue;
      }
      const fresh = (page.items ?? []).filter((m: any) => !seen.has(m.id)).reverse();
      for (const m of fresh) {
        seen.add(m.id);
        const marks = classify(m);
        for (const mark of marks) {
          const key = mark.split(' ')[0]!;
          hits[key] = (hits[key] ?? 0) + 1;
        }
        const conv = await raw(`/api/v0/conversations/${id}`);
        console.log('\u2500'.repeat(72));
        console.log(`${m.createdAt}  ${m.direction}  kind=${m.content?.kind ?? '(redacted)'}` +
          (marks.length ? `  \u27f5 ${marks.join(' + ')}` : ''));
        console.log(`conversation ${id}  caps=${(conv.capabilityList ?? []).join(',') || '(none)'}`);
        console.log(JSON.stringify(m, null, 2));
      }
    }
  }

  console.log('\n' + '\u2550'.repeat(72));
  console.log('What production delivered:');
  for (const k of ['TAPBACK', 'INLINE', 'parts']) console.log(`  ${k.padEnd(8)} ${hits[k] ?? 0}`);
}

await main();

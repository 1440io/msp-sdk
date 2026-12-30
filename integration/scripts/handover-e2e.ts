/**
 * End-to-end handover test: drive a live AMB conversation through
 * `bot → agent_requested → agent → bot` and, at each stop, watch what the bot
 * integration actually does when a real customer message arrives.
 *
 * The state machine is already proven by the unit and sandbox tests. The only
 * thing this harness is for is the part those cannot reach: 1440 delivers an
 * inbound message while the conversation sits at `agent_requested`, and the
 * published integration has to stay quiet on its own. A silent `agent` phase
 * proves much less — 1440 stops delivering there, so silence is the platform's
 * doing, not the integration's.
 *
 * Operator-driven on purpose: a human sends each message from the test iPhone,
 * because an inbound message is the one thing no API call can fake.
 *
 *   node --experimental-strip-types integration/scripts/handover-e2e.ts [conversationId]
 *
 * Env:
 *   HANDOVER_INBOUND_TIMEOUT_MS  how long to wait for you to text   (default 240000)
 *   HANDOVER_REPLY_WINDOW_MS     how long a reply has to show up    (default  60000)
 *   HANDOVER_PHASES              comma list to run a subset         (default all four)
 */
import { MspClient } from '@1440io/msp-api';
import { env } from '../env.ts';

const client = new MspClient({
  apiKey: env.apiKey!,
  organizationId: env.organizationId!,
  baseUrl: env.baseUrl,
});

const INBOUND_TIMEOUT_MS = Number(process.env['HANDOVER_INBOUND_TIMEOUT_MS'] ?? 240_000);
const REPLY_WINDOW_MS = Number(process.env['HANDOVER_REPLY_WINDOW_MS'] ?? 60_000);
const POLL_MS = 3_000;

type Status = 'bot' | 'agent_requested' | 'agent' | 'closed';

interface Msg {
  id: string;
  createdAt: string;
  direction: 'inbound' | 'outbound';
  actor?: { type?: string; id?: string };
  content?: Record<string, unknown>;
  attachments?: unknown[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function text(m: Msg): string {
  const c = (m.content ?? {}) as Record<string, any>;
  const body = c['body'] ?? c['data']?.['text'] ?? '';
  return typeof body === 'string' ? body.replace(/\s+/g, ' ').slice(0, 72) : '';
}

function describe(m: Msg): string {
  const kind = String((m.content as any)?.['kind'] ?? '-');
  const who =
    m.actor?.type === 'integration'
      ? `integration ${String(m.actor.id ?? '').slice(0, 8)}`
      : (m.actor?.type ?? '?');
  const att = (m.attachments ?? []).length;
  return `${m.createdAt.slice(11, 19)} ${m.direction.padEnd(8)} ${who.padEnd(22)} ${kind.padEnd(22)} att:${att} ${JSON.stringify(text(m))}`;
}

/**
 * The conversation's status and its recent messages.
 *
 * Two requests now: history left the conversation record in this API revision.
 * The messages route answers newest-first, so they are re-sorted into
 * transcript order for the running log this harness prints.
 */
async function fetchMessages(conversationId: string): Promise<{ status: Status; messages: Msg[] }> {
  const [conversation, page] = await Promise.all([
    client.conversations.get(conversationId),
    client.conversations.messages(conversationId, { limit: 50 }).items(),
  ]);
  const messages = (page as unknown as Msg[])
    .slice()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { status: conversation.status as Status, messages };
}

async function statusOf(conversationId: string): Promise<Status> {
  return (await client.conversations.get(conversationId)).status as Status;
}

/** Wait for a conversation to pick up a new message, whoever sent it. */
async function waitForNew(
  conversationId: string,
  seen: Set<string>,
  predicate: (m: Msg) => boolean,
  timeoutMs: number,
): Promise<Msg[]> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(POLL_MS);
    const { messages } = await fetchMessages(conversationId);
    const fresh = messages.filter((m) => !seen.has(m.id));
    for (const m of fresh) seen.add(m.id);
    for (const m of fresh) console.log(`      · ${describe(m)}`);
    const hits = fresh.filter(predicate);
    if (hits.length > 0) return hits;
  }
  return [];
}

/** Find the conversation that a phone is actually texting, by watching for movement. */
async function discover(): Promise<string> {
  console.log('\nNo conversation given. Watching every conversation for movement.');
  console.log('Send a message from the test iPhone now…\n');
  const baseline = new Map<string, string>();
  for (const c of (await client.conversations.list({ limit: 25 })).items ?? []) {
    baseline.set((c as any).id, String((c as any).lastMessageAt ?? ''));
  }
  const deadline = Date.now() + INBOUND_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(POLL_MS);
    for (const c of (await client.conversations.list({ limit: 25 })).items ?? []) {
      const id = (c as any).id as string;
      const last = String((c as any).lastMessageAt ?? '');
      if (!baseline.has(id) || baseline.get(id) !== last) {
        console.log(`  moved: ${id}  (lastMessageAt ${last})\n`);
        return id;
      }
    }
  }
  throw new Error('No conversation moved within the timeout.');
}

interface PhaseSpec {
  key: string;
  status: Status;
  /** What the published integration is supposed to do with an inbound message. */
  expectReply: boolean;
  /** Whether silence here actually proves anything about the integration. */
  conclusive: boolean;
  note: string;
}

const PHASES: PhaseSpec[] = [
  {
    key: 'baseline',
    status: 'bot',
    expectReply: true,
    conclusive: true,
    note: 'Baseline — the bot should answer, or the later silences prove nothing.',
  },
  {
    key: 'requested',
    status: 'agent_requested',
    expectReply: false,
    conclusive: true,
    note: 'THE REAL TEST — 1440 still delivers here. Silence has to be the integration’s own gate.',
  },
  {
    key: 'agent',
    status: 'agent',
    expectReply: false,
    conclusive: false,
    note: '1440 stops delivering at `agent`, so silence here is expected either way.',
  },
  {
    key: 'restored',
    status: 'bot',
    expectReply: true,
    conclusive: true,
    note: 'Release — automation has to come back, or handover is a one-way trap.',
  },
];

async function setStatus(conversationId: string, target: Status): Promise<void> {
  const current = await statusOf(conversationId);
  if (current === target) {
    console.log(`  status already ${target}`);
    return;
  }
  if (target === 'agent_requested') {
    await client.conversations.requestAgent(conversationId);
  } else {
    await client.conversations.update(conversationId, { status: target } as any);
  }
  const now = await statusOf(conversationId);
  console.log(`  status ${current} → ${now}${now === target ? '' : `  ✗ wanted ${target}`}`);
  if (now !== target) throw new Error(`Could not reach ${target}; sitting at ${now}.`);
}

async function main(): Promise<void> {
  const conversationId = process.argv[2] ?? (await discover());
  const only = (process.env['HANDOVER_PHASES'] ?? '').split(',').filter(Boolean);
  const phases = only.length > 0 ? PHASES.filter((p) => only.includes(p.key)) : PHASES;

  const { status: startStatus, messages } = await fetchMessages(conversationId);
  const seen = new Set(messages.map((m) => m.id));
  console.log(`\nConversation ${conversationId}`);
  console.log(`Starting status: ${startStatus}`);
  console.log(`Known messages: ${seen.size}${messages.length ? `, last at ${messages.at(-1)!.createdAt}` : ''}`);
  console.log(`Inbound wait ${INBOUND_TIMEOUT_MS / 1000}s · reply window ${REPLY_WINDOW_MS / 1000}s\n`);

  const results: { phase: PhaseSpec; verdict: 'PASS' | 'FAIL' | 'INCONCLUSIVE'; detail: string }[] = [];

  for (const phase of phases) {
    console.log(`\n── ${phase.key} (${phase.status}) ─────────────────────────────`);
    console.log(`  ${phase.note}`);
    await setStatus(conversationId, phase.status);

    console.log(`\n  ▶ Send a message from the test iPhone now. Waiting…`);
    const inbound = await waitForNew(conversationId, seen, (m) => m.direction === 'inbound', INBOUND_TIMEOUT_MS);
    if (inbound.length === 0) {
      const detail =
        phase.status === 'agent'
          ? 'No inbound arrived. At `agent` that may be 1440 withholding delivery, which is itself the expected behaviour.'
          : 'No inbound message arrived within the timeout.';
      console.log(`  ✗ ${detail}`);
      results.push({ phase, verdict: 'INCONCLUSIVE', detail });
      continue;
    }
    console.log(`  ✓ inbound seen: ${JSON.stringify(text(inbound[0]!))}`);

    console.log(`  … watching ${REPLY_WINDOW_MS / 1000}s for an outbound reply`);
    const replies = await waitForNew(
      conversationId,
      seen,
      (m) => m.direction === 'outbound' && m.actor?.type === 'integration',
      REPLY_WINDOW_MS,
    );

    const replied = replies.length > 0;
    let verdict: 'PASS' | 'FAIL' | 'INCONCLUSIVE';
    let detail: string;
    if (replied === phase.expectReply) {
      verdict = phase.conclusive ? 'PASS' : 'INCONCLUSIVE';
      detail = replied
        ? `replied ${replies.length}× — first: ${JSON.stringify(text(replies[0]!))}`
        : 'stayed silent';
      if (!phase.conclusive) detail += ' (1440 may simply not have delivered)';
    } else {
      verdict = 'FAIL';
      detail = replied
        ? `REPLIED while ${phase.status}: ${JSON.stringify(text(replies[0]!))}`
        : 'stayed silent when it should have answered';
    }
    console.log(`  ${verdict === 'FAIL' ? '✗' : '✓'} ${verdict}: ${detail}`);
    results.push({ phase, verdict, detail });
  }

  const finalStatus = await statusOf(conversationId);
  if (finalStatus !== 'bot') {
    console.log(`\nRestoring ${finalStatus} → bot`);
    await client.conversations.update(conversationId, { status: 'bot' } as any);
  }

  console.log('\n\n══ RESULT ═══════════════════════════════════════════════');
  for (const r of results) {
    console.log(`  ${r.verdict.padEnd(13)} ${r.phase.key.padEnd(10)} ${r.phase.status.padEnd(16)} ${r.detail}`);
  }
  const failed = results.filter((r) => r.verdict === 'FAIL');
  console.log(
    failed.length === 0
      ? '\n  No phase contradicted the spec.'
      : `\n  ${failed.length} phase(s) failed.`,
  );
  console.log(`  Conversation left at: ${await statusOf(conversationId)}\n`);
  process.exit(failed.length === 0 ? 0 : 1);
}

await main();

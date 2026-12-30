import { expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { describeApi } from '../gates.ts';
import { env } from '../env.ts';
import { testClient } from '../client.ts';
import { assertMatchesSchema } from '../schema.ts';

/**
 * Apple's December 2026 beta: Inline Reply and Tapback.
 *
 * These assert the shapes a consumer must handle, against real history on a
 * beta-enabled conversation. The customer half of AMB cannot be automated —
 * it needs a person on a real handset — so anything that depends on a device
 * having acted skips with a note rather than failing, and the invariants are
 * checked against whatever the device has already produced.
 */

type Msg = {
  id: string;
  externalId: string;
  direction: 'inbound' | 'outbound';
  createdAt: string;
  attachments: unknown[];
  parts?: Array<{ partIndex?: number; location?: number; length?: number; pluginBubble?: boolean }>;
  content: Record<string, any> | null;
};

/** Every message across every conversation, newest first per conversation. */
async function allMessages(): Promise<Array<{ conversationId: string; capabilities: string[]; messages: Msg[] }>> {
  const client = testClient();
  const page = await client.conversations.list({ limit: 50 });
  const out = [];
  for (const c of page.items) {
    const msgs = await client.conversations.messages(c.id, { limit: 100 }).items();
    out.push({
      conversationId: c.id,
      capabilities: (c as { capabilityList?: string[] }).capabilityList ?? [],
      messages: msgs as unknown as Msg[],
    });
  }
  return out;
}

describeApi('AMB beta: capability reporting', () => {
  it('reports REPLY and TAPBACK on a beta-enabled conversation', async () => {
    const convs = await allMessages();
    const beta = convs.filter((c) => c.capabilities.includes('REPLY') || c.capabilities.includes('TAPBACK'));

    if (beta.length === 0) {
      console.log('   no conversation advertises REPLY/TAPBACK — the handset has not reported since enablement');
      return;
    }
    for (const c of beta) {
      // Apple ships the pair together; one without the other would be a surprise.
      expect(c.capabilities).toContain('REPLY');
      expect(c.capabilities).toContain('TAPBACK');
    }
    console.log(`   ${beta.length} beta-enabled conversation(s)`);
  });

  it('keeps the configured test conversation on a beta-enabled handset', async () => {
    if (!env.conversationId) return;
    const conv = await testClient().conversations.get(env.conversationId);
    const caps = (conv as { capabilityList?: string[] }).capabilityList ?? [];
    // Guards against the suite silently drifting back onto a handset that
    // cannot produce replies or reactions at all.
    expect(caps, `MSP_TEST_CONVERSATION_ID reports ${caps.join(',') || '(none)'}`).toContain('TAPBACK');
  });
});

describeApi('AMB beta: parts', () => {
  it('publishes parts with coordinates measured in UTF-16 code units', async () => {
    const convs = await allMessages();
    let checked = 0;
    for (const { messages } of convs) {
      for (const m of messages) {
        const part = m.parts?.[0];
        // Only a single whole-body text part with no attachments is safely
        // comparable: attachment markers occupy offsets that are absent from
        // the displayed text, which is exactly the trap the spec warns about.
        if (!part || part.pluginBubble || m.parts!.length !== 1) continue;
        if (m.content?.kind !== 'text' || typeof m.content.body !== 'string') continue;
        if (m.attachments.length > 0) continue;

        const body: string = m.content.body;
        expect(part.partIndex).toBe(0);
        expect(part.location).toBe(0);
        // `body.length` in JS *is* UTF-16 code units. A spec measuring code
        // points would disagree on any message containing an emoji.
        expect(part.length, `length for ${JSON.stringify(body.slice(0, 40))}`).toBe(body.length);
        checked += 1;
      }
    }
    if (checked === 0) console.log('   no comparable single-part text message found');
    else console.log(`   ${checked} message(s) with exact UTF-16 offsets`);
  });

  it('uses the pluginBubble part shape for interactive bubbles', async () => {
    const convs = await allMessages();
    const interactive = convs
      .flatMap((c) => c.messages)
      .filter((m) => typeof m.content?.kind === 'string' && m.content.kind.startsWith('amb.') && m.parts?.length);

    if (interactive.length === 0) {
      console.log('   no interactive message with parts in history');
      return;
    }
    for (const m of interactive) {
      expect(m.parts![0]!.pluginBubble, `${m.content!.kind} should use pluginBubble`).toBe(true);
      expect(m.parts![0]!.partIndex).toBeUndefined();
    }
    console.log(`   ${interactive.length} interactive bubble(s) using pluginBubble`);
  });
});

describeApi('AMB beta: inbound reactions and inline replies', () => {
  it('delivers a Tapback as kind "reaction" matching the schema', async () => {
    const convs = await allMessages();
    const reactions = convs.flatMap((c) => c.messages).filter((m) => m.content?.kind === 'reaction');

    if (reactions.length === 0) {
      console.log('   no Tapback in history — send one from the test handset');
      return;
    }
    for (const r of reactions) {
      assertMatchesSchema('InboundMessageContentReaction', r.content, `reaction ${r.id}`);
      expect(['add', 'remove']).toContain(r.content!.action);
      expect(r.content!.target).toBeTruthy();
      // A reaction points at something; it is not itself targetable.
      expect(r.parts).toBeUndefined();
      if (r.content!.action === 'add') expect(r.content!.reaction).toBeTruthy();
    }
    console.log(`   ${reactions.length} reaction(s): ${reactions.map((r) => r.content!.reaction).join(', ')}`);
  });

  it('delivers an inline reply as kind "text" carrying replyTo', async () => {
    const convs = await allMessages();
    const replies = convs.flatMap((c) => c.messages).filter((m) => m.content?.replyTo);

    if (replies.length === 0) {
      console.log('   no inline reply in history — send one from the test handset');
      return;
    }
    for (const r of replies) {
      // The whole point of the design: existing text handling keeps working.
      expect(r.content!.kind).toBe('text');
      expect(typeof r.content!.body).toBe('string');
      expect(r.content!.replyTo.externalId).toBeTruthy();
    }
    console.log(`   ${replies.length} inline reply/replies`);
  });

  it('matches every target back to the parts its referenced message published', async () => {
    const convs = await allMessages();
    const all = convs.flatMap((c) => c.messages);
    const byExternalId = new Map(all.map((m) => [m.externalId, m]));

    const targets = all.flatMap((m) => {
      const t = m.content?.kind === 'reaction' ? m.content.target : m.content?.replyTo;
      return t ? [{ from: m, target: t }] : [];
    });
    if (targets.length === 0) {
      console.log('   nothing targeted anything yet');
      return;
    }

    let resolved = 0;
    for (const { from, target } of targets) {
      const referenced = byExternalId.get(target.externalId);
      if (!referenced) continue; // older than our window; not a failure
      resolved += 1;
      if (target.pluginBubble) {
        expect(referenced.parts?.[0]?.pluginBubble).toBe(true);
        continue;
      }
      // The coordinates must be copied verbatim from the published part —
      // this is the join that makes threading work at all.
      const part = referenced.parts?.find((p) => p.partIndex === target.partIndex);
      expect(part, `message ${referenced.externalId} published no part ${target.partIndex}`).toBeTruthy();
      expect(part!.location).toBe(target.location);
      expect(part!.length).toBe(target.length);
      console.log(`   ${from.content!.kind} → ${referenced.externalId} part ${target.partIndex} (${target.length} units) ✓`);
    }
    if (resolved === 0) console.log('   referenced messages fall outside the fetched window');
  });
});

describeApi('AMB beta: outbound reaction validation', () => {
  // Deliberately malformed: each is rejected by validation, so nothing is
  // ever delivered. These pin the documented constraints as a regression test.
  const target = { externalId: randomUUID(), partIndex: 0, location: 0, length: 5 };

  async function send(extra: Record<string, unknown>) {
    const res = await fetch(`${env.baseUrl}/api/v0/messaging/send`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.apiKey}`,
        'x-organization-id': env.organizationId!,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        type: 'reaction',
        conversationId: env.conversationId,
        requestMessageId: randomUUID(),
        action: 'add',
        target,
        ...extra,
      }),
    });
    return { status: res.status, body: (await res.json()) as { code?: string; issues?: Array<{ path?: string }> } };
  }

  it('requires a non-empty body on an outbound reaction', async () => {
    const missing = await send({ reaction: 'love' });
    expect(missing.status).toBe(400);
    expect(missing.body.code).toBe('validation_failed');
    expect(missing.body.issues?.some((i) => i.path === 'body')).toBe(true);

    const empty = await send({ reaction: 'love', body: '' });
    expect(empty.status).toBe(400);
    expect(empty.body.issues?.some((i) => i.path === 'body')).toBe(true);
  });

  it('pairs the emoji field with emoji reactions only', async () => {
    const without = await send({ reaction: 'emoji', body: 'Reacted' });
    expect(without.status).toBe(400);
    expect(without.body.issues?.some((i) => i.path === 'emoji')).toBe(true);

    const spurious = await send({ reaction: 'love', emoji: '🎶', body: 'Loved a message' });
    expect(spurious.status).toBe(400);
    expect(spurious.body.issues?.some((i) => i.path === 'emoji')).toBe(true);
  });

  it('accepts only the documented reaction names', async () => {
    const unknown = await send({ reaction: 'applause', body: 'Reacted' });
    expect(unknown.status).toBe(400);
    expect(unknown.body.issues?.some((i) => i.path === 'reaction')).toBe(true);
  });
});

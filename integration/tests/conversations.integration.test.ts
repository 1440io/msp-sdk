import { expect, it } from 'vitest';
import { MspNotFoundError, isMspApiError } from '@1440io/msp-api';
import { CONVERSATION_STATUSES, isBotHandled } from '@1440io/msp-types';
import { describeApi, describeWrites } from '../gates.ts';
import { env } from '../env.ts';
import { testClient } from '../client.ts';
import { assertEachMatchesSchema, assertMatchesSchema } from '../schema.ts';

describeApi('conversations: reading', () => {
  it('returns a page in the documented envelope', async () => {
    const page = await testClient().conversations.list({ limit: 5 });

    assertMatchesSchema('ConversationList', page, 'GET /api/v0/conversations');
    expect(Array.isArray(page.items)).toBe(true);
    expect(page.items.length).toBeLessThanOrEqual(5);
    console.log(`   ${page.items.length} conversation(s), nextCursor=${page.nextCursor}`);
  });

  it('honours the count parameter', async () => {
    const page = await testClient().conversations.list({ limit: 2 });

    expect(page.items.length).toBeLessThanOrEqual(2);
  });

  it('follows cursors to a genuinely different second page', async () => {
    const client = testClient();
    const first = await client.conversations.list({ limit: 1 });

    if (!first.nextCursor) {
      console.log('   only one page of conversations — cursor test skipped');
      return;
    }

    const second = await client.conversations.list({ limit: 1, cursor: first.nextCursor });

    assertMatchesSchema('ConversationList', second, 'page 2');
    const firstId = first.items[0]?.id;
    const secondId = second.items[0]?.id;
    if (firstId && secondId) expect(secondId).not.toBe(firstId);
  });

  it('walks several pages through the paginator without repeating an id', async () => {
    const seen = new Set<string>();
    let count = 0;

    for await (const conversation of testClient().conversations.list({ limit: 2 })) {
      expect(seen.has(conversation.id)).toBe(false); // a cursor bug would repeat here
      seen.add(conversation.id);
      count += 1;
      if (count >= 6) break; // three pages is enough to prove the cursor walks
    }

    console.log(`   walked ${count} conversation(s) across pages`);
  });

  it('only reports statuses the spec declares', async () => {
    const page = await testClient().conversations.list({ limit: 25 });

    for (const conversation of page.items) {
      expect(CONVERSATION_STATUSES as readonly string[]).toContain(conversation.status);
      // The old separate agentStatus field was folded into status; assert it is gone
      // so a server that starts sending it again is noticed rather than ignored.
      expect(conversation).not.toHaveProperty('agentStatus');
      expect(typeof isBotHandled(conversation.status)).toBe('boolean');
    }
  });

  it('filters by status', async () => {
    const page = await testClient().conversations.list({ limit: 10, status: 'bot' });

    for (const conversation of page.items) {
      expect(conversation.status).toBe('bot');
    }
  });

  it('reports every conversation on a documented platform', async () => {
    const page = await testClient().conversations.list({ limit: 25 });

    for (const conversation of page.items) {
      // Conversations are AMB-only in this spec revision.
      expect(conversation.channel).toBe('amb');
    }
  });

  it('returns a conversation with its message window', async () => {
    const client = testClient();
    const page = await client.conversations.list({ limit: 1 });
    const summary = page.items[0];

    if (!summary) {
      console.log('   no conversations in this org — detail test skipped');
      return;
    }

    const [conversation, messages] = await Promise.all([
      client.conversations.get(summary.id),
      client.conversations.messages(summary.id, { limit: 10 }).items(),
    ]);

    assertMatchesSchema('Conversation', conversation, `GET /conversations/${summary.id}`);
    expect(conversation.id).toBe(summary.id);
    expect(Array.isArray(messages)).toBe(true);
    assertEachMatchesSchema('ConversationMessage', messages, 'messages');
    console.log(`   ${messages.length} message(s) on ${summary.id}`);
  });

  it('keeps history off the conversation record', async () => {
    const client = testClient();
    const page = await client.conversations.list({ limit: 1 });
    const summary = page.items[0];
    if (!summary) return;

    const conversation = (await client.conversations.get(summary.id)) as Record<string, unknown>;

    // History moved to its own route in this revision. A `messages` field here
    // would mean the server kept a shape the spec no longer describes.
    expect('messages' in conversation).toBe(false);
  });

  it('pages back through history with the cursor', async () => {
    const client = testClient();
    const page = await client.conversations.list({ limit: 1 });
    const summary = page.items[0];
    if (!summary) return;

    const first = await client.conversations.messages(summary.id, { limit: 2 }).page();
    if (!first.nextCursor || first.items.length < 2) {
      console.log('   too few messages to page — cursor test skipped');
      return;
    }

    const older = await client.conversations
      .messages(summary.id, { limit: 2, cursor: first.nextCursor })
      .page();

    const firstIds = new Set(first.items.map((m) => m.id));
    for (const message of older.items) {
      expect(firstIds.has(message.id)).toBe(false);
    }
  });

  it('returns history newest first', async () => {
    const client = testClient();
    const page = await client.conversations.list({ limit: 1 });
    const summary = page.items[0];
    if (!summary) return;

    const messages = await client.conversations.messages(summary.id, { limit: 10 }).items();
    if (messages.length < 2) return;

    // The route documents newest-first. Callers rendering a transcript have to
    // reverse it, so the order is worth pinning down rather than assuming.
    const times = messages.map((m) => Date.parse(m.createdAt));
    const sortedDescending = [...times].sort((a, b) => b - a);
    expect(times).toEqual(sortedDescending);
  });

  it('404s on a conversation id that does not exist', async () => {
    // A well-formed UUIDv7 that will not belong to this business.
    await expect(
      testClient().conversations.get('01890000-0000-7000-8000-00000000dead'),
    ).rejects.toBeInstanceOf(MspNotFoundError);
  });

  it('404s on a conversation belonging to another business', async () => {
    const error = await testClient()
      .conversations.get('01890000-0000-7000-8000-0000000000ff')
      .catch((e: unknown) => e);

    // Cross-tenant reads must be indistinguishable from "does not exist".
    expect(error).toBeInstanceOf(MspNotFoundError);
  });
});

describeWrites('conversations: renaming', () => {
  it('round-trips a customer name and restores the original', async () => {
    const client = testClient();
    const target = env.conversationId
      ? await client.conversations.get(env.conversationId)
      : (await client.conversations.list({ limit: 1 })).items[0];

    if (!target) {
      console.log('   no conversation available — rename test skipped');
      return;
    }

    const original = { firstName: target.firstName, lastName: target.lastName };
    try {
      // PATCH answers 204 with no body, so there is nothing to assert on the
      // result — read the conversation back instead.
      const renamed = await client.conversations.update(target.id, {
        firstName: 'Integration',
        lastName: 'Test',
      });
      expect(renamed).toBeUndefined();

      const reread = await client.conversations.get(target.id);
      assertMatchesSchema('Conversation', reread, 'GET after PATCH');
      expect(reread.firstName).toBe('Integration');
      expect(reread.lastName).toBe('Test');
    } finally {
      // Put the customer's real name back, whatever happened above.
      await client.conversations.update(target.id, original);
    }
  });
});

describeWrites('conversations: agent handover', () => {
  it('moves bot → agent_requested → agent and back', async () => {
    const client = testClient();
    const id = env.conversationId;
    if (!id) {
      console.log('   no MSP_TEST_CONVERSATION_ID — handover test skipped');
      return;
    }

    const before = await client.conversations.get(id);
    try {
      // requestAgent records the ask. It does NOT hand the conversation over:
      // agent_requested still routes to bot integrations.
      await client.conversations.requestAgent(id);
      const requested = await client.conversations.get(id);
      expect(requested.status).toBe('agent_requested');
      expect(isBotHandled(requested.status)).toBe(true);

      await client.conversations.update(id, { status: 'agent' });
      const taken = await client.conversations.get(id);
      expect(taken.status).toBe('agent');
      expect(isBotHandled(taken.status)).toBe(false);
    } finally {
      await client.conversations.update(id, { status: before.status === 'agent_requested' ? 'bot' : before.status });
    }
  }, 60_000);

  it('refuses agent_requested as a directly settable status', async () => {
    const id = env.conversationId;
    if (!id) return;
    // Only requestAgent may produce this state — assignment is rejected, which
    // is what stops a caller faking a handover request.
    const error = await testClient()
      .conversations.update(id, { status: 'agent_requested' } as never)
      .catch((e: unknown) => e);

    expect(isMspApiError(error)).toBe(true);
    expect(isMspApiError(error) && error.status).toBe(400);
  });

  it('404s when requesting an agent on a conversation that does not exist', async () => {
    const error = await testClient()
      .conversations.requestAgent('01890000-0000-7000-8000-00000000f00d')
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(MspNotFoundError);
  });
});

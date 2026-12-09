import { describe, expect, it } from 'vitest';
import { MAX_UPLOAD_BYTES, MspClient, MspConfigError, uuidv7 } from '../src/index.js';
import { stubFetch } from './helpers.js';

function client(responses: Parameters<typeof stubFetch>[0]) {
  const stub = stubFetch(responses);
  return {
    ...stub,
    client: new MspClient({ token: 'jwt', organizationId: 'org-1', fetch: stub.fetch }),
  };
}

const conversation = (id: string) => ({
  id,
  organizationId: 'b1',
  firstName: null,
  lastName: null,
  email: null,
  optedOut: false,
  channel: 'amb',
  channelAddress: 'urn:mbid:x',
  status: 'bot',
  intentId: null,
  groupId: null,
  locale: null,
});

describe('pagination', () => {
  it('follows nextCursor across pages when iterated', async () => {
    const { client: c, requests } = client([
      { body: { items: [conversation('a'), conversation('b')], nextCursor: 'cur-2' } },
      { body: { items: [conversation('c')], nextCursor: null } },
    ]);

    const ids: string[] = [];
    for await (const item of c.conversations.list({ limit: 2 })) ids.push(item.id);

    expect(ids).toEqual(['a', 'b', 'c']);
    expect(new URL(requests[1]!.url).searchParams.get('cursor')).toBe('cur-2');
  });

  it('fetches only the first page when awaited', async () => {
    const { client: c, requests } = client([
      { body: { items: [conversation('a')], nextCursor: 'cur-2' } },
    ]);

    const page = await c.conversations.list();

    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBe('cur-2');
    expect(requests).toHaveLength(1);
  });

  it('stops early when toArray is given a limit', async () => {
    const { client: c, requests } = client([
      { body: { items: [conversation('a'), conversation('b')], nextCursor: 'cur-2' } },
    ]);

    const items = await c.conversations.list().toArray(2);

    expect(items).toHaveLength(2);
    expect(requests).toHaveLength(1);
  });

  it('stops when nextCursor is null', async () => {
    const { client: c, requests } = client([
      { body: { items: [{ id: 't1' }], nextCursor: null } },
    ]);

    const all = await c.templates.list().toArray();

    expect(all).toHaveLength(1);
    expect(requests).toHaveLength(1);
  });

  it('follows the cursor on every list, templates included', async () => {
    const { client: c, requests } = client([
      { body: { items: [{ id: 't1' }], nextCursor: 't1' } },
      { body: { items: [{ id: 't2' }], nextCursor: null } },
    ]);

    const all = await c.templates.list().toArray();

    expect(all.map((t) => t.id)).toEqual(['t1', 't2']);
    expect(new URL(requests[1]!.url).searchParams.get('cursor')).toBe('t1');
  });
});

describe('messaging', () => {
  it('builds a text send and mints a UUIDv7 idempotency key', async () => {
    const { client: c, requests } = client([
      { body: { messageId: 'm1', channelMessageId: '123', duplicate: false } },
    ]);

    await c.messaging.sendText({
      conversationId: 'conv-1',
      body: 'Hello',
      subject: 'Order 12',
      mediaAssetIds: ['att-1'],
    });

    const body = JSON.parse(requests[0]!.body!) as Record<string, any>;
    expect(body.type).toBe('text');
    expect(body.conversationId).toBe('conv-1');
    // Flat in this spec revision — previously nested under `message`.
    expect(body.body).toBe('Hello');
    expect(body.subject).toBe('Order 12');
    expect(body.mediaAssetIds).toEqual(['att-1']);
    expect(body.requestMessageId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it('sends attachments with no text at all', async () => {
    const { client: c, requests } = client([{ body: { messageId: 'm-2' } }]);

    await c.messaging.sendText({
      conversationId: 'conv-1',
      mediaAssetIds: ['asset-1'],
    });

    const body = JSON.parse(requests[0]!.body as string) as Record<string, unknown>;
    expect(body['body']).toBeUndefined();
    expect(body['mediaAssetIds']).toEqual(['asset-1']);
  });

  it('refuses a send with neither text nor attachments', async () => {
    const { client: c, requests } = client([]);

    // Caught here rather than after a round trip: the API rejects it anyway.
    await expect(c.messaging.sendText({ conversationId: 'conv-1' })).rejects.toThrow(
      /non-empty `body`/,
    );
    expect(requests).toHaveLength(0);
  });

  it('honours a caller-supplied idempotency key', async () => {
    const { client: c, requests } = client([
      { body: { messageId: 'm1', channelMessageId: null, duplicate: true } },
    ]);
    const key = uuidv7();

    const result = await c.messaging.sendText({
      conversationId: 'conv-1',
      body: 'Hello',
      requestMessageId: key,
    });

    expect(JSON.parse(requests[0]!.body!).requestMessageId).toBe(key);
    expect(result.duplicate).toBe(true);
  });

  it('builds a template send with variables', async () => {
    const { client: c, requests } = client([
      { body: { messageId: 'm2', channelMessageId: null, duplicate: false } },
    ]);

    await c.messaging.sendTemplate({
      conversationId: 'conv-1',
      templateId: 'tpl-1',
      variables: { customerName: 'Ada' },
    });

    const body = JSON.parse(requests[0]!.body!) as Record<string, any>;
    expect(body.type).toBe('template');
    expect(body.templateId).toBe('tpl-1');
    expect(body.variables).toEqual({ customerName: 'Ada' });
  });

  it('passes channel-native content through unchanged', async () => {
    const { client: c, requests } = client([{ body: { messageId: 'm3', duplicate: false } }]);

    await c.messaging.sendRaw({
      conversationId: 'conv-1',
      content: {
        kind: 'amb.quick_reply',
        data: { 'quick-reply': { summaryText: 'Pick', items: [{ identifier: 'a', title: 'A' }] } },
      } as never,
    });

    const body = JSON.parse(requests[0]!.body!) as Record<string, any>;
    expect(body.content.kind).toBe('amb.quick_reply');
    expect(body.content.data['quick-reply'].items).toHaveLength(1);
    expect(body.requestMessageId).toBeTruthy();
  });

  it('sends an amb.url_payload for Apple to construct', async () => {
    const { client: c, requests } = client([{ body: { messageId: 'm3u', duplicate: false } }]);

    await c.messaging.sendRaw({
      conversationId: 'conv-1',
      content: {
        kind: 'amb.url_payload',
        url: 'https://maps.apple.com/?q=coffee',
        storeRegion: 'US',
      },
    });

    const body = JSON.parse(requests[0]!.body!) as Record<string, any>;
    expect(body.content).toEqual({
      kind: 'amb.url_payload',
      url: 'https://maps.apple.com/?q=coffee',
      storeRegion: 'US',
    });
    expect(body.requestMessageId).toBeTruthy();
  });

  it('accepts an amb.url_payload without a store region', async () => {
    const { client: c, requests } = client([{ body: { messageId: 'm3v', duplicate: false } }]);

    // storeRegion is optional — Apple defaults to US.
    await c.messaging.sendRaw({
      conversationId: 'conv-1',
      content: { kind: 'amb.url_payload', url: 'https://music.apple.com/us/album/x/1' },
    });

    const body = JSON.parse(requests[0]!.body!) as Record<string, any>;
    expect(body.content.storeRegion).toBeUndefined();
    expect(body.content.url).toBe('https://music.apple.com/us/album/x/1');
  });

  it('builds an authentication send carrying its state', async () => {
    const { client: c, requests } = client([{ body: { messageId: 'm4', duplicate: false } }]);

    await c.messaging.sendAuthentication({
      conversationId: 'conv-1',
      templateId: 'tpl-auth',
      state: 'state-abc',
    });

    const body = JSON.parse(requests[0]!.body!) as Record<string, any>;
    expect(body.type).toBe('authentication');
    expect(body.templateId).toBe('tpl-auth');
    expect(body.state).toBe('state-abc');
  });
});

describe('payments and typing', () => {
  const merchantSession = {
    epochTimestamp: 1_760_000_000_000,
    expiresAt: 1_760_000_300_000,
    merchantSessionIdentifier: 'session-1',
    nonce: 'nonce-1',
    merchantIdentifier: 'a'.repeat(64),
    displayName: 'Acme',
    initiative: 'messaging' as const,
    initiativeContext: 'https://acme.example/checkout',
    signature: 'sig',
  };
  const paymentRequest = {
    currencyCode: 'USD',
    total: { label: 'Acme', amount: '42.00', type: 'final' as const },
  } as never;
  const bubble = { title: 'Pay for your order' } as never;

  it('builds a payment request and mints a request key', async () => {
    const { client: c, requests } = client([{ body: { messageId: 'p1', duplicate: false } }]);

    await c.messaging.requestPayment({
      conversationId: 'conv-1',
      merchantSession,
      paymentRequest,
      receivedMessage: bubble,
      replyMessage: bubble,
    });

    expect(new URL(requests[0]!.url).pathname).toBe('/api/v0/messaging/request-payment');
    const body = JSON.parse(requests[0]!.body!) as Record<string, any>;
    expect(body.conversationId).toBe('conv-1');
    expect(body.merchantSession.merchantSessionIdentifier).toBe('session-1');
    expect(body.paymentRequest.total.amount).toBe('42.00');
    expect(body.requestMessageId).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('does not retry a payment request, even on a retryable status', async () => {
    const { client: c, requests } = client(
      [
        { status: 502, body: { error: 'gateway', code: 'apple_pay_unavailable' } },
        { body: { messageId: 'p2', duplicate: false } },
      ],
      { retry: { maxRetries: 2, initialDelayMs: 1 } },
    );

    await expect(
      c.messaging.requestPayment({
        conversationId: 'conv-1',
        merchantSession,
        paymentRequest,
        receivedMessage: bubble,
        replyMessage: bubble,
      }),
    ).rejects.toMatchObject({ status: 502 });

    // An uncertain payment send can reach the provider twice and create a
    // second payable bubble, so a transparent retry is not safe here.
    expect(requests).toHaveLength(1);
  });

  it('sends a typing indicator and expects no content back', async () => {
    const { client: c, requests } = client([{ status: 204 }]);

    await expect(
      c.messaging.sendTyping({ conversationId: 'conv-1', state: 'start' }),
    ).resolves.toBeUndefined();

    expect(new URL(requests[0]!.url).pathname).toBe('/api/v0/messaging/typing');
    expect(JSON.parse(requests[0]!.body!)).toEqual({ conversationId: 'conv-1', state: 'start' });
  });

  it('does not retry a typing indicator', async () => {
    const { client: c, requests } = client([{ status: 502, body: { error: 'provider down' } }], {
      retry: { maxRetries: 2, initialDelayMs: 1 },
    });

    await expect(
      c.messaging.sendTyping({ conversationId: 'conv-1', state: 'end' }),
    ).rejects.toMatchObject({ status: 502 });
    // Transient and best effort — a stale indicator is worse than none.
    expect(requests).toHaveLength(1);
  });
});

describe('messaging invitations', () => {
  it('defaults channel and purpose, and keeps the idempotency key', async () => {
    const { client: c, requests } = client([{ body: { id: 'inv-1', status: 'submitting' } }]);

    await c.invitations.create({
      phoneNumber: '+15551234567',
      requestMessageId: '018f1a2b-3c4d-7e8f-9012-3456789abcde',
      targetFirstName: 'Ada',
    });

    const body = JSON.parse(requests[0]!.body!) as Record<string, any>;
    expect(body).toEqual({
      channel: 'amb',
      purpose: 'connect',
      phoneNumber: '+15551234567',
      requestMessageId: '018f1a2b-3c4d-7e8f-9012-3456789abcde',
      targetFirstName: 'Ada',
    });
  });

  it('mints a requestMessageId when none is supplied', async () => {
    const { client: c, requests } = client([{ body: { id: 'inv-2', status: 'submitting' } }]);

    await c.invitations.create({ phoneNumber: '+15551234567' });

    expect(JSON.parse(requests[0]!.body!).requestMessageId).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('paginates over invitations', async () => {
    const { client: c } = client([
      { body: { items: [{ id: 'a' }, { id: 'b' }], nextCursor: null } },
    ]);

    const all = await c.invitations.list().toArray();

    expect(all.map((i) => (i as { id: string }).id)).toEqual(['a', 'b']);
  });

  // Creating and reading live on different paths — an easy thing to get wrong,
  // and a 404 is the only thing that tells you.
  it('creates on /messaging/invitation and reads from /messaging-invitations', async () => {
    const { client: c, requests } = client([
      { body: { messagingInvitationId: 'inv-3', duplicate: false } },
      { body: { id: 'inv-3', status: 'submitted' } },
      { body: { items: [], nextCursor: null } },
    ]);

    await c.invitations.create({ phoneNumber: '+15551234567' });
    await c.invitations.get('inv-3');
    await c.invitations.list();

    expect(new URL(requests[0]!.url).pathname).toBe('/api/v0/messaging/invitation');
    expect(new URL(requests[1]!.url).pathname).toBe('/api/v0/messaging-invitations/inv-3');
    expect(new URL(requests[2]!.url).pathname).toBe('/api/v0/messaging-invitations');
  });
});

describe('conversation history', () => {
  it('reads messages from their own route, not the conversation', async () => {
    const { client: c, requests } = client([
      { body: conversation('c1') },
      { body: { items: [], nextCursor: null } },
    ]);

    await c.conversations.get('c1');
    await c.conversations.messages('c1', { limit: 10 });

    expect(new URL(requests[0]!.url).pathname).toBe('/api/v0/conversations/c1');
    expect(new URL(requests[1]!.url).pathname).toBe('/api/v0/conversations/c1/messages');
    expect(new URL(requests[1]!.url).searchParams.get('limit')).toBe('10');
  });

  it('pages through history with the cursor', async () => {
    const { client: c, requests } = client([
      { body: { items: [{ id: 'm2' }], nextCursor: 'cur-2' } },
      { body: { items: [{ id: 'm1' }], nextCursor: null } },
    ]);

    const all = await c.conversations.messages('c1').toArray();

    // Newest first, as the route returns them — not transcript order.
    expect(all.map((m) => (m as { id: string }).id)).toEqual(['m2', 'm1']);
    expect(new URL(requests[1]!.url).searchParams.get('cursor')).toBe('cur-2');
  });
});

describe('access', () => {
  it('reads the tier and permissions for the scoped organization', async () => {
    const { client: c, requests } = client([
      { body: { tier: 'admin', permissionKeys: ['SendMessages', 'RequestAgent'] } },
    ]);

    const access = await c.access.get();

    expect(new URL(requests[0]!.url).pathname).toBe('/api/v0/access');
    expect(access.tier).toBe('admin');
  });

  it('answers whether every named permission is held', async () => {
    const { client: c } = client([
      { body: { tier: 'member', permissionKeys: ['SendMessages', 'ViewConversations'] } },
      { body: { tier: 'member', permissionKeys: ['SendMessages', 'ViewConversations'] } },
    ]);

    await expect(c.access.has(['SendMessages'])).resolves.toBe(true);
    await expect(c.access.has(['SendMessages', 'RequestAgent'])).resolves.toBe(false);
  });
});

describe('media', () => {
  it('names the file in the query string and the rest in headers', async () => {
    const { client: c, requests } = client([{ body: { mediaAssetId: 'asset-1' } }]);

    await c.media.upload({
      body: new Uint8Array([1, 2, 3, 4]),
      filename: 'photo.jpg',
      contentType: 'image/jpeg',
    });

    // The route reads the name from the query string; a header is ignored and
    // the request 400s for a missing parameter.
    expect(new URL(requests[0]!.url).searchParams.get('filename')).toBe('photo.jpg');
    const headers = requests[0]!.headers;
    expect(headers['content-type']).toBe('image/jpeg');
    expect(headers['content-length']).toBe('4');
  });

  it('percent-encodes a file name that needs it', async () => {
    const { client: c, requests } = client([{ body: { mediaAssetId: 'asset-2' } }]);

    await c.media.upload({ body: new Uint8Array([1]), filename: 'holiday photo &.png' });

    expect(new URL(requests[0]!.url).searchParams.get('filename')).toBe('holiday photo &.png');
  });

  it('rejects an oversized asset before uploading it', async () => {
    const { client: c, requests } = client([]);

    await expect(
      c.media.upload({
        body: new Uint8Array(4),
        filename: 'big.png',
        contentLength: MAX_UPLOAD_BYTES + 1,
      }),
    ).rejects.toBeInstanceOf(MspConfigError);
    expect(requests).toHaveLength(0);
  });
});

describe('admin', () => {
  it('reads organization settings', async () => {
    const { client: c, requests } = client([{ body: { id: 'b1', name: 'Acme', slug: 'acme' } }]);

    await c.admin.settings();

    expect(new URL(requests[0]!.url).pathname).toBe('/api/v0/admin/organization/settings');
  });

  it('publishes a template', async () => {
    const { client: c, requests } = client([{ body: { id: 'tpl-1', status: 'published' } }]);

    await c.admin.templates.publish('tpl-1');

    expect(requests[0]!.method).toBe('POST');
    expect(new URL(requests[0]!.url).pathname).toBe(
      '/api/v0/admin/organization/templates/tpl-1/publish',
    );
  });
});

describe('uuidv7', () => {
  it('produces version-7 variant-10 ids that sort by creation time', () => {
    const ids = Array.from({ length: 20 }, () => uuidv7());
    for (const id of ids) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
    expect(new Set(ids).size).toBe(ids.length);
    // Same millisecond or later — the timestamp prefix must never go backwards.
    const prefixes = ids.map((id) => id.slice(0, 13));
    expect([...prefixes].sort()).toEqual(prefixes);
  });
});

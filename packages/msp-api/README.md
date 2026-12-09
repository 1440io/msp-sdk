# @1440io/msp-api

Typed client for the [1440](https://1440.io) Apple Messages for Business MSP API.

```bash
npm install @1440io/msp-api
```

Node 20.10+. Ships ESM and CJS. Zero runtime dependencies beyond `@1440io/msp-types`.

## Authenticating

The integration API key (`msp_…`) is the bearer token — there is no exchange step. A credential is also scoped to one organization, named on every request as `x-organization-id`; the API answers `400` without it, so the client needs both.

```ts
import { MspClient } from '@1440io/msp-api';

const client = new MspClient({
  apiKey: process.env.MSP_API_KEY!,
  organizationId: process.env.MSP_ORGANIZATION_ID!,
});
```

An API key is a server-side credential. Never ship one to a browser.

Other ways in:

```ts
// A token you manage yourself.
new MspClient({ token: process.env.MSP_TOKEN!, organizationId });

// A token you fetch from your own service. Return `expiresAt` and the client
// caches it until a minute before then, collapsing concurrent refreshes onto
// one call and retrying once if a token is rejected early.
new MspClient({
  organizationId,
  getToken: async () => {
    const { token, expiresAt } = await myVault.getMspToken();
    return { token, expiresAt };
  },
});

// From MSP_API_KEY / MSP_TOKEN / MSP_ORGANIZATION_ID / MSP_BASE_URL.
MspClient.fromEnv();
```

What the credential may do is its own route, not something riding along with a token:

```ts
const { tier, permissionKeys } = await client.access.get();

if (await client.access.has(['RequestAgent'])) {
  // …though catching a 403 is usually cheaper and more accurate.
}
```

### Client options

| Option | Default | Notes |
| --- | --- | --- |
| `apiKey` / `token` / `getToken` | — | Exactly one is required. |
| `organizationId` | — | Required. Sent as `x-organization-id` on every request. |
| `baseUrl` | `https://1440.cloud` | Point at a sandbox or staging host. |
| `timeoutMs` | `30000` | Per request. Uploads default to `120000`. |
| `retry` | `{ maxRetries: 2, initialDelayMs: 500, maxDelayMs: 8000 }` | Applies to GETs and idempotent writes. |
| `refreshSkewMs` | `60000` | Refresh this long before the token expires. |
| `headers` | — | Merged into every request. |
| `fetch` | global `fetch` | Swap in a proxy-aware fetch, or a stub in tests. |
| `onRequest` / `onResponse` | — | Called per attempt, retries included. Good hooks for logging and metrics. |

## Conversations

`list()` returns a paginator. Await it for one page, `for await` over it to walk them all.

```ts
const page = await client.conversations.list({ limit: 50, status: 'bot' });
page.items;      // Conversation[]
page.nextCursor; // string | null

for await (const conversation of client.conversations.list()) {
  // Cursors are followed for you.
}

const recent = await client.conversations.list().toArray(200); // stop after 200

const conversation = await client.conversations.get(conversationId);
```

History is its own route, and it pages newest-first — reverse it to render a transcript.

```ts
const latest = await client.conversations.messages(conversationId, { limit: 50 }).items();

for await (const message of client.conversations.messages(conversationId)) {
  if (isInboundMessage(message)) {
    // …
  }
}
```

```ts

await client.conversations.updateName(conversationId, {
  firstName: 'Ada',
  lastName: 'Lovelace',
});
```

## Sending

Every send carries a `requestMessageId` idempotency key. Omit it and the client mints a UUIDv7; a replay returns the original result with `duplicate: true` rather than sending twice.

```ts
await client.messaging.sendText({
  conversationId,
  body: 'Your appointment is confirmed for 2pm tomorrow.',
  subject: 'Appointment confirmed',   // optional
});

const { mediaAssetId } = await client.media.upload({
  body: await fs.readFile('receipt.jpg'),
  filename: 'receipt.jpg',
  contentType: 'image/jpeg',
  targetChannel: 'amb',
});

await client.messaging.sendText({
  conversationId,
  body: 'Here is your receipt.',
  mediaAssetIds: [mediaAssetId],
});

await client.messaging.sendTemplate({
  conversationId,
  templateId,
  variables: {
    customerName: 'Ada',
    slots: [{ id: 'slot-1', startTime: '2026-08-26T14:00:00Z', durationSeconds: 1800 }],
  },
});

// Channel-native passthrough, when a template will not do. `content` is a
// typed union tagged by `kind`; quick replies take 2–5 items.
await client.messaging.sendRaw({
  conversationId,
  content: {
    kind: 'amb.quick_reply',
    data: { 'quick-reply': { summaryText: 'How did we do?', items } },
  },
});

// Hand Apple a URL and let it build the rich link at send time — Apple Music,
// Apple Maps, or an App Clip. No template, no asset bindings.
await client.messaging.sendRaw({
  conversationId,
  content: { kind: 'amb.url_payload', url: 'https://maps.apple.com/?q=coffee' },
});

// Start an OAuth flow on the device. The outcome arrives as an
// `amb.authentication_response` on the message.received webhook.
await client.messaging.sendAuthentication({
  conversationId,
  templateId: authTemplateId,
  state: `session-${sessionId}`,
});
```

Supply your own `requestMessageId` when a retry might span a process restart — store it with the work item, and a redelivery collapses onto the original send.

That collapse is best effort, not a guarantee. Concurrent sends can both reach Apple before either is persisted, and a `502` (channel preparation or sending failed) or a `500` (persistence not confirmed) leaves the outcome genuinely unknown — the message may already have been delivered. The client retries those automatically under the same `requestMessageId`, which is the documented recovery, but a retry can deliver a second copy. If a duplicate would be costly, catch `MspServerError` and reconcile against conversation history instead of retrying blind.

## Apple Pay and typing

```ts
// Requires the RequestPayments permission, plus platform approval.
await client.messaging.requestPayment({
  conversationId,
  merchantSession,     // from Apple, via your own merchant backend
  paymentRequest: { currencyCode: 'USD', total: { label: 'Acme', amount: '42.00', type: 'final' } },
  receivedMessage: { title: 'Pay for your order' },
  replyMessage: { title: 'Thanks' },
});

await client.messaging.sendTyping({ conversationId, state: 'start' });
```

Two things differ from every other write in this client, both deliberate:

- **Neither is retried automatically.** A payment request whose outcome is uncertain can still reach the provider twice and create a second payable bubble, so the SDK will not retry something that could bill a customer twice — deduplicate on `requestMessageId` in your gateway. Typing is transient, and a stale indicator is worse than none.
- **A successful payment request means delivered, not paid.** The customer's Apple Pay token goes to your payment gateway, not through 1440. Confirm settlement there.

Typing answers `204` with no body and persists nothing, so it leaves no trace in message history. Treat it as decoration rather than a precondition for sending.

## Messaging invitations

Reaching a customer first. Creation is asynchronous: an invitation starts at `submitting` and lands on `accepted`, `declined`, `provider_rejected`, or `error`. Watch the `messaging_invitation.updated` webhook instead of polling where you can.

Creating returns `{ messageId, duplicate }`, where `messageId` is the invitation id — not the invitation itself. Read it back to see the status:

```ts
const { messageId } = await client.invitations.create({
  phoneNumber: '+15551234567',
  targetFirstName: 'Ada',
  targetStatus: 'agent',
  branding: { brandName: 'Acme Dental', brandLogoPngBase64: logo },
});

const invitation = await client.invitations.get(messageId);
invitation.status;   // submitting → accepted | declined | provider_rejected | error

for await (const item of client.invitations.list({ status: 'submitted' })) {
  // …
}
```

A `422` carrying `messaging_invitation_unavailable` means the capability is not enabled for the org, not that your request was wrong.

## Media

```ts
const { mediaAssetId } = await client.media.upload({
  body: bytes,              // Uint8Array | ArrayBuffer | Blob | ReadableStream | string
  filename: 'photo.jpg',
  contentType: 'image/jpeg',
  targetChannel: 'amb',
});

// Read URLs take an *attachment* id, from message history or an inbound
// webhook — not the mediaAssetId you just uploaded.
const { url, expiresAt } = await client.media.getAccessUrl(attachment.id);
```

The 100 MiB ceiling is checked client-side whenever the length is known, so an oversized upload fails before the transfer rather than after it. Pass `contentLength` when streaming to get the same early check.

**`mediaAssetId` is not an `attachmentId`.** The spec says to reference the uploaded `mediaAssetId` when minting a read URL; measured against production it is a `404`, before and after the asset is attached to a message. Uploading creates a media asset, and attaching it to a message mints a separate attachment with its own id. Take that id from the conversation's message history or from an inbound webhook.

## Templates and channels

```ts
for await (const template of client.templates.list({ templateType: 'quick_reply' })) {
  // Published templates, ready to send.
}

const channels = await client.channels.list();
```

## Admin

Business-admin routes live under `client.admin` and require the `admin` membership tier.

```ts
await client.admin.settings();
await client.admin.channels.list();
await client.admin.channels.tiktokStatus();

const draft = await client.admin.templates.create({ name: 'Appointment picker', definition, slotBindings: [] });
await client.admin.templates.publish(draft.id);
await client.admin.templates.uploadAsset({
  channel: 'amb',
  usage: 'rich_image_200',
  displayName: 'Hero image',
  file: pngBytes,
});
```

Members, sandboxes, integrations, permission sets, and the business context left the documented API surface and were removed from the client in 0.2.0. Some still answer on the server; call them with `fetch` if you need them, knowing they may be withdrawn.

## Errors

Every non-2xx becomes a typed error carrying the server's canonical `{ error, code }` envelope.

```ts
import { MspApiError, MspNotFoundError, MspRateLimitError, isMspApiError } from '@1440io/msp-api';

try {
  await client.messaging.sendText({ conversationId, body: 'Hi' });
} catch (error) {
  if (error instanceof MspNotFoundError) {
    // The conversation does not belong to this business.
  } else if (error instanceof MspRateLimitError) {
    await sleep(error.retryAfterMs ?? 1000);
  } else if (isMspApiError(error)) {
    error.status;   // 422
    error.code;     // machine-readable code, when the response carries one
    error.issues;   // [{ path, message }] on a validation_failed send
    error.reasons;  // rich reason codes, on template and asset routes
  }
}
```

`MspApiError` subclasses: `MspValidationError` (400/422), `MspAuthenticationError` (401), `MspPermissionError` (403), `MspNotFoundError` (404), `MspConflictError` (409), `MspPayloadTooLargeError` (413), `MspRateLimitError` (429), `MspServerError` (5xx). Transport failures raise `MspTimeoutError` or `MspConnectionError`; bad arguments raise `MspConfigError`.

## Retries

GETs and idempotent writes retry on 408, 429, 5xx, and connection failures, with exponential backoff, full jitter, and `Retry-After` honoured. A retried send reuses its original `requestMessageId`, so a retry can never double-send. Non-idempotent calls are never retried. Set `retry: { maxRetries: 0 }` to opt out.

## Testing against it

Inject `fetch` and no network is touched:

```ts
const client = new MspClient({
  token: 'test',
  fetch: async (url, init) => new Response(JSON.stringify({ channels: [] }), { status: 200 }),
});
```

## License

MIT

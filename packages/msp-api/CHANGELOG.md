# @1440io/msp-api

## 0.9.0

### Minor Changes

- Add Apple Messages for Business Inline Reply and Tapback types.

  Regenerated from the 1440 Cloud OpenAPI spec now that the reaction schemas are
  deployed. This is additive: no existing field is removed or renamed.

  - `InboundMessageContentReaction` / `OutboundMessageContentReaction` — Tapbacks,
    delivered as `kind: "reaction"` with `action: "add" | "remove"`, a `target`,
    and an optional fallback `body`.
  - `RawMessageContentReaction`, `SendReactionMessageBody` — the outbound side.
  - `parts` on inbound and outbound messages, and `replyTo` on text content, so an
    inline reply can be matched to the message it answers.

  Note that `parts` offsets are **UTF-16 code units**, not code points: a message
  containing an emoji measures longer than its code-point length. A target must
  copy the referenced message's published part coordinates verbatim.

  Requires a 1440 Cloud deployment that serves the reaction schemas; earlier
  deployments return 404 for the reaction routes.

### Patch Changes

- Updated dependencies
  - @1440io/msp-types@0.9.0

## 0.8.0

### Major Changes

- Track the 1440 Cloud API revision that reshapes auth, pagination and history.

  Every one of these is a breaking change, and together they mean 0.7.0 cannot
  make a single successful request against the current API. There is no gradual
  path: upgrade in one step.

  **Authentication.** The API key is the bearer token. `POST
/auth/integration/token` is gone, and with it `client.auth` — there is nothing
  to exchange, cache or refresh. `new MspClient({ apiKey })` now sends the key
  directly.

  **Organization scope.** Every request carries `x-organization-id`; the API
  answers `400` without it. Pass `organizationId` to the constructor (or set
  `MSP_ORGANIZATION_ID` for `fromEnv`) — the client applies it to each request,
  and a per-call header still overrides it.

  **`client.access`** replaces the grant that used to ride along with the token:
  `access.get()` returns `{ tier, permissionKeys }`, and `access.has([...])`
  answers a yes/no question about permissions. Catching a `403` is still cheaper
  and more accurate than asking first.

  **Pagination.** `count` is now `limit` (1–100, default 25) and `before` is now
  `cursor`. Every list response is `{ items, nextCursor }` — the envelopes that
  named their own payload (`conversations`, `templates`, `assets`, `channels`,
  `messagingInvitations`) are gone. Code using the paginators is unaffected.

  **Conversation history moved.** `GET /conversations/{id}` no longer carries
  `messages`. Read them from `client.conversations.messages(id, { limit })`,
  which pages newest-first — reverse it to render a transcript.
  `ConversationMessage` is now a union discriminated on `direction`, with
  `isInboundMessage()` / `isOutboundMessage()` to narrow it.

  **Invitations.** Creating and reading are on different paths now: create at
  `POST /messaging/invitation`, read at `GET /messaging-invitations[/{id}]`. The
  resource hides the split. `MessagingInvitation.reasonCode` is gone, and the
  status vocabulary narrowed to `submitted | accepted | declined`.

  **Webhooks.** `WebhookInboundMessage` is one shape with `redacted: boolean` and
  a nullable `content`, rather than a union of visible and redacted variants; use
  `isVisible()` / `isRedacted()` to narrow. The envelope no longer carries
  `eventId` — the `Webhook-Id` header is the delivery id, and the only thing to
  dedupe on. The verifier still cross-checks an envelope id when one is present.

  **Media and sends.** `media.upload` names the file in the `filename` query
  parameter, not an `x-original-filename` header, and the `targetChannel` option
  is gone — the route 400s without the query parameter, so every 0.7.0 upload
  failed. On `sendText`, `attachmentIds` is now `mediaAssetIds`, matching what
  upload returns, and `body` became optional: a send needs text, attachments, or
  both, and the client rejects a send with neither rather than making the round
  trip.

  **Removed.** `client.admin.channels`. Both `/admin/organization/channels` and
  the TikTok status route left the spec, a deliberate withdrawal rather than an
  omission — they still answer `403` rather than `404`, so they are routed but
  unsupported, and nothing should depend on them. `client.channels.list()` is the
  supported way to read the channel list. Admin deletes answer `204` and return
  `void` rather than a result body. Error envelopes carry `message`, not `error`.

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @1440io/msp-types@0.8.0

## 0.7.0

### Minor Changes

- Update to the deployed API. This is a breaking release, published as a minor
  because the packages are still `0.x`: under semver, `0.x` makes no stability
  promise and a minor is how a pre-1.0 package signals a break. Pin an exact
  version if you need to upgrade deliberately.

  **0.6.0 cannot talk to production at all** — it
  authenticates at `/api/auth/integration/token`, which now returns `404`, so
  every call fails before it starts. Upgrading is not optional.

  **Everything moved under `/api/v0`, and "business" became "organization".** The
  old paths are gone, not deprecated: `/api/auth/integration/token` →
  `/api/v0/auth/integration/token`, and `/api/admin/businesses/*` →
  `/api/v0/admin/organization/*`. `BusinessSettings` is `OrganizationSettings`,
  `AdminBusinessChannel` is `AdminOrganizationChannel`, and conversations carry
  `organizationId` instead of `businessId`. `updatedAt` is gone from
  conversations. The `ViewBusiness` and `ManageBusiness` permissions are now
  `ViewOrganization` and `ManageOrganization`, the three sandbox permissions were
  removed, and `ActorGrant.tier` narrowed to `member | admin`.

  **Inbound message content is flat.** Every interactive response lost its `data`
  wrapper and now carries its fields at the top level, with `requestIdentifier`
  uniform across all of them. A quick reply answers with `selectedIdentifier`,
  `selectedIndex` and `items`; a list picker with `selectedItems` and
  `otherItems` — no more sections to flatten, and no more hyphenated
  `data['quick-reply']` key. Payment responses expose `state` and
  `paymentRequest` directly; authentication responses expose `status` and
  `error_code`; form responses expose `private` and `selections`. Every reader in
  `@1440io/msp-webhooks` was rewritten against the new shapes, so call sites that
  use `selectedIds`, `selectedTitles`, `formAnswers`, `paymentState`,
  `paymentRequestOf`, `authenticationStatus`, `selectedTimeslot` and `respondsTo`
  need no change. Code that reached into `content.data` itself does.

  Note the asymmetry, which is easy to get backwards: **only the send format
  nests.** `RawMessageContent` — what you POST to `/messaging/send-raw` — still
  wraps its fields in `data`. Both stored forms are flat: `InboundMessageContent`
  (customer replies) and `OutboundMessageContent` (your own sent messages, read
  back from history). A message therefore has a different shape going out than it
  does coming back, and **what you read from history cannot be re-sent** without
  rebuilding it.

  **One error envelope.** `SendMessageError`, `RichReasonsError`,
  `RequestPaymentError` and the six invitation error types are gone; every
  failure is now `ApiError`, a union discriminated on `code`. New
  `ApiErrorCode` and `ApiErrorOf<C>` helpers narrow it.
  `MessagingInvitationErrorCode` is kept, derived from that union.

  **`error` is the human message now; `code` is the stable reason.** Anything
  branching on `error === 'validation_failed'` is broken — read `code`.
  `MspApiError` already exposed both correctly, so SDK users are unaffected.

  **Conversations: `status` and `agentStatus` became one field**, and agent
  handover landed. `status` is `bot | agent_requested | agent | closed`;
  `agentStatus`, `AGENT_STATUSES` and `AgentStatus` are removed. Added
  `conversations.requestAgent(id)` (needs the new `RequestAgent` permission),
  `conversations.update(id, { firstName?, lastName?, status? })`, the
  `SETTABLE_CONVERSATION_STATUSES` vocabulary and `isBotHandled(status)`.
  `updateName` is deprecated and delegates to `update`; both answer `204`, where
  `updateName` previously claimed to return a `Conversation` and resolved to
  `undefined`. `agent_requested` is reachable only through `requestAgent()`.

  **Invitations: `targetAgentStatus` became `targetStatus`**, with values
  `bot | agent | null` instead of `bot | live`. The server rejects the old key
  outright with `400 Unrecognized key`.

### Patch Changes

- Correct the documentation for `sendAuthentication()`. It said the outcome
  arrives "carrying the `state` you supplied here". The `amb.authentication_response`
  schema has no `state` field — its `data` carries only `authenticate`
  (`status` plus optional `error_code`), `requestIdentifier`, `images`, and the
  two bubbles. Correlation goes through `respondsTo()` / `requestIdentifier`,
  exactly as it does for every other rich reply.

  The JSDoc now also says what the response does **not** contain: no
  authorization code, no token, no identity claims. Apple holds the OAuth client
  configuration and performs the exchange, so a `success` means the customer
  authenticated, not that the business learned who they are.

  This is the same defect class as the `paymentState()` wording corrected
  alongside it: documentation describing a caller-supplied correlation key that
  the platform does not return.

  No runtime behaviour changes.

- Updated dependencies
  - @1440io/msp-types@0.7.0

## 0.6.0

### Minor Changes

- Fix the return type of `invitations.create()`. It declared `MessagingInvitation` but the route returns `MessagingInvitationCreateResult` — `{ messageId, duplicate }` — where `messageId` **is** the invitation id. Code reading `.status` or `.id` off the result was reading `undefined` at runtime; it now fails to compile, which is the point.

  Read the invitation back with `invitations.get(messageId)`, and treat `duplicate: true` as "this replayed a persisted invitation", not as the customer having accepted anything.

  Adds `MessagingInvitationCreateResult` and `MessagingInvitationCreateRequestError` to `@1440io/msp-types`.

  The mistake survived three releases because the test org had messaging invitations disabled, so the create path never returned a 200 until the feature was switched on. The integration test that should have caught it compared `replay.id` to `first.id` and passed vacuously, both being `undefined`; it now asserts the id is present and that the replay is flagged as a duplicate.

### Patch Changes

- Updated dependencies
  - @1440io/msp-types@0.6.0

## 0.5.1

### Patch Changes

- @1440io/msp-types@0.5.1

## 0.5.0

### Minor Changes

- Add Apple Pay payment requests and typing indicators, from the current MSP API spec. Everything else is additive — no existing call changes.

  **`messaging.requestPayment({ conversationId, merchantSession, paymentRequest, receivedMessage, replyMessage, images? })`** requests an Apple Pay payment. It needs the new `RequestPayments` permission on top of `SendMessages`, plus platform approval and business enablement; without them it is a 403 or an `apple_pay_unavailable` rejection. The `merchantSession` comes from Apple via your own merchant backend — 1440 passes it through and never mints one — and the customer's Apple Pay token goes to your payment gateway rather than through 1440, so a success here confirms delivery, not settlement.

  This call is deliberately **not retried automatically**, unlike every other idempotent write in the client. Identical bytes replay the persisted result, but the spec warns an uncertain send can still reach the provider more than once and create a second payable bubble, so your gateway must deduplicate on `requestMessageId` and the SDK will not quietly retry something that could bill a customer twice.

  **`messaging.sendTyping({ conversationId, state })`** shows or clears a typing indicator — `start` or `end`, answering `204` with no body. Transient and best effort: one provider attempt with a two-second timeout, no persistence, no retries, no idempotency. Also not retried, since a stale indicator is worse than none. Treat it as decoration, never as a precondition for sending.

  **Reading payment responses.** A customer's reply arrives as the new `amb.payment_response` content kind. `paymentState(content)` returns the opaque `state` you supplied, echoed back — the correlation key that ties a response to its order — and `paymentRequestOf(content)` returns the currency, total, and line items they were asked to approve.

  **New types**: `RequestPaymentBody`, `RequestPaymentError`, `ApplePayMerchantSession`, `ApplePayPaymentRequest`, `InboundPaymentResponse`, `OutboundPayment`, `TypingState`, `MessagingInvitationPersistenceUnconfirmed`, `MessagingInvitationErrorCode`, and a `PERMISSION_KEYS` vocabulary so a future permission addition fails the build rather than drifting. `amb.payment_response` joins `INBOUND_CONTENT_KINDS`.

  **Worth knowing if you branch on invitation errors.** `MessagingInvitationError` moved its stable reason from `error` to a new required `code`, with `error` now carrying the human-readable message, and dropped `request_in_progress` from the set. Code reading `body.error === 'messaging_invitation_unavailable'` should read `body.code` instead. `BusinessSettings` also dropped `isActive`.

### Patch Changes

- Updated dependencies
  - @1440io/msp-types@0.5.0

## 0.4.0

### Minor Changes

- 0fb3980: Update to the current MSP API spec. The changes are additive — no call you make today changes shape, and nothing was removed.

  **Apple can now build a rich link from a URL: `amb.url_payload`.** A new member of the `RawMessageContent` union, so `client.messaging.sendRaw` accepts it with no new method:

  ```ts
  await client.messaging.sendRaw({
  	conversationId,
  	content: { kind: "amb.url_payload", url: "https://maps.apple.com/?q=coffee" }
  });
  ```

  Give it an Apple Music, Apple Maps, or App Clip URL and Apple constructs the payload at send time — no template, no asset bindings, nothing to publish first. `url` must be an absolute HTTPS URL in printable ASCII up to 8,192 bytes; `storeRegion` is an optional two-character App Store region for App Clips, defaulting to US. Apple decides which URLs it supports. `@1440io/msp-types` exports the shape as `RawContentOfKind<'amb.url_payload'>` and `Schema<'RawMessageContentAmbUrlPayload'>`.

  **App Clip rich-link templates no longer take `title` or `imageSlot`.** The `app_clip_rich_link` block in `RichTemplateDefinition` is now just `{ kind, url, storeRegion }`, all required, because Apple constructs the link rather than rendering authored content. Publication validates the construction inputs instead of rendered content. Existing App Clip templates authored with the old fields will no longer typecheck against the new definition.

  **The send routes document a `500`.** `POST /api/v0/messaging/send` and `/send-raw` can now return 500, meaning persistence could not be confirmed _after_ the channel may already have accepted the message. The 502 description also sharpened: channel preparation or sending failed, and a timeout or connection failure leaves acceptance unknown. For `amb.url_payload` specifically, a 502 is either a construction failure, where nothing was sent, or a send failure, where acceptance is unknown.

  **Idempotency is documented as best effort, and the client's docs now say so.** Replaying a `requestMessageId` with identical bytes still returns the persisted result with `duplicate: true`, and differing bytes are still rejected with 409. But concurrent requests can both reach Apple before either is persisted — including conflicting ones, where both can land before one returns 409 — and a provider timeout or persistence failure leaves the outcome genuinely uncertain. The spec's recovery is to retry the identical bytes under the same `requestMessageId`, which `@1440io/msp-api` already does automatically, accepting that a retry can deliver another copy. No behavior changed here; the previous JSDoc and README promised a guarantee the API does not make. `MspServerError` and `MspApiError.retryable` now spell out what a 500 and a 502 do and do not tell you about delivery.

  **Attachment sends have a documented time budget.** Media transfers plus the final Apple send must finish within 17 seconds of route entry, against a 19-second response target including persistence; waiting for transfer capacity counts against it. A timeout cannot undo provider acceptance.

  **`richLinkDataRef.url` is optional** on stored outbound rich-link content — the field carries the original destination when known, and provider content URLs are omitted — so readers must handle it being absent.

### Patch Changes

- Updated dependencies [0fb3980]
  - @1440io/msp-types@0.4.0

## 0.3.0

### Minor Changes

- Regenerate against the current MSP API spec. Paths, parameters, request bodies, and response shapes are unchanged — this revision renames things and extracts previously-inline shapes into named schemas — so no call you make changes. The curated exports keep their names and were repointed underneath, so ordinary use of the client is unaffected.

  **Named types for every message-content variant.** The content unions used to be anonymous shapes reachable only by indexing into an event type. Each variant is now a named schema, and `@1440io/msp-types` exports them: `InboundText`, `InboundOptOut`, `InboundQuickReplyResponse`, `InboundListPickerResponse`, `InboundTimePickerResponse`, `InboundFormResponse`, `InboundAuthenticationResponse`, `InboundImessageAppResponse`, `InboundInvitationResponse`, `InboundUnrecognizedInteractiveResponse`, plus `OutboundContent`, `RawContent`, and `…OfKind` helpers for both. Annotating a function parameter with the exact variant it handles no longer needs an `Extract<>` incantation.

  **Redaction is a discriminated union.** `redacted: false` now implies `content` is present and `redacted: true` implies it is null, so `isRedacted(message)` and the new `isVisible(message)` are type guards: after `isVisible`, `message.content` is non-null with no check. Every content reader accepts `null | undefined` and returns an empty result, so a redacted message needs no special casing.

  **`ConversationMessage` and `ConversationMessageAttachment` are named schemas**, exported directly rather than derived by indexing into the conversation-detail response.

  **`ApiError` is the spec's name for the error envelope**, exported alongside the existing `ErrorResponse` — both identical, neither removed. It now documents `missingPermission`, which production has been returning on a 403 since at least August.

  **`RICH_REASON_CODES` narrowed from 27 codes to 19.** The send-pipeline codes (`capability_not_supported`, `channel_gateway_failed`, `duplicate_request_conflict`, `construct_payload_failed`, `wire_constraint_violated`, `conversation_not_eligible`, `template_type_mismatch`, `block_field_unsupported`) left the enum; the reason set is now scoped to template and asset authoring, matching send errors having moved to `issues`. Production has been observed returning codes outside the declared set, so keep treating an unrecognized code as a generic rejection.

  Note for anyone using the raw escape hatches: `Schemas['…']` keys and `operations['…']` ids both moved. Renamed schemas include `ErrorResponse`→`ApiError`, `ConversationListItem`→`Conversation`, `ConversationListResponse`→`ConversationList`, `ConversationDetailResponse`→`ConversationDetail`, `ChannelListResponse`→`ChannelList`, `IntegrationTokenResponse`→`IntegrationTokenResult`, `MediaUploadSuccess`→`MediaUploadResult`, `MediaAccessUrlSuccess`→`MediaAccessUrlResult`, `SendMessageSuccess`→`SendMessageResult`, `CreateMessagingInvitation`→`CreateMessagingInvitationBody`, and the two delete results merged into `DeleteResult`. The ten admin template and asset operations moved to verb-first ids (`adminListRichTemplates`→`listAdminRichTemplates`).

### Patch Changes

- Updated dependencies
  - @1440io/msp-types@0.3.0

## 0.2.0

### Minor Changes

- Update to the current MSP API spec. This revision moves a lot, and the changes are breaking.

  **Initiations are now messaging invitations.** `client.initiations` is gone; use `client.invitations`. The old route returns 404 server-side, so this is a rename you have to make. `idempotencyKey` became `requestMessageId`, invitations accept `branding` (brand name and logo), and the webhook event is `messaging_invitation.updated` rather than `initiation.updated`.

  **Send bodies are flat.** `sendText` and `sendTemplate` no longer nest under `message`: `{ body, subject, attachmentIds }` and `{ templateId, variables }` sit at the top level. `SendMessageSuccess` no longer carries `channelMessageId`.

  **The webhook envelope changed shape.** `id` → `eventId`, `specVersion` → `v`, `data.message` → `message`, and `dataVersion`/`occurredAt`/`clientId` are gone. New top-level fields carry `channelAddress`, `intentId`, `groupId`, `locale`, and `capabilityList` — the rich-messaging capabilities the customer's device advertised. The verifier now also rejects a delivery whose `Webhook-Id` disagrees with the envelope `eventId`.

  **Inbound content is a tagged union.** `content` is discriminated by `kind` (`text`, `opt_out`, `amb.quick_reply_response`, and the rest), so TypeScript narrows it natively and the old message-level guards are unnecessary. The payloads are Apple-native, so new readers do the normalizing: `textBody`, `selectedIds`, `selectedTitles`, `selectedTimeslot`, `formAnswers`, `authenticationStatus`, `respondsTo`, `sessionOf`, `isRedacted`, `isKind`. `isTextMessage`, `isInteractiveMessage`, `isTapbackMessage`, `isOptOutMessage`, `formValuesByPage`, and `selectedStartTime` are removed. There is no `tapback` kind — reactions arrive as text.

  **Authentication messages.** `messaging.sendAuthentication({ conversationId, templateId, state })` starts an OAuth flow on the device; the result arrives as an `amb.authentication_response`.

  **`sendRaw` takes typed content.** `{ content: { kind, data, … } }` replaces `{ channel, messageType, payload }`, and it returns `SendMessageSuccess` instead of `unknown`. Quick replies are pinned to 2–5 items, matching what Apple actually enforces.

  **Pagination is cursor-only.** `hasMore` is gone from every list; follow `nextCursor` until it is null.

  **Send errors report `issues`, not `reasons`.** A `validation_failed` send carries `issues: [{ path, message }]` with real field paths. `MspApiError` exposes both, since template and asset routes still use `reasons`.

  **Removed with the documented surface**: `admin.context`, `admin.listMembers`, `admin.listSandboxes`, `admin.syncSandboxMembers`, `admin.channels.create`, `admin.integrations.*`, `admin.permissions.*`, and `invitations.getByToken`. Several still answer on the server but are no longer published, so they are out of the client. `MAX_TIKTOK_UPLOAD_BYTES` is gone — uploads have a single 100 MiB ceiling and only `amb` is an accepted target channel. Rich-asset usages are now `rich_image_200` and `rich_icon_15`.

### Patch Changes

- Updated dependencies
  - @1440io/msp-types@0.2.0

## 0.1.0

Initial release.

- Typed client covering every documented route: conversations, messaging, initiations, templates, media, channels, invitations, and the business-admin surface.
- Integration API key exchanged for a short-lived JWT automatically, with single-flight refresh, refresh ahead of expiry, and one refresh-and-retry on a 401. Bring your own token or token provider instead if you prefer.
- `Paginator` over cursor-based and `before`-based lists: await it for one page, `for await` for every item, `toArray(limit)` to stop early. Implements `then`/`catch`/`finally`.
- Typed errors carrying the canonical `{ error, code }` envelope plus rich-messaging `reasons` — `MspValidationError`, `MspAuthenticationError`, `MspPermissionError`, `MspNotFoundError`, `MspConflictError`, `MspRateLimitError`, `MspServerError`, and more.
- Retries with jittered backoff for GETs and idempotent writes, honouring `Retry-After`. Sends mint a UUIDv7 `requestMessageId`, and a retry reuses it, so a retried send cannot double-deliver.
- Media upload with client-side size ceilings, and `messaging.sendRaw` for channel-native Apple payloads.

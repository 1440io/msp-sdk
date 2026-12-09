/**
 * `@1440io/msp-types` — types for the 1440 Apple Messages for Business MSP API.
 *
 * `./openapi` holds the raw generated surface (`paths`, `webhooks`, `components`,
 * `operations`), regenerated from `spec/1440-cloud-openapi.json` by
 * `npm run generate`. This module re-exports it and adds the short, stable
 * aliases the SDK and its consumers reach for, plus runtime vocabularies for
 * the spec's string unions.
 */
import type { components, operations } from './openapi.js';

export type { components, operations, paths, webhooks } from './openapi.js';

/** Every named schema in the spec, keyed by its OpenAPI name. */
export type Schemas = components['schemas'];

/** Look a schema up by its OpenAPI name: `Schema<'ConversationListItem'>`. */
export type Schema<K extends keyof Schemas> = Schemas[K];

/** Look an operation up by `operationId`: `Operation<'sendConversationMessage'>`. */
export type Operation<K extends keyof operations> = operations[K];

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/**
 * Canonical error envelope returned by most non-2xx responses.
 *
 * Named `ApiError` in the spec; both names are exported and identical.
 */
export type ErrorResponse = Schemas['ApiError'];
export type { Schemas as _Schemas };
/** The spec's own name for {@link ErrorResponse}. */
export type ApiError = Schemas['ApiError'];
/**
 * Every error response is now the one `ApiError` envelope, discriminated on
 * `code`. The per-route error types this package used to export were removed
 * from the spec; narrow on `code` instead.
 */
export type ApiErrorCode = NonNullable<ApiError['code']>;

/** Narrow an error envelope to a particular `code`. */
export type ApiErrorOf<C extends ApiErrorCode> = Extract<ApiError, { code: C }>;
/** A stable machine-readable rich-messaging reject reason. */
export type RichReason = Schemas['RichReason'];


/** One field-level problem from a `validation_failed` send rejection. */
export interface ValidationIssue {
  path: string;
  message: string;
}

// ---------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------

/**
 * What `GET /api/v0/access` reports for your credential in one organization.
 *
 * This replaced the token exchange. The API key is now sent directly as the
 * bearer on every call, alongside an `x-organization-id` header, so there is
 * no JWT to mint, cache or refresh.
 */
export type OrganizationAccess = Schemas['OrganizationAccess'];

/** The access level a credential holds in an organization. */
export type AccessTier = OrganizationAccess['tier'];

/** Every access tier the spec declares. */
export const ACCESS_TIERS = ['member', 'admin'] as const satisfies readonly AccessTier[];

// ---------------------------------------------------------------------------
// Conversations
// ---------------------------------------------------------------------------

/**
 * A conversation.
 *
 * It no longer carries messages: history moved to its own route, so read it
 * with `conversations.messages(id)`.
 */
export type Conversation = Schemas['Conversation'];
/** A cursor-paginated page of conversations. */
export type ConversationListResponse = Schemas['ConversationList'];
/** A cursor-paginated page of stored messages, newest first. */
export type ConversationMessageListResponse = Schemas['ConversationMessageList'];
/** Body for updating a conversation's customer name, its status, or both. */
export type UpdateConversationBody = Schemas['UpdateConversationBody'];

/**
 * A stored message, discriminated on `direction`.
 *
 * Inbound messages always come from the customer; outbound ones name the user,
 * integration or system that sent them. Narrow with {@link isInboundMessage}
 * rather than reading `actor` defensively.
 */
export type ConversationMessage = Schemas['ConversationMessage'];
/** A stored message the customer sent. */
export type InboundConversationMessage = Schemas['InboundConversationMessage'];
/** A stored message the business sent. */
export type OutboundConversationMessage = Schemas['OutboundConversationMessage'];
/** An attachment on a stored message. */
export type ConversationMessageAttachment = Schemas['ConversationMessageAttachment'];

/** Narrow a stored message to the customer's side of the conversation. */
export function isInboundMessage(
  message: ConversationMessage,
): message is InboundConversationMessage {
  return message.direction === 'inbound';
}

/** Narrow a stored message to the business's side of the conversation. */
export function isOutboundMessage(
  message: ConversationMessage,
): message is OutboundConversationMessage {
  return message.direction === 'outbound';
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

/** Outbound message request — `text`, `template`, or `authentication`. */
export type SendMessageBody = Schemas['SendMessageBody'];
/** Free-form text and/or attachment send. */
export type SendTextMessageBody = Schemas['SendTextMessageBody'];
/** Send from a published rich template. */
export type SendTemplateMessageBody = Schemas['SendTemplateMessageBody'];
/** Send an authentication (OAuth) request from a published template. */
export type SendAuthenticationMessageBody = Schemas['SendAuthenticationMessageBody'];
/** Channel-native passthrough send. */
export type SendRawMessageBody = Schemas['SendRawMessageBody'];
/** Body for requesting an Apple Pay payment. */
export type RequestPaymentBody = Schemas['RequestPaymentBody'];


/** The Apple merchant session a payment request carries. */
export type ApplePayMerchantSession = RequestPaymentBody['merchantSession'];
/** The payment being requested — currency, total, and line items. */
export type ApplePayPaymentRequest = RequestPaymentBody['paymentRequest'];

/** Whether a typing indicator starts or ends. */
export type TypingState = 'start' | 'end';

/** Every typing state the spec declares. */
export const TYPING_STATES = ['start', 'end'] as const satisfies readonly TypingState[];
/** Result of a send. */
export type SendMessageSuccess = Schemas['SendMessageResult'];

/** Per-send value for a declared template variable. */
export type TemplateVariableValue = NonNullable<SendTemplateMessageBody['variables']>[string];

// ---------------------------------------------------------------------------
// Messaging invitations
// ---------------------------------------------------------------------------

/** A business-initiated messaging invitation. */
export type MessagingInvitation = Schemas['MessagingInvitation'];
/** Body for inviting a customer into a conversation. */
export type CreateMessagingInvitation = Schemas['CreateMessagingInvitationBody'];
/**
 * What creating an invitation returns — the invitation id and whether this was
 * an idempotent replay. Not a full {@link MessagingInvitation}: read that back
 * with `invitations.get(messageId)`.
 */
export type MessagingInvitationCreateResult = Schemas['MessagingInvitationCreateResult'];

/** A cursor-paginated page of messaging invitations. */
export type MessagingInvitationList = Schemas['MessagingInvitationList'];
/**
 * The stable reasons an invitation can be refused. These now arrive inside the
 * shared {@link ApiError} envelope rather than invitation-specific types.
 */
export type MessagingInvitationErrorCode = Extract<
  ApiErrorCode,
  | 'invalid_recipient'
  | 'invalid_target_name'
  | 'messaging_invitation_unavailable'
  | 'custom_branding_not_approved'
  | 'invalid_brand_logo'
>;

/** Lifecycle status of a messaging invitation. */
export type InvitationStatus = MessagingInvitation['status'];

/**
 * Every invitation status the spec declares.
 *
 * This revision dropped `submitting`, `provider_rejected` and `error`: a
 * submission that fails now raises an {@link ApiError} instead of being
 * recorded as an invitation, so a stored invitation has always reached Apple.
 */
export const INVITATION_STATUSES = [
  'submitted',
  'accepted',
  'declined',
] as const satisfies readonly InvitationStatus[];

/**
 * Invitation statuses that are terminal — no further transitions follow.
 *
 * `declined` is terminal only by convention: acceptance can still supersede a
 * decline, so treat it as the last word on intent, not on the invitation.
 */
export const TERMINAL_INVITATION_STATUSES = [
  'accepted',
  'declined',
] as const satisfies readonly InvitationStatus[];

/** True when an invitation has reached a terminal status. */
export function isTerminalInvitationStatus(status: InvitationStatus): boolean {
  return (TERMINAL_INVITATION_STATUSES as readonly InvitationStatus[]).includes(status);
}

/** How the conversation should be handled once the invitation is accepted. */
export type InvitationTargetStatus = MessagingInvitation['targetStatus'];

// ---------------------------------------------------------------------------
// Templates & rich assets
// ---------------------------------------------------------------------------

/** Summary row for a rich template. */
export type RichTemplateSummary = Schemas['RichTemplateSummary'];
/** Full rich template, including its definition. */
export type RichTemplateDetail = Schemas['RichTemplateDetail'];
/** The authored body of a rich template. */
export type RichTemplateDefinition = Schemas['RichTemplateDefinition'];
/** A page of rich templates. */
export type RichTemplateList = Schemas['RichTemplateList'];
/** Body for creating or editing a rich template. */
export type RichTemplateWriteBody = Schemas['RichTemplateWriteBody'];
/** Per-channel readiness of a template. */
export type RichChannelReadiness = Schemas['RichChannelReadiness'];
/** An uploaded rich-message asset. */
export type RichAssetItem = Schemas['RichAssetItem'];
/** A page of rich-message assets. */
export type RichAssetList = Schemas['RichAssetList'];

/** Publication state of a rich template. */
export type RichTemplateStatus = RichTemplateSummary['status'];

/** Every rich-template status the spec declares. */
export const RICH_TEMPLATE_STATUSES = [
  'draft',
  'published',
  'archived',
] as const satisfies readonly RichTemplateStatus[];

/** The kind of message a template produces. */
export type RichTemplateType = NonNullable<
  operations['listAdminRichTemplates']['parameters']['query']
>['templateType'];

/** Every template type the spec declares. */
export const RICH_TEMPLATE_TYPES = [
  'text',
  'quick_reply',
  'list_picker',
  'rich_link',
  'time_picker',
  'form',
  'imessage_app',
  'app_clip_rich_link',
  'authentication',
] as const;

/** Rich-message usage slot an asset can fill. */
export type RichAssetUsage = RichAssetItem['usage'];

/** Every rich-asset usage slot the spec declares. */
export const RICH_ASSET_USAGES = [
  'rich_image_200',
  'rich_icon_15',
] as const satisfies readonly RichAssetUsage[];

/** A stable rich-messaging reject reason code. */
export type RichReasonCode = RichReason['code'];

/**
 * Every rich-messaging reason code the spec declares.
 *
 * Scoped to template and asset authoring — the send-pipeline codes left this
 * enum when send errors moved to `issues`. Production has been observed
 * returning codes outside the declared set (`message_type_mismatch`,
 * `provider_rejected` with a `providerStatus`), so branch on the ones you
 * handle and treat anything else as a generic rejection.
 */
export const RICH_REASON_CODES = [
  'duplicate_template_name',
  'template_not_found',
  'template_not_published',
  'template_archived',
  'template_delete_forbidden',
  'invalid_template_definition',
  'undeclared_variable_reference',
  'unsatisfiable_variable_type',
  'block_type_unsupported',
  'missing_asset',
  'payload_limit_exceeded',
  'missing_variable_value',
  'invalid_variable_value',
  'asset_load_failed',
  'asset_format_unsupported',
  'asset_format_mismatch',
  'asset_too_large',
  'asset_invalid_dimensions',
  'asset_in_use',
] as const satisfies readonly RichReasonCode[];

// ---------------------------------------------------------------------------
// Media, channels, admin
// ---------------------------------------------------------------------------

/** Result of streaming a media asset to storage. */
export type MediaUploadSuccess = Schemas['MediaUploadResult'];
/** A short-lived signed read URL for an attachment. */
export type MediaAccessUrlSuccess = Schemas['MediaAccessUrlResult'];
/** An active channel configured for the org. */
export type Channel = Schemas['Channel'];
/** A page of active channels for the org. */
export type ChannelListResponse = Schemas['ChannelList'];
/** Organization-level settings. */
export type OrganizationSettings = Schemas['OrganizationSettings'];

/** The channel platform a conversation is carried over. */
export type ChannelPlatform = Conversation['channel'];

/** A platform the channel registry recognizes. */
export type ChannelListPlatform = Channel['platform'];

/**
 * Every platform the channel registry declares.
 *
 * This revision narrowed the registry to AMB alone. The wider list this
 * package used to export described platforms the spec no longer admits, so
 * code switching on it was branching on values the API cannot return.
 */
export const CHANNEL_PLATFORMS = ['amb'] as const satisfies readonly ChannelListPlatform[];

/**
 * How a conversation is being handled.
 *
 * `bot` and `agent_requested` both route to bot integrations; `agent_requested`
 * records that a handover has been asked for but not yet taken up. This single
 * field replaced the old `status` + `agentStatus` pair.
 */
export type ConversationStatus = Conversation['status'];

/** Every conversation status the spec declares. */
export const CONVERSATION_STATUSES = [
  'bot',
  'agent_requested',
  'agent',
  'closed',
] as const satisfies readonly ConversationStatus[];

/** The statuses a caller may set directly. `agent_requested` is reachable only
 * through `conversations.requestAgent()`, never by assignment. */
export const SETTABLE_CONVERSATION_STATUSES = [
  'bot',
  'agent',
  'closed',
] as const satisfies readonly ConversationStatus[];

/**
 * True while 1440 still routes the conversation to bot integrations — `bot`
 * and `agent_requested`.
 *
 * **Do not use this to decide whether to send an automatic reply.** It is true
 * for `agent_requested`, which is a customer or operator asking for a person;
 * answering automatically there is the one outcome a handover feature must
 * avoid. Requesting an agent deliberately does not stop delivery, so that
 * decision belongs to your own gate, which should treat both
 * `agent_requested` and `agent` as "a human has this".
 *
 * This answers "will 1440 keep delivering to my integration", nothing more.
 */
export function isBotHandled(status: ConversationStatus): boolean {
  return status === 'bot' || status === 'agent_requested';
}

// ---------------------------------------------------------------------------
// Webhook events
// ---------------------------------------------------------------------------

/** `message.received` — a customer sent an inbound message. */
export type WebhookMessageReceivedEvent = Schemas['WebhookMessageReceivedEvent'];
/** `messaging_invitation.updated` — an invitation changed status. */
export type WebhookMessagingInvitationUpdatedEvent =
  Schemas['WebhookMessagingInvitationUpdatedEvent'];

/** Any webhook event the platform delivers, discriminated by `type`. */
export type WebhookEvent = WebhookMessageReceivedEvent | WebhookMessagingInvitationUpdatedEvent;

/** The `type` discriminator of a delivered webhook event. */
export type WebhookEventType = WebhookEvent['type'];

/** Narrow a {@link WebhookEvent} to one `type`. */
export type WebhookEventOfType<T extends WebhookEventType> = Extract<WebhookEvent, { type: T }>;

/** Map of event type to its event shape — handy for handler maps. */
export interface WebhookEventMap {
  'message.received': WebhookMessageReceivedEvent;
  'messaging_invitation.updated': WebhookMessagingInvitationUpdatedEvent;
}

/** The invitation transition carried by a `messaging_invitation.updated` event. */
export type InvitationTransition = WebhookMessagingInvitationUpdatedEvent['messagingInvitation'];

/**
 * The inbound message carried by a `message.received` event.
 *
 * One shape now, rather than a visible/redacted union: when `redacted` is true
 * `content` is `null` and the attachments still resolve, so check `redacted`
 * (or simply test `content`) instead of narrowing the message type.
 */
export type InboundMessage = Schemas['WebhookInboundMessage'];

/** An attachment on an inbound message. */
export type InboundAttachment = NonNullable<InboundMessage['attachments']>[number];

/**
 * Inbound message content, discriminated by `kind`.
 *
 * A proper tagged union, so `content.kind === 'text'` narrows on its own.
 */
export type InboundContent = Schemas['InboundMessageContent'];

/** The `kind` tag on inbound content. */
export type InboundContentKind = NonNullable<InboundContent>['kind'];

/** Narrow inbound content to one `kind`. */
export type InboundContentOfKind<K extends InboundContentKind> = Extract<
  NonNullable<InboundContent>,
  { kind: K }
>;

// Each inbound content variant is a named schema in this spec revision, so
// they can be referenced directly rather than pulled out of the union.

/** Inbound plain text. */
export type InboundText = Schemas['InboundMessageContentText'];
/** The customer opted out. */
export type InboundOptOut = Schemas['InboundMessageContentOptOut'];
/** A tapped quick reply. */
export type InboundQuickReplyResponse = Schemas['InboundMessageContentAmbQuickReplyResponse'];
/** A list-picker selection. */
export type InboundListPickerResponse = Schemas['InboundMessageContentAmbListPickerResponse'];
/** A chosen time slot. */
export type InboundTimePickerResponse = Schemas['InboundMessageContentAmbTimePickerResponse'];
/** A submitted form. */
export type InboundFormResponse = Schemas['InboundMessageContentAmbFormResponse'];
/** The outcome of an authentication (OAuth) request. */
export type InboundAuthenticationResponse =
  Schemas['InboundMessageContentAmbAuthenticationResponse'];
/** A reply from a custom iMessage app. */
export type InboundImessageAppResponse = Schemas['InboundMessageContentAmbImessageAppResponse'];
/** An accepted messaging invitation. */
export type InboundInvitationResponse = Schemas['InboundMessageContentAmbInvitationResponse'];
/** An interactive reply the platform could not classify. */
export type InboundUnrecognizedInteractiveResponse =
  Schemas['InboundMessageContentAmbUnrecognizedInteractiveResponse'];
/** The customer's response to an Apple Pay request. */
export type InboundPaymentResponse = Schemas['InboundMessageContentAmbPaymentResponse'];

/** Stored outbound Apple Pay content. */
export type OutboundPayment = Schemas['OutboundMessageContentAmbPayment'];

/** Stored outbound content, discriminated by `kind`. */
export type OutboundContent = Schemas['OutboundMessageContent'];
/** Narrow outbound content to one `kind`. */
export type OutboundContentOfKind<K extends NonNullable<OutboundContent>['kind']> = Extract<
  NonNullable<OutboundContent>,
  { kind: K }
>;

/** Channel-native content accepted by the raw send route. */
export type RawContent = Schemas['RawMessageContent'];
/** Narrow raw content to one `kind`. */
export type RawContentOfKind<K extends NonNullable<RawContent>['kind']> = Extract<
  NonNullable<RawContent>,
  { kind: K }
>;

/** Every inbound content kind the spec declares. */
export const INBOUND_CONTENT_KINDS = [
  'text',
  'opt_out',
  'amb.quick_reply_response',
  'amb.list_picker_response',
  'amb.time_picker_response',
  'amb.form_response',
  'amb.authentication_response',
  'amb.imessage_app_response',
  'amb.invitation_response',
  'amb.unrecognized_interactive_response',
  'amb.payment_response',
] as const;

/** The kinds that represent a customer answering a rich message. */
export const INTERACTIVE_CONTENT_KINDS = [
  'amb.quick_reply_response',
  'amb.list_picker_response',
  'amb.time_picker_response',
  'amb.form_response',
  'amb.authentication_response',
  'amb.imessage_app_response',
  'amb.invitation_response',
  'amb.unrecognized_interactive_response',
] as const;

/**
 * A rich-messaging capability the customer's device has advertised.
 *
 * Carried on `message.received` as `capabilityList`. Sending a rich message a
 * device has not advertised support for is rejected, so this is the signal to
 * check before choosing a template.
 */
export type DeviceCapability = NonNullable<WebhookMessageReceivedEvent['capabilityList']>[number];

/** Every device capability the spec declares. */
export const DEVICE_CAPABILITIES = [
  'QUICK',
  'LIST',
  'TIME',
  'AUTH',
  'AUTH2',
  'FORM',
] as const satisfies readonly DeviceCapability[];

/** A permission an integration's credential can carry. */
export type PermissionKey = OrganizationAccess['permissionKeys'][number];

/**
 * Every permission the spec declares.
 *
 * `RequestPayments` arrived with the Apple Pay route; a grant missing it gets a
 * 403 from `messaging.requestPayment`.
 */
export const PERMISSION_KEYS = [
  'ViewOrganization',
  'ManageOrganization',
  'ViewMembers',
  'ManageMembers',
  'ViewChannels',
  'ManageChannels',
  'SendMessagingInvitations',
  'SendMessages',
  'ViewMessages',
  'ViewConversations',
  'ManageConversations',
  'ViewTemplates',
  'ManageTemplates',
  'ViewCustomers',
  'ManageCustomers',
  'ViewAudit',
  'ViewPermissionSets',
  'CreatePermissionSets',
  'DeletePermissionSets',
  'ViewIntegrations',
  'ManageIntegrations',
  'ManagePermissions',
  'ViewSensitiveResponses',
  'SendRawChannelPayloads',
  'RequestPayments',
  'RequestAgent',
] as const satisfies readonly PermissionKey[];

/** Outcome of an authentication (OAuth) request. */
export type AuthenticationStatus = 'success' | 'failure' | 'cancel' | 'unknown';

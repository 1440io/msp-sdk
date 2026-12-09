import type {
  CreateMessagingInvitation,
  InvitationStatus,
  MessagingInvitation,
  MessagingInvitationCreateResult,
  MessagingInvitationList,
} from '@1440io/msp-types';
import { Paginator } from '../pagination.js';
import { Resource, type RequestOverrides } from './base.js';

export interface ListInvitationsParams extends RequestOverrides {
  /** Page size, 1–100. Default 25. */
  limit?: number;
  /** Cursor from a previous page's `nextCursor`. */
  cursor?: string;
  /** Only invitations in this status. */
  status?: InvitationStatus;
}

export interface CreateInvitationParams extends RequestOverrides {
  /** E.164 phone number of the customer to invite. */
  phoneNumber: string;
  /** Channel to invite over. Defaults to `amb`. */
  channel?: 'amb';
  /** Only `connect` is defined today. Defaults to `connect`. */
  purpose?: 'connect';
  /**
   * Idempotency key. Replaying it returns the original invitation rather than
   * inviting the customer twice. Generated when omitted.
   */
  requestMessageId?: string;
  /** Your own reference, echoed back on the invitation and its webhook. */
  callerReference?: string | null;
  /** Whether the resulting conversation starts on a bot or a live agent. */
  /**
   * How the conversation should be handled once the invitation is accepted:
   * `bot` to route to bot integrations, `agent` to hand it to a person.
   * Omit, or pass null, to leave it unset.
   *
   * Replaces the old `targetAgentStatus`, which the server now rejects with
   * `400 Unrecognized key`.
   */
  targetStatus?: 'bot' | 'agent' | null;
  /** Customer first name to seed the conversation with. */
  targetFirstName?: string;
  /** Customer last name to seed the conversation with. */
  targetLastName?: string;
  /** Brand name and logo shown to the customer in the invitation. */
  branding?: CreateMessagingInvitation['branding'];
}

/**
 * Messaging invitations — reaching a customer first.
 *
 * Creation is asynchronous: a stored invitation starts at `submitted` and
 * settles on `accepted` or `declined`. A submission Apple refuses raises an
 * error instead of being stored, so there is no failed-invitation status to
 * poll for. Watch the `messaging_invitation.updated` webhook where you can.
 *
 * Note the paths: invitations are created under `/messaging/invitation`
 * (singular) but read from `/messaging-invitations` at the top level.
 */
export class InvitationsResource extends Resource {
  /** List invitations, newest first. */
  list(params: ListInvitationsParams = {}): Paginator<MessagingInvitation, MessagingInvitationList> {
    const fetchPage = (cursor?: string) =>
      this.http.request<MessagingInvitationList>({
        method: 'GET',
        path: '/api/v0/messaging-invitations',
        query: { limit: params.limit, cursor: cursor ?? params.cursor, status: params.status },
        headers: params.headers,
        signal: params.signal,
        timeoutMs: params.timeoutMs,
      });

    return new Paginator({
      first: fetchPage(),
      fetchNext: (cursor) => fetchPage(cursor),
      getItems: (page) => page.items,
      getCursor: (page) => page.nextCursor,
    });
  }

  /**
   * Invite a customer into a conversation by phone number.
   *
   * Returns `{ messagingInvitationId, duplicate }` rather than the invitation
   * itself — pass the id to {@link get} to read the status. `duplicate: true`
   * means this replayed a persisted invitation, not that the customer accepted
   * anything.
   *
   * Acceptance is asynchronous: watch `messaging_invitation.updated`, or poll
   * {@link get} until {@link isTerminalInvitationStatus}.
   */
  async create(params: CreateInvitationParams): Promise<MessagingInvitationCreateResult> {
    const { signal, timeoutMs, headers, requestMessageId, ...rest } = params;
    return this.http.request<MessagingInvitationCreateResult>({
      method: 'POST',
      path: '/api/v0/messaging/invitation',
      body: {
        channel: 'amb',
        purpose: 'connect',
        requestMessageId: requestMessageId ?? crypto.randomUUID(),
        ...rest,
      },
      idempotent: true, // requestMessageId makes a retry safe.
      headers,
      signal,
      timeoutMs,
    });
  }

  /** Get one invitation by id. */
  async get(
    messagingInvitationId: string,
    options: RequestOverrides = {},
  ): Promise<MessagingInvitation> {
    return this.http.request<MessagingInvitation>({
      method: 'GET',
      path: `/api/v0/messaging-invitations/${encodeURIComponent(messagingInvitationId)}`,
      headers: options.headers,
      signal: options.signal,
      timeoutMs: options.timeoutMs,
    });
  }
}

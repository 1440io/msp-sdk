import type {
  Conversation,
  ConversationListResponse,
  ConversationMessage,
  ConversationMessageListResponse,
  ConversationStatus,
  UpdateConversationBody,
} from '@1440io/msp-types';
import { Paginator } from '../pagination.js';
import { Resource, type RequestOverrides } from './base.js';

export interface ListConversationsParams extends RequestOverrides {
  /** Page size, 1–100. Default 25. */
  limit?: number;
  /** Cursor from a previous page's `nextCursor`. */
  cursor?: string;
  /** Only conversations in this handling status. */
  status?: ConversationStatus;
  /** Filter by customer opt-out. Omit to include both. */
  optedOut?: boolean;
}

export interface ListMessagesParams extends RequestOverrides {
  /** Page size, 1–100. Default 25. */
  limit?: number;
  /** Cursor from a previous page's `nextCursor`. */
  cursor?: string;
}

/** Conversations and their message history. */
export class ConversationsResource extends Resource {
  /**
   * List conversations, newest activity first.
   *
   * Returns a {@link Paginator}: await it for the first page, or `for await`
   * over it to walk every conversation across pages. A conversation that
   * receives a message mid-walk moves to the front without appearing twice.
   */
  list(params: ListConversationsParams = {}): Paginator<Conversation, ConversationListResponse> {
    const fetchPage = (cursor?: string) =>
      this.http.request<ConversationListResponse>({
        method: 'GET',
        path: '/api/v0/conversations',
        query: {
          limit: params.limit,
          cursor: cursor ?? params.cursor,
          status: params.status,
          optedOut: params.optedOut,
        },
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
   * Get one conversation.
   *
   * This returns the conversation alone. Message history has its own route —
   * see {@link ConversationsResource.messages}.
   */
  async get(conversationId: string, options: RequestOverrides = {}): Promise<Conversation> {
    return this.http.request<Conversation>({
      method: 'GET',
      path: `/api/v0/conversations/${encodeURIComponent(conversationId)}`,
      headers: options.headers,
      signal: options.signal,
      timeoutMs: options.timeoutMs,
    });
  }

  /**
   * List a conversation's messages, **newest first**.
   *
   * That is the opposite of how a transcript reads, so reverse a page before
   * rendering it. Each message is discriminated on `direction`; narrow with
   * `isInboundMessage` from `@1440io/msp-types` rather than inspecting `actor`.
   *
   * Content here is the stored, flat form. It cannot be handed back to
   * `messaging.sendRaw()` as-is — the interactive kinds nest their payload
   * under `data` when sent and arrive flattened when read.
   */
  messages(
    conversationId: string,
    params: ListMessagesParams = {},
  ): Paginator<ConversationMessage, ConversationMessageListResponse> {
    const fetchPage = (cursor?: string) =>
      this.http.request<ConversationMessageListResponse>({
        method: 'GET',
        path: `/api/v0/conversations/${encodeURIComponent(conversationId)}/messages`,
        query: { limit: params.limit, cursor: cursor ?? params.cursor },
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
   * Update a conversation's customer name, its handling status, or both.
   *
   * Answers `204` with no body — there is nothing to read back. Call
   * {@link ConversationsResource.get} if you need the updated record.
   *
   * `status` accepts `bot`, `agent` and `closed` only. `agent_requested` is
   * reachable solely through {@link ConversationsResource.requestAgent}; the
   * server rejects it here with a `400`.
   */
  async update(
    conversationId: string,
    changes: UpdateConversationBody,
    options: RequestOverrides = {},
  ): Promise<void> {
    await this.http.request<void>({
      method: 'PATCH',
      path: `/api/v0/conversations/${encodeURIComponent(conversationId)}`,
      body: changes,
      idempotent: true,
      headers: options.headers,
      signal: options.signal,
      timeoutMs: options.timeoutMs,
    });
  }

  /**
   * Replace the customer name stored on a conversation. Pass `null` to clear
   * a field.
   *
   * @deprecated Use {@link ConversationsResource.update}, which can also set
   * the handling status.
   */
  async updateName(
    conversationId: string,
    name: { firstName: string | null; lastName: string | null },
    options: RequestOverrides = {},
  ): Promise<void> {
    await this.update(conversationId, name, options);
  }

  /**
   * Ask for a human agent on this conversation, moving it to
   * `agent_requested`.
   *
   * Requires the `RequestAgent` permission, and answers `204` with no body.
   * A conversation already at `agent` is left unchanged, and still answers
   * `204`.
   *
   * **This does not stop webhook delivery.** The spec is explicit: requesting
   * an agent does not pause incoming messages, and your routing settings still
   * apply. Whatever decides to auto-reply has to treat `agent_requested` and
   * `agent` alike as "a person has this" — the platform will keep handing you
   * messages either way.
   */
  async requestAgent(conversationId: string, options: RequestOverrides = {}): Promise<void> {
    await this.http.request<void>({
      method: 'POST',
      path: `/api/v0/conversations/${encodeURIComponent(conversationId)}/request-agent`,
      idempotent: true,
      headers: options.headers,
      signal: options.signal,
      timeoutMs: options.timeoutMs,
    });
  }
}

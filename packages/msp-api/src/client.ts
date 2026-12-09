import type { AccessToken, TokenProvider } from './auth.js';
import { CallbackTokenProvider, StaticTokenProvider } from './auth.js';
import { MspConfigError } from './errors.js';
import { HttpClient, type FetchLike, type RequestHook, type ResponseHook, type RetryOptions } from './http.js';
import { AdminResource } from './resources/admin.js';
import { AccessResource } from './resources/access.js';
import { ChannelsResource } from './resources/channels.js';
import { ConversationsResource } from './resources/conversations.js';
import { InvitationsResource } from './resources/invitations.js';
import { MediaResource } from './resources/media.js';
import { MessagingResource } from './resources/messaging.js';
import { TemplatesResource } from './resources/templates.js';

/** The 1440 production host. */
export const DEFAULT_BASE_URL = 'https://1440.cloud';

export interface MspClientOptions {
  /**
   * A long-lived integration API key (`msp_…`), sent as the bearer on every
   * request.
   *
   * There is no token exchange any more: the key authenticates directly, and
   * `organizationId` says which organization it acts in.
   *
   * Server-side only — an API key must never reach a browser.
   */
  apiKey?: string;
  /**
   * The organization this client acts in, sent as `x-organization-id`.
   *
   * Required: the API rejects a request without it, whatever the credential.
   * One client speaks for one organization — construct a second client to
   * reach another, rather than overriding the header per call.
   */
  organizationId?: string;
  /**
   * A pre-minted bearer credential, for callers managing lifetime themselves.
   * Mutually exclusive with `apiKey`.
   */
  token?: string | AccessToken;
  /**
   * A function returning an access JWT, called whenever the cached one is
   * missing or near expiry. Return an {@link AccessToken} to have the result
   * cached until `expiresAt`. Mutually exclusive with `apiKey` and `token`.
   */
  getToken?: (options: { signal?: AbortSignal }) => Promise<string | AccessToken>;
  /** API host. Defaults to {@link DEFAULT_BASE_URL}. */
  baseUrl?: string;
  /** Per-request timeout in ms. Default 30000 (uploads default to 120000). */
  timeoutMs?: number;
  /** Retry policy for GETs and idempotent writes. */
  retry?: RetryOptions;
  /**
   * Refresh a caller-supplied credential this many ms before it expires.
   * Default 60000. Unused with `apiKey`, which never expires.
   */
  refreshSkewMs?: number;
  /** Headers merged into every request. Per-call headers win. */
  headers?: Record<string, string>;
  /** Value sent as `user-agent`. */
  userAgent?: string;
  /** Custom fetch implementation — useful for proxies, mocks, and tests. */
  fetch?: FetchLike;
  /** Called before each attempt, including retries. */
  onRequest?: RequestHook;
  /** Called after each response, including ones that will be retried. */
  onResponse?: ResponseHook;
}

/**
 * Client for the 1440 Apple Messages for Business MSP API.
 *
 * ```ts
 * const client = new MspClient({
 *   apiKey: process.env.MSP_API_KEY!,
 *   organizationId: process.env.MSP_ORGANIZATION_ID!,
 * });
 *
 * for await (const conversation of client.conversations.list({ status: 'bot' })) {
 *   await client.messaging.sendText({
 *     conversationId: conversation.id,
 *     body: 'Thanks for reaching out — an agent is on the way.',
 *   });
 * }
 * ```
 */
export class MspClient {
  /** What this credential may do in the organization it is scoped to. */
  readonly access: AccessResource;
  /** Conversations and their message windows. */
  readonly conversations: ConversationsResource;
  /** Outbound messaging. */
  readonly messaging: MessagingResource;
  /** Messaging invitations — reaching a customer first. */
  readonly invitations: InvitationsResource;
  /** Published rich templates. */
  readonly templates: TemplatesResource;
  /** Media attachments. */
  readonly media: MediaResource;
  /** Active channels. */
  readonly channels: ChannelsResource;
  /** Business-admin routes. */
  readonly admin: AdminResource;

  readonly #http: HttpClient;
  readonly #tokenProvider: TokenProvider;

  constructor(options: MspClientOptions = {}) {
    if (!options.organizationId) {
      throw new MspConfigError(
        'Provide `organizationId` — every request carries it as `x-organization-id`, and the API rejects calls without it',
      );
    }
    const credentials = [options.apiKey, options.token, options.getToken].filter(Boolean);
    if (credentials.length === 0) {
      throw new MspConfigError(
        'Provide one of `apiKey`, `token`, or `getToken` to authenticate the client',
      );
    }
    if (credentials.length > 1) {
      throw new MspConfigError(
        'Provide exactly one of `apiKey`, `token`, or `getToken` — they are mutually exclusive',
      );
    }

    this.#http = new HttpClient({
      baseUrl: options.baseUrl ?? DEFAULT_BASE_URL,
      organizationId: options.organizationId,
      fetch: options.fetch,
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.retry ? { retry: options.retry } : {}),
      ...(options.headers ? { headers: options.headers } : {}),
      ...(options.userAgent ? { userAgent: options.userAgent } : {}),
      onRequest: options.onRequest,
      onResponse: options.onResponse,
    });

    this.access = new AccessResource(this.#http);

    const skew = options.refreshSkewMs ?? 60_000;
    if (options.apiKey) {
      // The key is the bearer now — nothing to mint, cache or refresh.
      this.#tokenProvider = new StaticTokenProvider(options.apiKey);
    } else if (options.getToken) {
      this.#tokenProvider = new CallbackTokenProvider(options.getToken, { refreshSkewMs: skew });
    } else if (typeof options.token === 'string') {
      this.#tokenProvider = new StaticTokenProvider(options.token);
    } else {
      const supplied = options.token as AccessToken;
      this.#tokenProvider = new CallbackTokenProvider(async () => supplied, {
        refreshSkewMs: skew,
      });
    }
    this.#http.setTokenProvider(this.#tokenProvider);

    this.conversations = new ConversationsResource(this.#http);
    this.messaging = new MessagingResource(this.#http);
    this.invitations = new InvitationsResource(this.#http);
    this.templates = new TemplatesResource(this.#http);
    this.media = new MediaResource(this.#http);
    this.channels = new ChannelsResource(this.#http);
    this.admin = new AdminResource(this.#http);
  }

  /**
   * Build a client from the environment: `MSP_API_KEY` (or `MSP_TOKEN`) and an
   * optional `MSP_BASE_URL`. Explicit options win over the environment.
   */
  static fromEnv(options: Omit<MspClientOptions, 'apiKey' | 'token'> = {}): MspClient {
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
      ?.env;
    const apiKey = env?.['MSP_API_KEY'];
    const token = env?.['MSP_TOKEN'];
    const baseUrl = options.baseUrl ?? env?.['MSP_BASE_URL'];
    const organizationId = options.organizationId ?? env?.['MSP_ORGANIZATION_ID'];

    if (!apiKey && !token) {
      throw new MspConfigError('Set MSP_API_KEY (or MSP_TOKEN) to build a client from the environment');
    }
    if (!organizationId) {
      throw new MspConfigError('Set MSP_ORGANIZATION_ID — it is sent as `x-organization-id` on every request');
    }
    return new MspClient({
      ...options,
      organizationId,
      ...(baseUrl ? { baseUrl } : {}),
      ...(apiKey ? { apiKey } : { token: token! }),
    });
  }

  /** The organization every request is scoped to. */
  get organizationId(): string {
    return this.#http.organizationId!;
  }

  /** The host every request is sent to. */
  get baseUrl(): string {
    return this.#http.baseUrl;
  }

  /**
   * Discard any cached credential so the next request fetches a fresh one.
   *
   * A no-op with `apiKey`, which is sent as-is. Useful only alongside
   * `getToken`.
   */
  invalidateToken(): void {
    this.#tokenProvider.invalidate();
  }

  /** The bearer credential the next request would send. */
  async getAccessToken(options: { signal?: AbortSignal } = {}): Promise<string> {
    return this.#tokenProvider.getToken(options);
  }
}

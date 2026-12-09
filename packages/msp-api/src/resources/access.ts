import type { OrganizationAccess, PermissionKey } from '@1440io/msp-types';
import { Resource, type RequestOverrides } from './base.js';

/**
 * What this credential may do in the organization it is scoped to.
 *
 * This replaced the integration token exchange. There is no JWT to mint: the
 * API key is the bearer, and `x-organization-id` says which organization it
 * acts in. Call this to check a key before relying on it — a missing
 * permission otherwise surfaces as a `403` from whichever route needed it.
 */
export class AccessResource extends Resource {
  /** Read the access level and permissions held in the current organization. */
  async get(options: RequestOverrides = {}): Promise<OrganizationAccess> {
    return this.http.request<OrganizationAccess>({
      method: 'GET',
      path: '/api/v0/access',
      headers: options.headers,
      signal: options.signal,
      timeoutMs: options.timeoutMs,
    });
  }

  /**
   * True when the credential carries every permission listed.
   *
   * Costs one request. Prefer it to catching a `403` only where acting without
   * the permission would be destructive or hard to undo — for an ordinary call
   * the `403` is both cheaper and more accurate, since permissions can change
   * between this check and the request it guards.
   */
  async has(
    permissions: readonly PermissionKey[],
    options: RequestOverrides = {},
  ): Promise<boolean> {
    const { permissionKeys } = await this.get(options);
    const held = new Set<string>(permissionKeys);
    return permissions.every((permission) => held.has(permission));
  }
}

import { expect, it } from 'vitest';
import { MspClient } from '@1440io/msp-api';
import { PERMISSION_KEYS } from '@1440io/msp-types';
import { describeApi } from '../gates.ts';
import { env } from '../env.ts';
import { testClient } from '../client.ts';
import { assertMatchesSchema } from '../schema.ts';

describeApi('access: credential scope', () => {
  it('reports the tier and permissions for the scoped organization', async () => {
    const client = testClient();

    const access = await client.access.get();

    assertMatchesSchema('OrganizationAccess', access);
    expect(['member', 'admin']).toContain(access.tier);
    console.log(
      `   tier=${access.tier} permissions=${access.permissionKeys.length} org=${env.organizationId}`,
    );
  });

  it('returns only permissions the package knows about', async () => {
    const client = testClient();

    const { permissionKeys } = await client.access.get();

    // A permission the SDK has never heard of means the vocabulary is stale.
    const unknown = permissionKeys.filter(
      (key) => !(PERMISSION_KEYS as readonly string[]).includes(key),
    );
    expect(unknown, `undeclared permissions: ${unknown.join(', ')}`).toEqual([]);
  });

  it('answers permission questions without throwing', async () => {
    const client = testClient();

    const { permissionKeys } = await client.access.get();
    const held = permissionKeys[0];

    if (held) await expect(client.access.has([held])).resolves.toBe(true);
    // Holding literally every permission would be unusual, but assert against
    // what this key actually has rather than guessing.
    await expect(client.access.has([...PERMISSION_KEYS])).resolves.toBe(
      permissionKeys.length === PERMISSION_KEYS.length,
    );
  });

  it('rejects a request with no organization header', async () => {
    const client = testClient();

    // The header is what scopes a credential; without it the API cannot tell
    // which organization is meant, and says so rather than guessing.
    await expect(client.access.get({ headers: { 'x-organization-id': '' } })).rejects.toMatchObject(
      { status: 400 },
    );
  });

  it('rejects a bogus bearer token with 401', async () => {
    const rogue = new MspClient({
      token: 'not-a-key',
      organizationId: env.organizationId!,
      baseUrl: env.baseUrl,
    });

    await expect(rogue.channels.list()).rejects.toMatchObject({ status: 401 });
  });

  it('drives a real request with the API key alone — no exchange', async () => {
    // A cold client proves the key authenticates directly, not from a cache.
    const cold = new MspClient({
      apiKey: env.apiKey!,
      organizationId: env.organizationId!,
      baseUrl: env.baseUrl,
    });

    const channels = await cold.channels.list();

    expect(Array.isArray(channels)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { MspClient, MspConfigError, DEFAULT_BASE_URL } from '../src/index.js';
import { stubFetch } from './helpers.js';

const ORG = '0190f3f0-0000-7000-8000-0000000000aa';

/** A credential source that counts how often it is asked for a fresh token. */
function minter(lifetimeMs: number) {
  const state = { minted: 0 };
  return {
    state,
    getToken: async () => {
      state.minted += 1;
      return {
        token: `jwt-${state.minted}`,
        expiresAt: new Date(Date.now() + lifetimeMs).toISOString(),
      };
    },
  };
}

describe('MspClient construction', () => {
  it('requires exactly one credential', () => {
    expect(() => new MspClient({ organizationId: ORG })).toThrow(MspConfigError);
    expect(() => new MspClient({ organizationId: ORG, apiKey: 'msp_x', token: 'jwt' })).toThrow(
      MspConfigError,
    );
  });

  it('requires an organization, since every request carries one', () => {
    expect(() => new MspClient({ token: 'jwt' })).toThrow(MspConfigError);
    expect(() => new MspClient({ token: 'jwt' })).toThrow(/organizationId/);
  });

  it('defaults to the production host and trims a trailing slash', () => {
    expect(new MspClient({ token: 'jwt', organizationId: ORG }).baseUrl).toBe(DEFAULT_BASE_URL);
    expect(
      new MspClient({ token: 'jwt', organizationId: ORG, baseUrl: 'https://staging.1440.cloud/' })
        .baseUrl,
    ).toBe('https://staging.1440.cloud');
  });

  it('exposes the organization it speaks for', () => {
    expect(new MspClient({ token: 'jwt', organizationId: ORG }).organizationId).toBe(ORG);
  });
});

describe('authentication', () => {
  it('sends the API key itself as the bearer, with no exchange', async () => {
    const { fetch, requests } = stubFetch([{ body: { items: [] } }, { body: { items: [] } }]);
    const client = new MspClient({ apiKey: 'msp_secret', organizationId: ORG, fetch });

    await client.channels.list();
    await client.channels.list();

    // Two calls, two requests: nothing is minted in between.
    expect(requests).toHaveLength(2);
    expect(requests.some((r) => r.url.includes('/auth/'))).toBe(false);
    expect(requests[0]!.headers['authorization']).toBe('Bearer msp_secret');
    expect(requests[1]!.headers['authorization']).toBe('Bearer msp_secret');
  });

  it('scopes every request to the organization', async () => {
    const { fetch, requests } = stubFetch([{ body: { items: [] } }]);
    const client = new MspClient({ apiKey: 'msp_secret', organizationId: ORG, fetch });

    await client.channels.list();

    expect(requests[0]!.headers['x-organization-id']).toBe(ORG);
  });

  it('lets a per-call header override the organization', async () => {
    const { fetch, requests } = stubFetch([{ body: { items: [] } }]);
    const client = new MspClient({ apiKey: 'msp_secret', organizationId: ORG, fetch });

    await client.channels.list({ headers: { 'x-organization-id': 'other-org' } });

    expect(requests[0]!.headers['x-organization-id']).toBe('other-org');
  });

  it('caches a callback credential until it nears expiry', async () => {
    const { fetch, requests } = stubFetch([{ body: { items: [] } }, { body: { items: [] } }]);
    const { state, getToken } = minter(900_000);
    const client = new MspClient({ organizationId: ORG, fetch, getToken });

    await client.channels.list();
    await client.channels.list();

    expect(state.minted).toBe(1);
    expect(requests[1]!.headers['authorization']).toBe('Bearer jwt-1');
  });

  it('re-mints a callback credential inside the refresh skew', async () => {
    const { fetch, requests } = stubFetch([{ body: { items: [] } }, { body: { items: [] } }]);
    // Expires inside the default 60s skew, so it is never reused.
    const { state, getToken } = minter(10_000);
    const client = new MspClient({ organizationId: ORG, fetch, getToken });

    await client.channels.list();
    await client.channels.list();

    expect(state.minted).toBe(2);
    expect(requests[1]!.headers['authorization']).toBe('Bearer jwt-2');
  });

  it('re-mints once and retries after a 401', async () => {
    const { fetch, requests } = stubFetch([
      { status: 401, body: { message: 'Unauthorized' } },
      { body: { items: [{ id: 'c1', platform: 'amb', externalId: 'urn:mbid:x' }] } },
    ]);
    const { getToken } = minter(900_000);
    const client = new MspClient({ organizationId: ORG, fetch, getToken });

    const channels = await client.channels.list();

    expect(channels).toHaveLength(1);
    expect(requests[1]!.headers['authorization']).toBe('Bearer jwt-2');
  });

  it('does not loop when the re-minted credential is rejected too', async () => {
    const { fetch } = stubFetch([
      { status: 401, body: { message: 'Unauthorized' } },
      { status: 401, body: { message: 'Unauthorized' } },
    ]);
    const { getToken } = minter(900_000);
    const client = new MspClient({ organizationId: ORG, fetch, getToken });

    await expect(client.channels.list()).rejects.toMatchObject({ status: 401 });
  });

  it('sends a static token as given', async () => {
    const { fetch, requests } = stubFetch([{ body: { items: [] } }]);
    const client = new MspClient({ token: 'preminted', organizationId: ORG, fetch });

    await client.channels.list();

    expect(requests).toHaveLength(1);
    expect(requests[0]!.headers['authorization']).toBe('Bearer preminted');
  });
});

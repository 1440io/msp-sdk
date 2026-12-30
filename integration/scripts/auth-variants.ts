/** Narrow down what Apple's gateway rejects in an amb.authentication request. */
import { readFileSync } from 'node:fs';
import { MspClient, isMspApiError, uuidv7 } from '@1440io/msp-api';
import { env } from '../env.ts';

const logo = readFileSync(process.env['BRAND_LOGO']!).toString('base64');
const client = new MspClient({ apiKey: env.apiKey!, baseUrl: env.baseUrl });
const oauth = (over: Record<string, unknown> = {}) => ({
  responseType: 'code', scope: ['openid', 'profile', 'email'],
  redirectURI: 'https://msp.1440.co/functions/v1/amb-auth-callback',
  state: `auth-${Date.now()}`, ...over,
});

const variants: { label: string; content: unknown }[] = [
  { label: 'minimal — no images, no bubbles',
    content: { kind: 'amb.authentication', data: { authenticate: { oauth2: oauth() } } } },
  { label: 'bubbles, no images',
    content: { kind: 'amb.authentication', data: { authenticate: { oauth2: oauth() } },
      receivedMessage: { title: 'Sign in to continue', style: 'icon' },
      replyMessage: { title: 'Signed in', style: 'icon' } } },
  { label: 'images + imageIdentifier (brand logo)',
    content: { kind: 'amb.authentication',
      data: { authenticate: { oauth2: oauth() }, images: [{ identifier: 'brand-logo', data: logo, description: 'Brand logo' }] },
      receivedMessage: { title: 'Sign in to continue', style: 'icon', imageIdentifier: 'brand-logo' },
      replyMessage: { title: 'Signed in', style: 'icon', imageIdentifier: 'brand-logo' } } },
  { label: 'scope openid only',
    content: { kind: 'amb.authentication', data: { authenticate: { oauth2: oauth({ scope: ['openid'] }) } } } },
];

for (const v of variants) {
  try {
    const r = await client.messaging.sendRaw({
      conversationId: env.conversationId!, requestMessageId: uuidv7(), content: v.content as never,
    });
    console.log(`  ✓ ${v.label}\n      messageId ${r.messageId}`);
  } catch (e) {
    if (!isMspApiError(e)) throw e;
    const b = e.body as { code?: string; error?: string; issues?: unknown[] } | undefined;
    console.log(`  ✗ ${v.label}\n      ${e.status} ${b?.code ?? ''} ${b?.error ?? ''}`);
    if (b?.issues) console.log(`      issues ${JSON.stringify(b.issues).slice(0, 260)}`);
  }
  await new Promise((r) => setTimeout(r, 1500));
}

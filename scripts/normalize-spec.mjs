/**
 * Normalize the published spec before codegen.
 *
 * Upstream bug (reported to 1440, 2026-12-30): the inbound and outbound
 * reaction content schemas express "a removal may omit `reaction`" as
 *
 *   anyOf: [ { required: ["reaction"] },
 *            { properties: { action: { const: "remove" } } } ]
 *
 * The first branch carries no `properties` or `type`, so openapi-typescript
 * renders it as `unknown`. In TypeScript `X | unknown` collapses to `unknown`,
 * which destroys not just the reaction type but the whole
 * InboundMessageContent / OutboundMessageContent discriminated union — so
 * `content.kind` stops narrowing for every kind, not only reactions.
 *
 * The constraint is a server-side validation rule. Consumers read these
 * shapes rather than construct them, so dropping the `anyOf` loses nothing at
 * the type level and restores the union. The equivalent constraint on
 * SendReactionMessageBody is left untouched: it generates correctly and does
 * guide callers.
 *
 * Delete this once the published schema expresses the rule in a form that
 * generates, or drops it from the read shapes.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const path = new URL('../spec/1440-cloud-openapi.json', import.meta.url);
const spec = JSON.parse(readFileSync(path, 'utf8'));
const AFFECTED = ['InboundMessageContentReaction', 'OutboundMessageContentReaction'];

let changed = 0;
for (const name of AFFECTED) {
  const schema = spec.components?.schemas?.[name];
  if (!schema?.anyOf) continue;
  // Only strip the degenerate form, so a future fix upstream is left alone.
  const degenerate = schema.anyOf.some(
    (b) => b && typeof b === 'object' && !b.type && !b.properties && Array.isArray(b.required),
  );
  if (!degenerate) continue;
  delete schema.anyOf;
  changed += 1;
  console.log(`  normalized ${name}: dropped non-generating anyOf`);
}
if (changed) writeFileSync(path, JSON.stringify(spec, null, 2) + '\n');
console.log(changed ? `normalize-spec: patched ${changed} schema(s)` : 'normalize-spec: nothing to patch');

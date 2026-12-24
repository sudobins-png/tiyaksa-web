import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { allowNewsletterIp, assertConsentSnapshots, finishNewsletter, getNewsletterConfig, postToListmonk, reserveNewsletter } from '@/lib/server/newsletter';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const MAX_BYTES = 2048;

const schema = z.object({
  email: z.string().trim().email().max(254).transform(v => v.toLowerCase()).refine(v => v.split('@')[0].length <= 64 && /^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(v)),
  dataConsent: z.literal(true),
  requestAction: z.literal('request-checklist'),
  dataConsentVersion: z.string().min(1).max(64),
  sourceSlug: z.string().max(160).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
}).strict();
const legacySchema = schema.omit({ requestAction: true }).extend({ consent: z.literal(true), consentVersion: z.string().min(1).max(64) }).strict();

function reply(status: number) {
  // No subscriber identity, existence, or provider details leave this route.
  const body = status === 202 ? { ok: true } : {
    ok: false, error: status === 429 ? 'rate_limit' : status === 503 ? 'unavailable' : status === 409 ? 'consents_changed' : 'invalid_request',
  };
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  const cfg = getNewsletterConfig();
  if (!cfg) return reply(503);
  const origin = req.headers.get('origin');
  if (origin !== 'https://tiyaksa.ru' || req.headers.get('sec-fetch-site') === 'cross-site') return reply(403);
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply(415);
  if (Number(req.headers.get('content-length')) > MAX_BYTES) return reply(413);
  const ip = req.headers.get('x-forwarded-for')?.split(',').pop()?.trim() || 'unknown';
  if (!allowNewsletterIp(ip, cfg.hmacKey)) return reply(429);

  const reader = req.body?.getReader();
  if (!reader) return reply(400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) { await reader.cancel(); return reply(413); }
      chunks.push(value);
    }
    let raw: unknown;
    try { raw = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { return reply(400); }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return reply(legacySchema.safeParse(raw).success ? 409 : 400);
    const { email, sourceSlug, dataConsentVersion } = parsed.data;
    if (dataConsentVersion !== cfg.data.version) return reply(409);

    await assertConsentSnapshots(cfg);
    const reserved = await reserveNewsletter(cfg, email, sourceSlug, new Date(), parsed.data.requestAction);
    if (reserved.kind === 'limit') return reply(429);
    if (reserved.kind === 'duplicate') return reply(202);
    let accepted = false;
    try { accepted = await postToListmonk(email, cfg); }
    catch { /* Do not leak provider response or e-mail in logs. */ }
    await finishNewsletter(cfg, reserved.record, accepted);
    return reply(accepted ? 202 : 503);
  } catch {
    // All storage/provider failures are generic, not an accepted subscription.
    console.error('[newsletter] subscription unavailable');
    return reply(503);
  } finally { reader.releaseLock(); }
}

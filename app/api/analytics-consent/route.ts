import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ANALYTICS_CONSENT_VERSION } from '@/lib/config/privacy';
import { saveAnalyticsChoice, ReceiptConflict } from '@/lib/server/analyticsConsent';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const MAX_BYTES = 2048;
const WINDOW_MS = 10 * 60 * 1000;
let globalWindow = { since: Date.now(), count: 0 };
const requests = new Map<string, { count: number; since: number }>();
const schema = z.object({
  id: z.string().uuid(), version: z.literal(ANALYTICS_CONSENT_VERSION),
  decision: z.enum(['accepted', 'rejected']), previousReceiptId: z.string().uuid().optional(),
}).strict();

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get('origin');
  let allowed = false;
  try {
    const url = new URL(origin || '');
    allowed = ['https://tiyaksa.ru', 'https://www.tiyaksa.ru'].includes(url.origin) ||
      (process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(url.hostname));
  } catch { /* Missing and malformed origins are rejected. */ }
  if (!allowed || req.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'forbidden' }, 403);
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply({ error: 'content type' }, 415);
  if (Number(req.headers.get('content-length')) > MAX_BYTES) return reply({ error: 'too large' }, 413);

  // In-memory abuse protection only; no IP address is included in a receipt.
  const now = Date.now();
  requests.forEach((value, key) => { if (now - value.since >= WINDOW_MS) requests.delete(key); });
  if (now - globalWindow.since >= WINDOW_MS) globalWindow = { since: now, count: 0 };
  if (globalWindow.count >= 1000) return reply({ error: 'rate' }, 429);
  globalWindow.count++;
  const key = createHash('sha256').update(req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown').digest('hex');
  const recent = requests.get(key) || { count: 0, since: now };
  if (recent.count >= 30 || (!requests.has(key) && requests.size >= 2000)) return reply({ error: 'rate' }, 429);
  requests.set(key, { ...recent, count: recent.count + 1 });

  const reader = req.body?.getReader();
  if (!reader) return reply({ error: 'empty body' }, 400);
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) { await reader.cancel(); return reply({ error: 'too large' }, 413); }
      chunks.push(value);
    }
    let json: unknown;
    try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { return reply({ error: 'invalid JSON' }, 400); }
    const parsed = schema.safeParse(json);
    if (!parsed.success || parsed.data.id === parsed.data.previousReceiptId) return reply({ error: 'invalid choice' }, 400);
    return reply(await saveAnalyticsChoice(parsed.data));
  } catch (error) {
    if (error instanceof ReceiptConflict) return reply({ error: 'receipt conflict' }, 409);
    console.error('[analytics-consent] receipt could not be saved');
    return reply({ error: 'receipt unavailable' }, 503);
  } finally { reader.releaseLock(); }
}

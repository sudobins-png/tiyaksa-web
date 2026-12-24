import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { preferencesLine } from '@/lib/assistant/format';
import { HANDOFF_REASON_LABELS, HANDOFF_REASONS, MAX_MESSAGE_CHARS } from '@/lib/assistant/types';
import { allowHandoff } from '@/lib/server/assistant/handoff';
import { getClientIp, originAllowed } from '@/lib/server/assistant/http';
import { preferencesSchema } from '@/lib/server/assistant/tools';
import { receiveApplication } from '@/lib/server/inbox';
import { cleanLine, cleanText } from '@/lib/utils/sanitize';
import { UTM_KEYS } from '@/lib/utils/utm';
import { readFormConsent } from '@/lib/server/formConsent';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 60_000;
const MAX_CHAT_MESSAGES = 40;

const bodySchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(MAX_MESSAGE_CHARS * 4) }))
    .min(1)
    .max(60),
  preferences: preferencesSchema.optional(),
  reason: z.enum(HANDOFF_REASONS),
  summary: z.string().max(500).default(''),
  name: z.string().max(100).optional(),
  contact: z.string().max(100).optional(),
  website: z.string().optional(),
  consent: z.literal(true),
  personalDataConsentVersion: z.string().max(30).optional(),
});

export async function POST(req: NextRequest) {
  if (!originAllowed(req)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const raw = await req.text();
  if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) return NextResponse.json({ error: 'too large' }, { status: 413 });

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'bad request' }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success || !parsed.data.messages.some((m) => m.role === 'user')) {
    return NextResponse.json({ error: 'bad request' }, { status: 400 });
  }

  // Honeypot — same convention as /api/lead: answer 200, send nothing.
  if (parsed.data.website) return NextResponse.json({ ok: true });

  if (!allowHandoff(getClientIp(req))) {
    return NextResponse.json({ error: 'rate' }, { status: 429, headers: { 'Retry-After': '3600' } });
  }

  const utm = UTM_KEYS.map((key) => {
    const value = cleanLine((json as Record<string, unknown>)[key], 150);
    return value && `${key}=${value}`;
  })
    .filter(Boolean)
    .join(' · ');

  const data = parsed.data;
  const transcript = data.messages.slice(-MAX_CHAT_MESSAGES)
    .map(m => (m.role === 'user' ? 'Клиент: ' : 'Помощник: ') + cleanLine(m.content, MAX_MESSAGE_CHARS))
    .join('\n');
  return receiveApplication({
    route: 'handoff', source: 'Чат — передача сотруднику',
    name: cleanLine(data.name, 100), phone: cleanLine(data.contact, 100),
    params: preferencesLine(data.preferences ?? {}), transcript, utm,
    message: [HANDOFF_REASON_LABELS[data.reason], cleanText(data.summary, 500)].filter(Boolean).join('\n'),
    consent: readFormConsent(data.personalDataConsentVersion),
  });
}

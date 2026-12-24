import { NextRequest, NextResponse } from 'next/server';
import { leadSourceLabel } from '@/lib/config/leadSources';
import { cleanText, cleanLine } from '@/lib/utils/sanitize';
import { UTM_KEYS } from '@/lib/utils/utm';
import { receiveApplication } from '@/lib/server/inbox';
import { readFormConsent } from '@/lib/server/formConsent';
import { createOffer } from '@/lib/server/offers';
import { buildOfferSummaryLine } from '@/lib/utils/offerSummary';

export const runtime = 'nodejs';

const BASE_URL = 'https://tiyaksa.ru';

export async function POST(req: NextRequest) {
  if (Number(req.headers.get('content-length')) > 64000) return NextResponse.json({ error: 'too large' }, { status: 413 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'invalid' }, { status: 400 });
  const raw = body as Record<string, unknown>;

  const website = cleanLine(raw.website, 200);

  // Honeypot. Every form ships a hidden `website` field that only a bot fills in.
  // Answer 200 so the bot cannot tell it was filtered, but send nothing.
  if (website) {
    console.warn('[lead] honeypot triggered');
    return NextResponse.json({ ok: true });
  }

  const name    = cleanLine(raw.name, 100);
  const phone   = cleanLine(raw.phone, 60);
  const message = cleanText(raw.message, 1500); // the one field that's allowed to be multi-line
  const source  = cleanLine(raw.source, 60);
  const aptType  = cleanLine(raw.aptType, 100);
  const workType = cleanLine(raw.workType, 100);
  const area     = cleanLine(raw.area, 60);

  // Quiz-only fields — present only when this submission came from the full
  // quiz flow (QuizInline/QuizModal), which is also the only source with
  // enough structured data to build a personal /offer/ page from. aptType
  // and area are the two required to even attempt one; the rest are optional
  // (e.g. a kitchen-only quiz never asks room count).
  const rooms         = cleanLine(raw.rooms, 60);
  const interiorStyle = cleanLine(raw.interiorStyle, 60);
  const colorTone     = cleanLine(raw.colorTone, 60);
  const hasDesign     = cleanLine(raw.hasDesign, 100);

  if (!name && !phone) {
    return NextResponse.json({ error: 'empty submission' }, { status: 400 });
  }

  const params = [
    aptType  && `Объект: ${aptType}`,
    workType && `Тип работ: ${workType}`,
    area     && `Площадь: ${area}`,
  ].filter(Boolean).join(' · ');

  const utm = UTM_KEYS
    .map((key) => {
      const value = cleanLine(raw[key], 150);
      return value && `${key}=${value}`;
    })
    .filter(Boolean)
    .join(' · ');

  let offerText: string | undefined;
  if (raw.fromQuiz === true && aptType && area) {
    try {
      const offer = await createOffer({
        aptType,
        area,
        rooms: rooms || undefined,
        interiorStyle: interiorStyle || undefined,
        colorTone: colorTone || undefined,
        hasDesign: hasDesign || undefined,
      });

      const summary = buildOfferSummaryLine({ aptType, rooms, area, interiorStyle, hasDesign });
      offerText = [
        'Здравствуйте! Это Лев из ТиЯКСа.Ремонт.',
        '',
        `Подготовил предварительный расчет по вашим параметрам: ${summary}.`,
        '',
        'По ссылке можно сравнить стоимость работ и ориентировочные сроки для трех вариантов ремонта:',
        `${BASE_URL}/offer/${offer.id}`,
        '',
        'Если хотите получить смету по вашей квартире, ответьте на это сообщение, договоримся о бесплатном замере.',
      ].join('\n');
    } catch {
      console.error('[lead] offer generation failed');
    }
  }

  return receiveApplication({
    route: 'lead', name, phone, message, utm, offerText,
    params: [params, rooms, interiorStyle, colorTone, hasDesign].filter(Boolean).join(' · '),
    source: leadSourceLabel(source), consent: readFormConsent(raw.personalDataConsentVersion),
  });
}

import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo/metadata';
import { notFound } from 'next/navigation';
import { OfferHeader } from '@/components/offer/OfferHeader';
import { Footer } from '@/components/sections/Footer';
import { Stats } from '@/components/sections/Stats';
import { OfferTrustBlock } from '@/components/offer/OfferTrustBlock';
import { getOffer } from '@/lib/server/offers';
import { computeOfferPricing, OFFER_DISCOUNT_RATE, type OfferPriceTier } from '@/lib/utils/offerPricing';
import { MIN_ORDER_RUB } from '@/data/priceNotes';
import { buildOfferSummaryLine } from '@/lib/utils/offerSummary';
import { formatMoney } from '@/lib/utils';
import { getPromoDeadline, formatPromoDate } from '@/lib/utils/promoDeadline';

interface PageProps {
  params: { id: string };
}

// Personal, unlisted pages generated per lead — never meant to be found by
// search or crawled (see app/robots.ts's matching disallow entry).
// The link is sent to the client in a messenger, so it still gets a proper
// preview (the default team photo) — just no canonical/og:url.
export const metadata: Metadata = {
  ...pageMetadata({
    title: 'Ваш расчёт стоимости ремонта — ТиЯКСа.Ремонт',
    description: 'Персональный расчёт стоимости ремонта от ТиЯКСа.Ремонт: варианты, сроки и следующий шаг.',
  }),
  robots: { index: false, follow: false },
};

export default async function OfferPage({ params }: PageProps) {
  const offer = await getOffer(params.id);
  if (!offer) notFound();

  const pricingVersion = offer.pricingVersion ?? 1;
  const tiers = computeOfferPricing(offer.area, offer.aptType, offer.hasDesign, pricingVersion);
  const summary = buildOfferSummaryLine(offer);
  const deadline = getPromoDeadline();
  const deadlineLabel = formatPromoDate(deadline);

  return (
    <>
      <OfferHeader />

      <div style={{ paddingTop: '71px' }}>
        <Stats />
      </div>

      {/* No min-h-dvh — it forces <main> to fill the viewport regardless of
          actual content height, pushing everything below it (the arrow,
          the trust block) down by however much is left over at a tall
          viewport with short content. Same bug already fixed once on the
          commercial landing pages. */}
      <main className="bg-site">
        <div className="max-w-content mx-auto px-6 py-14 lg:py-20 text-center">
          <p className="m-0 mb-3 text-[13px] font-semibold uppercase tracking-[.1em] text-muted">
            Персональный расчёт
          </p>
          <h1 className="m-0 mb-4 font-extrabold text-[28px] sm:text-[40px] text-ink tracking-tight leading-tight">
            Ваш расчёт стоимости ремонта готов
          </h1>
          <p className="m-0 text-[16px] text-subtle max-w-[620px] mx-auto">{summary}</p>
        </div>

        {/* No bottom padding here — OfferTrustBlock's ScrollCue owns the
            entire gap to the next section with matching top/bottom padding,
            so the arrow sits exactly centred between the two; adding padding
            here too would just skew it toward the bottom again. */}
        <div className="max-w-content mx-auto px-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {tiers.map((tier) => (
              <PriceCard key={tier.name} tier={tier} deadlineLabel={deadlineLabel} />
            ))}
          </div>

          <p className="m-0 mt-6 text-[12px] text-muted text-center max-w-[720px] mx-auto leading-relaxed">
            В диапазоне указана ориентировочная стоимость работ без материалов. Верхняя граница не является предельной ценой.{' '}
            {pricingVersion === 2 && <>Минимальная стоимость заказа после скидки — {formatMoney(MIN_ORDER_RUB)}.{' '}</>}
            Результат расчёта является предварительным и не является публичной офертой (ст. 437 ГК РФ).
            Итоговая стоимость ремонта определяется после выезда специалиста на замер и составления сметы
            с учётом фактического объёма и сложности работ.
          </p>
        </div>
      </main>

      <OfferTrustBlock promoCode={offer.promoCode} deadlineTimestamp={deadline.getTime()} />

      <Footer />
    </>
  );
}

function PriceCard({ tier, deadlineLabel }: { tier: OfferPriceTier; deadlineLabel: string }) {
  const discountLimited = tier.discountedLow > tier.low * (1 - OFFER_DISCOUNT_RATE);
  return (
    <div className="bg-white rounded-2xl shadow-card p-7 flex flex-col">
      <h2 className="m-0 mb-1 font-bold text-[20px] text-ink">{tier.name}</h2>
      <p className="m-0 mb-3 text-[13px] text-muted">{tier.term}</p>
      <p className="m-0 mb-5 text-[14px] leading-relaxed text-subtle">{tier.description}</p>

      <p className="m-0 mb-1 text-[15px] text-muted line-through whitespace-nowrap">
        от {formatMoney(tier.low)} до {formatMoney(tier.high)}
      </p>
      <div className="flex items-baseline gap-2 mb-3 flex-wrap">
        <span className="inline-flex items-center bg-gold text-ink text-[12px] font-bold px-2 py-0.5 rounded-md shrink-0">
          {discountLimited ? 'До 12%' : '−12%'}
        </span>
        <p className="m-0 font-extrabold text-[21px] text-sage whitespace-nowrap">
          от {formatMoney(tier.discountedLow)} до {formatMoney(tier.discountedHigh)}
        </p>
      </div>

      <p className="m-0 mt-auto pt-3 text-[12px] text-muted">Скидка действует до {deadlineLabel}</p>
    </div>
  );
}

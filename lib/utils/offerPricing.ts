import { calcRates, secondaryMultiplier, highEstimateFactor, pricingTiers } from '@/data/pricing';
import { MIN_ORDER_RUB } from '@/data/priceNotes';

// Same six buckets QuizInline/QuizModal's AREA_OPTIONS offer — the quiz
// only ever hands back one of these strings, never a number, so pricing has
// to work off a representative m² per bucket rather than an exact area.
const AREA_MIDPOINTS: Record<string, number> = {
  'До 30 м²': 25,
  '30–50 м²': 40,
  '50–70 м²': 60,
  '70–100 м²': 85,
  '100–150 м²': 125,
  '150 м² и выше': 160,
};
const DEFAULT_AREA_MIDPOINT = 50;

// Rounded planning benchmark from the published 35.1 m² capital-renovation
// estimate (about 32,031 ₽/m² for labour). This is not a maximum quote.
const QUIZ_CAPITAL_HIGH_RATE = 32_500;
const QUIZ_DESIGN_HIGH_RATE = 50_000;

export const OFFER_DISCOUNT_RATE = 0.12;

export interface OfferPriceTier {
  name: string;
  term: string;
  description: string;
  low: number;
  high: number;
  discountedLow: number;
  discountedHigh: number;
}

const WORK_TYPES: { name: string; term: string }[] = [
  { name: 'Косметический', term: 'от 20 дней' },
  { name: 'Капитальный', term: 'от 45 дней' },
  { name: 'Дизайнерский', term: 'от 70 дней' },
];

// A ready design project means we're not billing for one — knock it straight
// off the Дизайнерский rate before the от/до spread and the −12% both apply
// to it, same as the Design tier's own markup would normally be added on.
const READY_DESIGN_DISCOUNT_PER_SQM = 1500;
const HAS_READY_DESIGN = 'Да, уже есть';

/**
 * Start at the published work rates and use separate upper planning
 * benchmarks for capital and designer work in the personal quiz offer.
 */
export function computeOfferPricing(
  area: string,
  aptType: string,
  hasDesign?: string,
  pricingVersion: 1 | 2 = 2,
): OfferPriceTier[] {
  const referenceArea = AREA_MIDPOINTS[area] ?? DEFAULT_AREA_MIDPOINT;
  const tiers = buildTiers(referenceArea, aptType, hasDesign);
  // Don't silently change the estimate on links sent before this rule.
  if (pricingVersion === 1) return tiers;
  const secondary = aptType.includes('Вторич') ? secondaryMultiplier : 1;
  return tiers.map((tier) => {
    const high = computeCurrentEstimateUpperBound(tier.name, referenceArea, secondary, tier.high, hasDesign);
    return {
      ...tier,
      low: Math.max(MIN_ORDER_RUB, tier.low),
      high: Math.max(MIN_ORDER_RUB, high),
      discountedLow: Math.max(MIN_ORDER_RUB, tier.discountedLow),
      discountedHigh: Math.max(MIN_ORDER_RUB, high * (1 - OFFER_DISCOUNT_RATE)),
    };
  });
}

/** Shared upper planning bound for the public calculator and new quiz offers. */
export function computeCurrentEstimateUpperBound(
  workType: string,
  areaSqm: number,
  multiplier: number,
  legacyHigh: number,
  hasDesign?: string,
): number {
  const upperRate = workType === 'Капитальный'
    ? QUIZ_CAPITAL_HIGH_RATE
    : workType === 'Дизайнерский'
      ? QUIZ_DESIGN_HIGH_RATE - (hasDesign === HAS_READY_DESIGN ? READY_DESIGN_DISCOUNT_PER_SQM : 0)
      : undefined;
  return upperRate === undefined ? legacyHigh : Math.max(legacyHigh, areaSqm * upperRate * multiplier);
}

/** Raw estimate for an exact area; callers handle the order minimum separately. */
export function computeEstimatePricing(
  areaSqm: number,
  aptType: string,
  hasDesign?: string
): OfferPriceTier[] {
  return buildTiers(areaSqm, aptType, hasDesign);
}

function buildTiers(midpoint: number, aptType: string, hasDesign?: string): OfferPriceTier[] {
  const mult = aptType.includes('Вторич') ? secondaryMultiplier : 1;

  return WORK_TYPES.map(({ name, term }) => {
    const description = pricingTiers.find((t) => t.name === name)?.description ?? '';
    const baseRate = calcRates[name] ?? 0;
    const rate =
      name === 'Дизайнерский' && hasDesign === HAS_READY_DESIGN
        ? Math.max(0, baseRate - READY_DESIGN_DISCOUNT_PER_SQM)
        : baseRate;

    const low = midpoint * rate * mult;
    const high = low * highEstimateFactor;
    return {
      name,
      term,
      description,
      low,
      high,
      discountedLow: low * (1 - OFFER_DISCOUNT_RATE),
      discountedHigh: high * (1 - OFFER_DISCOUNT_RATE),
    };
  });
}

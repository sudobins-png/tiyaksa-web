'use client';

import Image from 'next/image';
import { GridOverlay } from '@/components/ui/GridOverlay';
import { LEAD_SOURCES } from '@/lib/config/leadSources';
import { heroContent } from '@/data/content';
import { useLeadModalStore } from '@/stores/leadModalStore';
import { useQuizStore } from '@/stores/quizStore';

function PriceBadge({ className = '' }: { className?: string }) {
  return (
    <div className={`inline-flex items-stretch rounded-xl overflow-hidden shadow-[0_4px_20px_rgba(0,0,0,.30)] ${className}`}>
      <div
        aria-hidden
        className="w-[14px] shrink-0"
        style={{ background: 'repeating-linear-gradient(-45deg, #1B4F1B 0px, #1B4F1B 5px, #F0B429 5px, #F0B429 10px)' }}
      />
      <div className="bg-gold px-4 py-[10px]">
        <p className="text-[20px] font-extrabold text-ink leading-none">от 12 500 ₽/м²<sup className="text-[13px] font-bold">*</sup></p>
        <p className="text-[11px] font-semibold text-ink/50 leading-none mt-[5px]"><sup>*</sup>косметический ремонт</p>
      </div>
    </div>
  );
}

export function Hero() {
  const openLead = useLeadModalStore((s) => s.openLead);
  const openQuiz = useQuizStore((s) => s.openQuiz);

  return (
    <section className="relative overflow-hidden bg-forest">
      <GridOverlay />

      {/* Decorative rhombus */}
      <div
        aria-hidden
        className="pointer-events-none absolute"
        style={{
          right: '-160px', top: '-60px',
          width: '440px', height: '440px',
          border: '2px solid rgba(255,255,255,.07)',
          borderRadius: '32px',
          transform: 'rotate(45deg)',
        }}
      />

      <div className="relative max-w-content mx-auto px-6 flex flex-wrap gap-14 items-center pt-10 pb-16 md:pt-24 md:pb-[100px]">
        {/* Text block */}
        <div className="flex-1 min-w-[300px]" style={{ flexBasis: '460px' }}>
          {/* The small eyebrow line is the real <h1> (the query this page
              ranks for); the big slogan under it is visual only. Same
              classes as before, so nothing moves on screen. */}
          <h1 className="m-0 font-semibold text-[15px] tracking-[.1em] uppercase text-sage mb-6">
            {heroContent.eyebrow}
          </h1>
          <p
            className="m-0 font-extrabold leading-[1.02] tracking-[-0.02em] text-white mb-6 text-balance"
            style={{ fontSize: 'clamp(40px,6.2vw,64px)' }}
          >
            {heroContent.heading}
          </p>

          {/* <PriceBadge className="mb-6" /> */}

          <ul className="flex flex-col gap-3 mb-9">
            {heroContent.bullets.map((item) => (
              <li key={item} className="flex items-start gap-3 text-white/85" style={{ fontSize: 'clamp(16px,2vw,18px)' }}>
                <svg className="mt-0.5 shrink-0" width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden>
                  <circle cx="10" cy="10" r="10" fill="#F0B429" fillOpacity=".18" />
                  <path d="M5.5 10.5 L8.5 13.5 L14.5 7" stroke="#F0B429" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {item}
              </li>
            ))}
          </ul>

          <div className="flex flex-col sm:flex-row gap-[14px]">
            <button
              type="button"
              onClick={() => openQuiz(LEAD_SOURCES.heroPricingCta)}
              className="bg-gold hover:bg-gold-dark text-ink font-bold text-[17px] px-[30px] py-[18.5px] rounded-[14px] shadow-gold-glow transition-all duration-200 hover:-translate-y-0.5 text-center cursor-pointer border-none"
            >
              {heroContent.ctaPrimary}
            </button>
            <button
              type="button"
              onClick={() => openLead(LEAD_SOURCES.hero)}
              className="border-[1.5px] border-white text-white hover:bg-white hover:text-forest font-semibold text-[17px] px-[30px] py-[17px] rounded-[14px] transition-all duration-200 text-center cursor-pointer bg-transparent"
            >
              {heroContent.ctaSecondary}
            </button>
          </div>
        </div>

        {/* Layered interior photographs; keep the text-only layout on mobile. */}
        <div
          className="hidden md:block flex-1 min-w-[280px] relative"
          style={{ flexBasis: '380px', maxWidth: '460px', height: '460px' }}
        >
          <div className="absolute top-0 left-0 w-[87%] h-[91%] overflow-hidden rounded-[22px] shadow-[0_24px_60px_rgba(0,0,0,.28)] border border-white/15">
            <Image
              src="/hero-luxury-living.webp"
              alt="Элитный интерьер гостиной: натуральный камень, орех и паркет"
              fill
              priority
              sizes="(min-width: 1100px) 400px, 42vw"
              className="object-cover object-center"
            />
          </div>
          <div className="absolute bottom-0 right-0 w-[49%] aspect-square overflow-hidden rounded-[18px] border-[6px] border-forest shadow-[0_16px_40px_rgba(0,0,0,.35)]">
            <Image
              src="/hero-luxury-bathroom.webp"
              alt="Отделка ванной травертином с мебелью из ореха и латунной сантехникой"
              fill
              sizes="(min-width: 1100px) 225px, 24vw"
              className="object-cover object-center"
            />
          </div>
        </div>
      </div>
    </section>
  );
}

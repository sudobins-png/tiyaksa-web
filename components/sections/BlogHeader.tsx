import Link from 'next/link';
import { Logo } from '@/components/ui/Logo';

export function BlogHeader({ document = false }: { document?: boolean }) {
  return (
    <header
      className="fixed top-0 left-0 right-0 z-50 border-b border-[#ecefec]"
      style={{ background: 'rgba(255,255,255,0.92)', backdropFilter: 'blur(10px)' }}
    >
      <div className={`max-w-content mx-auto py-[14px] flex items-center justify-between ${document ? 'px-6 gap-5' : 'px-3 gap-2 sm:px-6 sm:gap-5'}`}>
        <Link href="/">
          <Logo variant="dark" className={document ? undefined : "max-[374px]:gap-1.5 max-[374px]:[&>img]:w-8 max-[374px]:[&>span]:text-base"} />
        </Link>

        <Link
          href="/"
          className={`bg-gold hover:bg-gold-dark text-ink font-bold text-[13px] sm:text-[15px] ${document ? 'px-4' : 'px-3 max-[374px]:px-2.5'} sm:px-[22px] py-2.5 sm:py-3 rounded-xl whitespace-nowrap transition-all duration-200 shadow-gold-glow hover:-translate-y-px shrink-0`}
        >
          {document ? <>
            <span className="sm:hidden">Рассчитать</span>
            <span className="hidden sm:inline">Рассчитать стоимость</span>
          </> : 'Ремонт квартир'}
        </Link>
      </div>
    </header>
  );
}

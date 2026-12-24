import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BlogHeader } from '@/components/sections/BlogHeader';
import { Footer } from '@/components/sections/Footer';
import { getNewsletterConfig, readConsentSnapshot } from '@/lib/server/newsletter';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Документы подписки — ТиЯКСа.Ремонт', robots: { index: false, follow: false } };

export default async function NewsletterConsentDocument({ params }: { params: { document: string } }) {
  const prefix = params.document === 'data-consent' ? 'data' : params.document === 'mailing-consent' ? 'email' : null;
  const cfg = getNewsletterConfig();
  if (!prefix || !cfg) notFound();
  let body: string;
  try { body = await readConsentSnapshot(cfg, prefix); }
  catch { notFound(); }
  const title = prefix === 'data' ? 'Согласие на обработку персональных данных для подписки' : 'Согласие на получение рассылки';
  return <><BlogHeader document /><main className="min-h-dvh bg-site" style={{ paddingTop: '71px' }}>
    <article className="max-w-[760px] mx-auto px-6 py-12 sm:py-16">
      <h1 className="font-extrabold text-[26px] sm:text-[34px] text-ink leading-tight tracking-tight mb-3">{title}</h1>
      <p className="text-[14px] text-muted">Версия: {cfg[prefix].version}</p>
      <div className="whitespace-pre-wrap break-words article-content">{body}</div>
    </article></main><Footer /></>;
}

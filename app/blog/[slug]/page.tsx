import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Image from 'next/image';
import { BlogHeader } from '@/components/sections/BlogHeader';
import { Footer } from '@/components/sections/Footer';
import { JsonLd } from '@/components/seo/JsonLd';
import { pageMetadata } from '@/lib/seo/metadata';
import { Breadcrumbs } from '@/components/seo/Breadcrumbs';
import { enrichArticleLinks } from '@/lib/seo/blogInternalLinks';
import { NewsletterSignup } from '@/components/blog/NewsletterSignup';
import { newsletterPlacement } from '@/lib/seo/newsletterPlacement';
import { getNewsletterUiConfig } from '@/lib/seo/newsletterUi';
import { BLOG_AUTHOR, decodeHtmlEntities, fetchPostBySlug, getArticleJsonLd, getFeaturedImage, getMetaDescription, sanitizePostHtml, sanitizeTitleHtml, stripHtml, stripHtmlArtifact, toIsoUtc } from '@/lib/server/wordpress';

interface PageProps {
  params: { slug: string };
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const post = await fetchPostBySlug(params.slug);
  if (!post) return {};

  const title = stripHtml(post.title.rendered);
  const description = getMetaDescription(post);
  const image = getFeaturedImage(post);

  // No trailing slash in the path — matches app/sitemap.ts's
  // `${BASE_URL}/blog/${slug}` and next.config.mjs's default (unset) trailingSlash.
  const base = pageMetadata({
    title: `${title} — ТиЯКСа.Ремонт`,
    description,
    path: `/blog/${params.slug}`,
    ...(image ? { image: { url: image.source_url, alt: image.alt_text || title } } : {}),
  });
  return {
    ...base,
    // Permit large previews of editorial cover images in search and Discover.
    robots: { 'max-image-preview': 'large' },
    openGraph: {
      ...base.openGraph,
      type: 'article',
      publishedTime: toIsoUtc(post.date_gmt),
      modifiedTime: toIsoUtc(post.modified_gmt || post.date_gmt),
    },
  };
}

export default async function BlogPostPage({ params }: PageProps) {
  const post = await fetchPostBySlug(params.slug);
  if (!post) notFound();

  const image = getFeaturedImage(post);
  const jsonLd = getArticleJsonLd(post);
  const published = toIsoUtc(post.date_gmt);
  const articleHtml = sanitizePostHtml(enrichArticleLinks(post.slug, stripHtmlArtifact(post.content.rendered)));
  const newsletterVersions = await getNewsletterUiConfig();
  const newsletter = newsletterVersions ? newsletterPlacement(articleHtml) : null;

  return (
    <>
      <BlogHeader />
      <JsonLd data={jsonLd} />
      <main style={{ paddingTop: '71px' }} className="min-h-dvh bg-site">
        <article className="max-w-[760px] mx-auto px-6 py-12 sm:py-16">
          <Breadcrumbs
            className="mb-6"
            items={[
              { name: 'Главная', path: '/' },
              { name: 'Блог', path: '/blog' },
              { name: decodeHtmlEntities(stripHtml(post.title.rendered)), path: `/blog/${post.slug}` },
            ]}
          />
          {image ? (
            <div className="relative aspect-[16/9] rounded-2xl overflow-hidden mb-8 bg-grove-mint">
              <Image
                src={image.source_url}
                alt={image.alt_text || decodeHtmlEntities(stripHtml(post.title.rendered))}
                fill
                className="object-cover"
                sizes="760px"
                priority
              />
            </div>
          ) : null}

          <h1
            className="font-extrabold text-[26px] sm:text-[34px] text-ink leading-tight tracking-tight mb-3"
            dangerouslySetInnerHTML={{ __html: sanitizeTitleHtml(post.title.rendered) }}
          />
          <p className="m-0 mb-8 text-[14px] text-muted">
            {BLOG_AUTHOR} · <time dateTime={published}>{formatPostDate(published)}</time>
          </p>

          {newsletter && newsletterVersions ? (
            <>
              <div className="article-content" dangerouslySetInnerHTML={{ __html: newsletter.before }} />
              <NewsletterSignup sourceSlug={post.slug} {...newsletterVersions} />
              <div className="article-content" dangerouslySetInnerHTML={{ __html: newsletter.after }} />
            </>
          ) : <>
            <div className="article-content" dangerouslySetInnerHTML={{ __html: articleHtml }} />
            {newsletterVersions && <NewsletterSignup sourceSlug={post.slug} {...newsletterVersions} />}
          </>}
        </article>
      </main>
      <Footer />
    </>
  );
}

function formatPostDate(iso: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Moscow',
  }).format(new Date(iso));
}

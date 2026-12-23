/**
 * A small editorial overlay for existing headless WP articles.
 * Preserve the original CTA and only add links to the relevant service pages.
 * If WP receives the same links later, avoid adding duplicates; if the CTA is
 * removed or substantially changed, leave the editor's updated copy alone.
 */
const linksBySlug: Record<string, { marker: string; links: { href: string; text: string }[] }> = {
  'osveshchenie-v-vannoy': {
    marker: 'полная отделка ванной с разводкой электрики',
    links: [
      { href: '/remont-vannoy-spb', text: 'ремонт ванной под ключ' },
      { href: '/zamena-elektroprovodki-spb', text: 'замена электропроводки' },
    ],
  },
  'osveshchenie-v-remonte-etapy-rabot': {
    marker: 'электрика и освещение в рамках ремонта под ключ',
    links: [
      { href: '/zamena-elektroprovodki-spb', text: 'замена электропроводки' },
      { href: '/price', text: 'прайс-лист на ремонт' },
    ],
  },
  'kak-pravilno-ispolzovat-zhidkie-gvozdi': {
    marker: 'отделка под ключ',
    links: [{ href: '/price?category=walls', text: 'расценки на отделку стен' }],
  },
};

function alreadyLinksTo(html: string, href: string): boolean {
  const pattern = href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`href=["'](?:https?://(?:www\\.)?tiyaksa\\.ru)?${pattern}/?["']`, 'i').test(html);
}

export function enrichArticleLinks(slug: string, html: string): string {
  // The indexable -2 post linked to a deleted duplicate. Preserve its wording
  // but do not replace the broken link with a self-link.
  if (slug === 'fitolamp-dlya-kvartiry-kak-vybrat-2') {
    return html.replace(
      /<a\b[^>]*\bhref=["'](?:https?:\/\/(?:www\.)?tiyaksa\.ru)?\/blog\/fitolamp-dlya-kvartiry-kak-vybrat\/?["'][^>]*>([\s\S]*?)<\/a>/gi,
      '$1',
    );
  }
  const config = linksBySlug[slug];
  if (!config) return html;
  const missing = config.links.filter(({ href }) => !alreadyLinksTo(html, href));
  if (!missing.length) return html;

  let inserted = false;
  return html.replace(/<div\s+class=["']tiyaksa-note["'][^>]*>[\s\S]*?<\/div>/gi, (note) => {
    if (inserted || !note.includes(config.marker)) return note;
    inserted = true;
    const anchors = missing.map(({ href, text }) => `<a href="${href}">${text}</a>`);
    return note.replace(/<\/div>$/i, ` Подробнее: ${anchors.join(', ')}.</div>`);
  });
}

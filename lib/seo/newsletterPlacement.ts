/**
 * Choose a conservative insertion point in already-sanitized WP HTML.
 * The returned strings concatenate to the original HTML byte for byte.
 * We never inject form markup into untrusted WP content, and never split
 * inside a paragraph, heading, list, table, anchor, figure or container.
 */
type Block = { start: number; end: number; tag: string; words: number; html: string };

const VOID = new Set(['br', 'hr', 'img']);
const BLOCK_TAGS = new Set([
  'h2', 'h3', 'h4', 'p', 'br', 'hr', 'ul', 'ol', 'blockquote', 'img',
  'figure', 'nav', 'div', 'table', 'pre',
]);

// Quoted attributes may contain >; that character is not an end of tag.
const TAG = /<\/?[a-z][a-z0-9]*(?:\s+(?:"[^"]*"|'[^']*'|[^'"><])*)?\s*\/?>/gi;

function words(fragment: string): number {
  return (fragment.replace(TAG, ' ').replace(/&(?:#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g, ' ')
    .match(new RegExp('[\\p{L}\\p{N}]+', 'gu')) || []).length;
}

function readBlocks(source: string): Block[] | null {
  const blocks: Block[] = [];
  const stack: string[] = [];
  let start = 0;
  let previous = 0;
  // A fresh RegExp instance avoids shared mutable lastIndex state.
  const parser = new RegExp(TAG.source, TAG.flags);
  let match: RegExpExecArray | null;
  while ((match = parser.exec(source)) !== null) {
    const index = match.index;
    const literal = match[0];
    const between = source.slice(previous, index);
    if ((!stack.length && between.trim()) || between.includes('<')) return null;
    const tag = literal.match(/^<\/?([a-z][a-z0-9]*)/i)![1].toLowerCase();
    const closing = literal.startsWith('</');
    const end = index + literal.length;
    if (closing) {
      if (VOID.has(tag) || stack.pop() !== tag) return null;
      if (!stack.length) {
        const html = source.slice(start, end);
        blocks.push({ start, end, tag, html, words: words(html) });
      }
    } else {
      if (!stack.length) {
        // Naked inline markup or text on the article root is ambiguous; skip.
        if (!BLOCK_TAGS.has(tag)) return null;
        start = index;
      }
      if (VOID.has(tag)) {
        if (!stack.length) blocks.push({ start, end, tag, html: literal, words: 0 });
      } else {
        // HTML ignores self-closing syntax on most non-void tags.
        if (/\/\s*>$/.test(literal)) return null;
        stack.push(tag);
      }
    }
    previous = end;
  }
  if (stack.length || source.slice(previous).trim()) return null;
  return blocks;
}

function special(block: Block): boolean {
  return /(?:\btiyaksa-note\b|\btoc\b)/i.test(block.html.match(/^<[^>]+>/)?.[0] || '');
}

export function splitForNewsletter(html: string, relaxed = false): { before: string; after: string } | null {
  const blocks = readBlocks(html);
  if (!blocks || blocks.length < 5) return null;
  // Do not inflate article length with TOC or deliberately promotional notes.
  const contentWords = blocks.map(block => block.tag === 'nav' || special(block) ? 0 : block.words);
  const total = contentWords.reduce((sum, count) => sum + count, 0);
  if (total < (relaxed ? 120 : 250)) return null;

  let seen = 0;
  let best: { at: number; distance: number } | null = null;
  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index];
    seen += contentWords[index];
    const fraction = seen / total;
    // A substantive top-level paragraph is the only permitted cut. Leave
    // adjacent CTA/note blocks intact and never cut after a section heading.
    if (block.tag !== 'p' || contentWords[index] < 8 || index === blocks.length - 1 ||
        /<img\b/i.test(block.html) || special(block) ||
        (index > 0 && special(blocks[index - 1])) || special(blocks[index + 1]) ||
        blocks[index + 1].tag === 'nav' || fraction < (relaxed ? 0.15 : 0.30) || fraction > (relaxed ? 0.85 : 0.40)) continue;
    const distance = Math.abs(fraction - 0.35);
    if (!best || distance < best.distance) best = { at: block.end, distance };
  }
  if (best === null) return null;
  const at = best.at;
  return { before: html.slice(0, at), after: html.slice(at) };
}

/** All eligible posts get one template banner. Prefer a safe 30–40% boundary;
 * otherwise try the nearest substantive top-level paragraph before the end.
 * If the HTML is ambiguous, caller displays the banner after the whole article. */
export function newsletterPlacement(html: string) {
  return splitForNewsletter(html) || splitForNewsletter(html, true);
}

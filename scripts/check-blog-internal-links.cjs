const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');

const code = ts.transpileModule(fs.readFileSync(path.join(root, 'lib/seo/blogInternalLinks.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const mod = { exports: {} };
new Function('module', 'exports', code)(mod, mod.exports);
const { enrichArticleLinks } = mod.exports;

const examples = {
  'osveshchenie-v-vannoy': ['полная отделка ванной с разводкой электрики', '/remont-vannoy-spb', '/zamena-elektroprovodki-spb'],
  'osveshchenie-v-remonte-etapy-rabot': ['электрика и освещение в рамках ремонта под ключ', '/zamena-elektroprovodki-spb', '/price'],
  'kak-pravilno-ispolzovat-zhidkie-gvozdi': ['отделка под ключ', '/price?category=walls'],
};
for (const [slug, [marker, ...targets]] of Object.entries(examples)) {
  const html = process.env.LIVE_WP
    ? JSON.parse(execFileSync('curl', ['-fsS', '--max-time', '20', 'https://tiyaksa.ru/blog/wp-json/wp/v2/posts?slug=' + slug + '&_fields=content'], { encoding: 'utf8' }))[0].content.rendered
    : '<div class="tiyaksa-note">Если хотите понять, во сколько обойдётся ' + marker + ' — можно оставить заявку на <a href="https://tiyaksa.ru/">сайте ТиЯКСа</a>.</div><p>Другой текст.</p>';
  const updated = enrichArticleLinks(slug, html);
  for (const href of targets) assert.ok(updated.includes('href="' + href + '"'), slug + ': ' + href);
  assert.ok(updated.includes('href="https://tiyaksa.ru/"'));
  assert.equal(enrichArticleLinks(slug, updated), updated, slug + ': idempotent');
  assert.equal(enrichArticleLinks('not-targeted', html), html);
  const added = updated.match(/ Подробнее: <a[\s\S]*?\.<\/div>/)?.[0];
  assert.ok(added);
  assert.equal(updated.replace(added, '</div>'), html, slug + ': original article unchanged');
  console.log('PASS', slug, targets.join(', '));
}
const oldLink = '<p>Другой текст <a href="https://tiyaksa.ru/blog/fitolamp-dlya-kvartiry-kak-vybrat/">других осветительных решений в квартире</a>.</p>';
assert.equal(enrichArticleLinks('fitolamp-dlya-kvartiry-kak-vybrat-2', oldLink), '<p>Другой текст других осветительных решений в квартире.</p>');
assert.equal(enrichArticleLinks('other', oldLink), oldLink);
assert.equal(enrichArticleLinks('osveshchenie-v-vannoy', '<p>Обновлена статья без CTA</p>'), '<p>Обновлена статья без CTA</p>');
console.log('PASS old broken link and changed article');

(async () => {
  const config = (await import('../next.config.mjs')).default;
  const redirects = await config.redirects();
  assert.equal(redirects.length, 3);
  assert.ok(redirects.every(({source, destination, permanent}) => permanent && source.startsWith('/blog/') && destination.startsWith('/blog/') && !destination.slice(6).includes('/')));
  console.log('PASS exact redirects');
})().catch(err => { console.error(err); process.exitCode = 1; });

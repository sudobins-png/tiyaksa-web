const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const cache = new Map();
// Render the real components and motion library, without starting a server
// or executing any browser JavaScript. Only compile local TypeScript files.
function load(file) {
  if (cache.has(file)) return cache.get(file).exports;
  const mod = { exports: {} };
  cache.set(file, mod);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const run = vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: file });
  run(id => {
    if (!id.startsWith('@/') && !id.startsWith('.')) return require(id);
    const base = id.startsWith('@/')
      ? path.join(root, id.slice(2))
      : path.resolve(path.dirname(file), id);
    const resolved = [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]
      .find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
    if (!resolved) throw new Error(`Cannot resolve ${id} from ${file}`);
    return load(resolved);
  }, mod, mod.exports);
  return mod.exports;
}

const { FAQ } = load(path.join(root, 'components/sections/FAQ.tsx'));
const { FaqJsonLd } = load(path.join(root, 'components/seo/FaqJsonLd.tsx'));
const { faqItems } = load(path.join(root, 'data/faq.ts'));
const { PRICE_FAQ_ITEMS } = load(path.join(root, 'data/priceNotes.ts'));
const { remoteFaq } = load(path.join(root, 'data/remote.ts'));

for (const [label, items] of [
  ['Homepage', faqItems],
  ['Price page', PRICE_FAQ_ITEMS],
  ['Remote renovation', remoteFaq],
]) {
  const html = renderToStaticMarkup(React.createElement(FAQ, { items }));
  const schemaHtml = renderToStaticMarkup(React.createElement(FaqJsonLd, { items }));
  const schema = JSON.parse(schemaHtml.match(/<script[^>]*>([\s\S]*)<\/script>/)[1]);
  const escape = value => renderToStaticMarkup(React.createElement('span', null, value)).slice(6, -7);
  assert.equal(schema.mainEntity.length, items.length);
  items.forEach((item, index) => {
    assert.ok(html.includes(escape(item.q)), `${label}: missing question ${index}`);
    assert.ok(html.includes(escape(item.a)), `${label}: missing answer ${index} without JS`);
    assert.equal(schema.mainEntity[index].acceptedAnswer.text, item.a);
  });
  const targets = [...html.matchAll(/aria-controls="([^"]+)"/g)].map(match => match[1]);
  assert.equal(targets.length, items.length, `${label}: all questions control an answer`);
  assert.equal(new Set(targets).size, items.length);
  for (const id of targets) assert.ok(html.includes(`id="${id}"`));
  assert.equal((html.match(/aria-expanded="false"/g) || []).length, items.length);
  console.log(`PASS ${label}: ${items.length} answers in initial HTML, matching schema, collapsed panels linked`);
}

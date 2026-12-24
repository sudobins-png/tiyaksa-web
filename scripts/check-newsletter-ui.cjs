const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const root = path.resolve(__dirname, '..');
function transpile(file, requireImpl = require, globals = {}) {
  const script = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React,
      esModuleInterop: true, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', 'React', ...Object.keys(globals), script)(mod, mod.exports, requireImpl, React, ...Object.values(globals));
  return mod.exports;
}
const { splitForNewsletter } = transpile('lib/seo/newsletterPlacement.ts');
let mockCfg = null; let snapshotValid = true;
const { getNewsletterUiConfig } = transpile('lib/seo/newsletterUi.ts', id => id === '@/lib/server/newsletter' ? { getNewsletterConfig: () => mockCfg, assertConsentSnapshots: async () => { if (!snapshotValid) throw Error('mismatch'); } } : require(id));
const { NewsletterSignup } = transpile('components/blog/NewsletterSignup.tsx', id => {
  if (id === '@/lib/analytics/metrika') return { trackNewsletterSubmitAccepted() {} };
  return require(id);
});
const repeated = (n) => 'текст '.repeat(n).trim();
const p = (n, extra = '') => '<p>' + repeated(n) + extra + '</p>';
function check(label, run) { run(); console.log('PASS', label); }

// A representative WP article with TOC, anchored headings, inline links,
// punctuation in attributes, table, a service note and embedded images.
const before = '<nav class="toc"><ul><li><a href="#one">Оглавление</a></li></ul></nav>' +
  '<h2 id="one">Заголовок</h2>' + p(75) +
  '<p>Абзац <strong>жирный</strong> <a href="/blog/example" title="a > b">' +
  repeated(64) + '</a> завершён.</p>';
const after = '\n<h3 id="next">Следующая часть</h3>' + p(90) +
  '<table><tbody><tr><td>' + repeated(50) + '</td></tr></tbody></table>' +
  '<div class="tiyaksa-note"><a href="/price">Цены</a></div>' +
  p(110, '<img src="https://example.test/a.jpg" alt="Фото" />');
const html = before + after;

check('Safe root paragraph at 35%; exact original concatenation, headings, links and TOC preserved', () => {
  const split = splitForNewsletter(html);
  assert.ok(split, 'expected a safe split');
  assert.equal(split.before, before);
  assert.equal(split.after, after);
  assert.equal(split.before + split.after, html);
  assert.match(split.before, /<a href="\/blog\/example" title="a > b">/);
});
check('Short or non-splittable article omitted', () => {
  assert.equal(splitForNewsletter(p(20).repeat(8)), null);
  assert.equal(splitForNewsletter('<div>' + p(60).repeat(10) + '</div>'), null);
});
check('Malformed or naked markup fails closed; no split inside list, table, or container', () => {
  assert.equal(splitForNewsletter('<div>' + html), null);
  assert.equal(splitForNewsletter('<span>' + html + '</span>'), null);
  assert.equal(splitForNewsletter('необёрнутый текст ' + html), null);
  assert.equal(splitForNewsletter('<p>' + repeated(90) + '<br>' + repeated(50) + '</div>' + after), null);
  const wrapped = '<h2 id="a">Заголовок</h2>' + p(15) +
    '<ul><li>' + repeated(120) + '</li></ul>' + p(160) + p(90);
  assert.equal(splitForNewsletter(wrapped), null);
});
check('Avoid placing newsletter adjacent to an existing commercial note', () => {
  const note = '<div class="tiyaksa-note"><a href="/price">Смета</a></div>';
  assert.equal(splitForNewsletter(before + note + after), null);
});
(async () => {
  assert.equal(await getNewsletterUiConfig(), null);
  mockCfg = { data:{version:'v-data'}, email:{version:'v-mail'} };
  assert.deepEqual(await getNewsletterUiConfig(), {dataConsentVersion:'v-data',consentVersion:'v-mail'});
  snapshotValid = false;
  assert.equal(await getNewsletterUiConfig(), null);
  console.log('PASS UI gate fails closed for missing config or mismatched snapshots');
})().catch(err => { console.error(err); process.exitCode = 1; });
check('Accessible SSR form: labeled email, one unchecked required PD consent and explicit subscribe action and disabled until hydration', () => {
  const markup = renderToStaticMarkup(React.createElement(NewsletterSignup, { sourceSlug:'osveshchenie-v-vannoy', dataConsentVersion:'v-data', consentVersion:'v-mail' }));
  assert.match(markup, /aria-labelledby="newsletter-title"/);
  assert.match(markup, /<span class="sr-only">Электронная почта<\/span>/);
  assert.match(markup, /<fieldset disabled=""/);
  assert.match(markup, /method="post" action="\/api\/newsletter\/subscribe"/);
  assert.match(markup, /type="email"[^>]+required=""/);
  assert.equal((markup.match(/type="checkbox"/g)||[]).length, 1);
  assert.match(markup, /name="dataConsent" value="yes"/);
  assert.doesNotMatch(markup, /name="consent"/);
  assert.match(markup, /name="requestAction" value="request-checklist"/);
  assert.match(markup, /Подписаться и получить чек-лист/);
  assert.doesNotMatch(markup, /Письма о ремонте раз в неделю|Чек-лист откроется после подтверждения/);
  assert.doesNotMatch(markup, /\bchecked=/);
  assert.match(markup, /href="\/newsletter\/data-consent"/);
  assert.doesNotMatch(markup, /href="\/newsletter\/mailing-consent"/);
  assert.match(markup, /role="status" aria-live="polite"/);
  assert.match(markup, /ym-hide-content/);
  assert.match(markup, /ym-disable-keys/);
});
check('Adaptive CSS: single-column mobile form, min-width protection, desktop flex, dashed border and visible keyboard focus', () => {
  const css = fs.readFileSync(path.join(root, 'app/globals.css'), 'utf8');
  assert.match(css, /\.tx-subscribe\s*\{[^}]*outline: 2px dashed #77967b/);
  assert.match(css, /\.tx-nl-row\s*\{ display: flex;/);
  assert.match(css, /@media \(max-width: 600px\)\s*\{[\s\S]*\.tx-nl-row\s*\{ display: grid; grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(css, /\.tx-nl-row input\[type=email\]:focus-visible/);
  assert.match(css, /\.tx-nl-consent input:focus-visible/);
});
async function testSubmit(status, expectedMessage, values = {}) {
  const calls = [];
  const setters = [];
  let resets = 0;
  let goals = 0;
  let reported = 0;
  const ref = { current: false };
  const reactMock = {
    ...React,
    useState(initial) {
      const index = setters.length;
      const slot = { value: index === 0 ? true : initial };
      setters.push(slot);
      return [slot.value, value => { slot.value = value; }];
    },
    useRef() { return ref; },
    useEffect() {},
  };
  const formValues = { email:'  preview@example.test  ', dataConsent:'yes', action:'request-checklist', ...values };
  const { NewsletterSignup: Mocked } = transpile('components/blog/NewsletterSignup.tsx', id => {
    if (id === '@/lib/analytics/metrika') return { trackNewsletterSubmitAccepted() { goals++; } };
    if (id === 'react') return reactMock;
    return require(id);
  }, {
    FormData: class { get(key) { return formValues[key] || null; } },
    fetch: async (url, opts) => { calls.push({ url, opts }); return { status }; },
  });
  const tree = Mocked({sourceSlug:'osveshchenie-v-vannoy', dataConsentVersion:'v-data', consentVersion:'v-mail'});
  function findForm(node) {
    if (!node || typeof node !== 'object') return null;
    if (node.type === 'form') return node;
    for (const child of React.Children.toArray(node.props?.children)) {
      const found = findForm(child);
      if (found) return found;
    }
    return null;
  }
  const submit = findForm(tree).props.onSubmit;
  const form = { checkValidity() { return true; }, reportValidity() { reported++; }, reset() { resets++; } };
  const event = { preventDefault() {}, currentTarget: form, nativeEvent:{submitter:formValues.action ? {name:'requestAction',value:formValues.action,form} : null} };
  const first = submit(event);
  const duplicate = submit(event);
  await Promise.all([first, duplicate]);
  if (!formValues.dataConsent || formValues.action!=='request-checklist') {
    assert.equal(calls.length, 0);
    assert.ok(reported > 0);
    assert.equal(goals, 0);
    return;
  }
  assert.equal(calls.length, 1, 'submitting during pending request must not repeat it');
  const { url, opts } = calls[0];
  assert.equal(url, '/api/newsletter/subscribe');
  assert.equal(opts.method, 'POST');
  assert.equal(opts.credentials, 'same-origin');
  assert.deepEqual(JSON.parse(opts.body), { email:'preview@example.test', dataConsent:true, requestAction:'request-checklist', sourceSlug:'osveshchenie-v-vannoy', dataConsentVersion:'v-data' });
  assert.match(setters[3].value, expectedMessage);
  assert.equal(goals, status === 202 ? 1 : 0);
  assert.equal(resets, status === 202 ? 1 : 0);
  assert.equal(setters[2].value, status === 202);
  assert.equal(setters[1].value, false);
  assert.equal(setters[4].value, status === 409);
}
(async()=>{
  await testSubmit(202, /Проверьте почту/);
  await testSubmit(400, /Проверьте email/);
  await testSubmit(409, /Обновите страницу, перечитайте/);
  await testSubmit(429, /Слишком много попыток/);
  await testSubmit(503, /Не удалось принять/);
  await testSubmit(202, /ignored/, {dataConsent:''});
  await testSubmit(202, /ignored/, {action:''});
  console.log('PASS mock API: 202/400/409/429/503, explicit submitter action and PD consent enforcement, no duplicate in-flight submission');
  console.log('Newsletter UI tests completed. No network calls.');
})().catch(err => {console.error(err); process.exitCode = 1;});

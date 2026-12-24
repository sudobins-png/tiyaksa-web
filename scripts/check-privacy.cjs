const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const ts = require(path.join(root, 'node_modules/typescript'));
const { webcrypto } = require('node:crypto');
function createEnv(storage = new Map(), blocked = false) {
  const files = new Map();
  const events = new EventTarget();
  const network = { calls: [], handler: async (body) => ({ ok: true, json: async () => ({ receiptId: body.id, decision: body.decision, version: body.version, receivedAt: new Date().toISOString() }) }) };
  const fetch = async (_url, options) => { const body = JSON.parse(options.body); network.calls.push(body); return network.handler(body); };
  const window = { crypto: webcrypto, location: { href: 'https://tiyaksa.ru/?utm_source=yandex&utm_content=new&yclid=123&phone=private#x', origin: 'https://tiyaksa.ru' },
    dispatchEvent: events.dispatchEvent.bind(events) };
  Object.defineProperty(window.location, 'search', { get: () => new URL(window.location.href).search });
  const document = { referrer: 'https://yandex.ru/search/?text=private',
    createElement: () => ({ remove() { files.delete(this.id); } }),
    getElementById: id => files.get(id), head: { appendChild: el => files.set(el.id, el) } };
  const localStorage = {
    getItem: k => { if (blocked === true) throw Error('blocked'); return storage.get(k) ?? null; },
    setItem: (k,v) => { if (blocked) throw Error('blocked'); storage.set(k,v); },
    removeItem: k => { if (blocked === true) throw Error('blocked'); storage.delete(k); },
  };
  const context = vm.createContext({ window, document, localStorage, URL, URLSearchParams, Event, Date, console, fetch, AbortController, setTimeout, clearTimeout });
  const cache = new Map();
  function load(file) {
    file = path.resolve(file);
    if (cache.has(file)) return cache.get(file).exports;
    const mod = { exports: {} }; cache.set(file, mod);
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
    const run = vm.runInContext(`(function(require,module,exports){${code}\n})`, context, { filename: file });
    run(id => load(path.join(root, id.replace(/^@\//, '')) + '.ts'), mod, mod.exports);
    return mod.exports;
  }
  return { window, document, storage, files, network,
    config: load(path.join(root,'lib/config/privacy.ts')),
    consent: load(path.join(root,'lib/analytics/consent.ts')),
    metrika: load(path.join(root,'lib/analytics/metrika.ts')),
    utm: load(path.join(root,'lib/utils/utm.ts')),
    form: load(path.join(root,'lib/server/formConsent.ts')) };
}
(async () => {
let checks = 0;
const check = async (label, fn) => { await fn(); checks++; console.log('PASS', label); };
const e = createEnv(new Map([['cookie_accepted','1']]));
await check('No counter and no persistent campaign storage before a new consent', async () => {
  assert.equal(e.consent.getAnalyticsDecision(), null);
  e.utm.captureUtmParams(); e.metrika.syncMetrika();
  assert.equal(e.files.size, 0); assert.equal(e.window.ym, undefined);
  assert.equal(e.storage.has('tiyaksa_utm'), false);
  assert.equal(e.utm.getStoredUtmParams().utm_source, 'yandex');
});
await check('Delayed consent preserves entry URL, UTM, yclid and referrer without private query fields', async () => {
  e.window.location.href='https://tiyaksa.ru/price';
  await e.consent.setAnalyticsDecision('accepted'); e.utm.captureUtmParams(); e.metrika.syncMetrika();
  const q = e.window.ym.a;
  assert.equal(q[0][1], 'init'); assert.equal(q[0][2].defer, true);
  assert.equal(q[1][1], 'hit');
  assert.match(q[1][2], /utm_source=yandex/); assert.match(q[1][2], /yclid=123/);
  assert.doesNotMatch(q[1][2], /private|phone|#x/);
  assert.equal(q[1][3].referer, 'https://yandex.ru/search/');
  assert.equal(q[2][2], 'https://tiyaksa.ru/price');
  assert.equal(e.files.size,1); assert.equal(e.storage.has('tiyaksa_utm'),true);
});
await check('Repeated synchronization creates no duplicate initial hits or scripts', async () => {
  const n=e.window.ym.a.length; e.metrika.syncMetrika(); e.metrika.syncMetrika();
  assert.equal(e.window.ym.a.length,n); assert.equal(e.files.size,1);
});
await check('Withdrawing while the library downloads clears pending analytics events', async () => {
  await e.consent.setAnalyticsDecision('rejected'); e.utm.captureUtmParams(); e.metrika.syncMetrika();
  assert.equal(e.window.ym.a.length,0); assert.equal(e.storage.has('tiyaksa_utm'),false);
});
await check('Refusal prevents tracking on later routes, acceptance can resume and withdrawal destructs', async () => {
  e.window.location.href='https://tiyaksa.ru/blog'; e.metrika.syncMetrika();
  assert.equal(e.window.ym.a.length,0);
  e.files.get('tiyaksa-metrika').onload();
  await e.consent.setAnalyticsDecision('accepted'); e.metrika.syncMetrika();
  assert.equal(e.window.ym.a[0][1], 'init');
  await e.consent.setAnalyticsDecision('rejected'); e.metrika.syncMetrika();
  assert.equal(e.window.ym.a.at(-1)[1], 'destruct');
  const n=e.window.ym.a.length; e.window.location.href='https://tiyaksa.ru/quiz';e.metrika.syncMetrika();
  assert.equal(e.window.ym.a.length,n);
});
await check('Direct entries remain direct and personal offer tokens are redacted', async () => {
  assert.equal(e.metrika.analyticsUrl('',false),'');
  assert.equal(e.metrika.analyticsUrl('https://tiyaksa.ru/offer/secret-token?name=private'),'https://tiyaksa.ru/offer');
});
await check('Blocked storage still honors the choice for the current page', async () => {
  const b=createEnv(new Map(),true); await b.consent.setAnalyticsDecision('accepted'); b.metrika.syncMetrika();
  assert.equal(b.consent.getAnalyticsDecision(),'accepted');assert.equal(b.files.size,1);
});
await check('Expired, corrupted, future and old-version choices do not enable analytics', async () => {
  for (const value of ['broken', JSON.stringify({version:'old',decision:'accepted',decidedAt:Date.now()}), JSON.stringify({version:e.config.ANALYTICS_CONSENT_VERSION,decision:'accepted',decidedAt:Date.now()-181*86400000}), JSON.stringify({version:e.config.ANALYTICS_CONSENT_VERSION,decision:'accepted',decidedAt:Date.now()+86400000})]) {
    const b=createEnv(new Map([['tiyaksa_analytics_consent',value]])); b.metrika.syncMetrika(); assert.equal(b.files.size,0);
  }
});
await check('An existing valid acceptance starts a counter on a new document', async () => {
  const b=createEnv(new Map([['tiyaksa_analytics_consent',JSON.stringify({version:e.config.ANALYTICS_CONSENT_VERSION,decision:'accepted',decidedAt:Date.now(),serverSaved:true,receiptId:'11111111-1111-4111-8111-111111111111',serverReceivedAt:new Date().toISOString()})]]));
  b.metrika.syncMetrika();assert.equal(b.files.size,1);
});
await check('Cached old forms are not attributed to the new consent version', async () => {
  assert.equal(e.form.readFormConsent(undefined),undefined);assert.equal(e.form.readFormConsent('old'),undefined);
  assert.equal(e.form.readFormConsent('2026-11-24'),undefined);
  const receipt=e.form.readFormConsent(e.config.PERSONAL_DATA_CONSENT_VERSION);assert.equal(receipt.version,e.config.PERSONAL_DATA_CONSENT_VERSION);assert.equal(receipt.method,'submit_button');
});
await check('Fast navigation before the first UTM effect recovers the entry campaign', async () => {
  const b=createEnv(); b.metrika.captureLandingContext();
  b.window.location.href='https://tiyaksa.ru/price';
  assert.equal(b.utm.getStoredUtmParams().utm_content,'new');
  assert.equal(b.storage.has('tiyaksa_utm'),false);
});
await check('Acceptance waits for the server receipt and records no browsing data', async () => {
  const b=createEnv(); let finish;
  b.network.handler=body => new Promise(resolve => { finish=() => resolve({ok:true,json:async()=>({receiptId:body.id,version:body.version,decision:body.decision,receivedAt:new Date().toISOString()})}); });
  const pending=b.consent.setAnalyticsDecision('accepted');
  b.metrika.syncMetrika();assert.equal(b.files.size,0);assert.equal(b.consent.getAnalyticsDecision(),null);
  finish();await pending;b.metrika.syncMetrika();assert.equal(b.files.size,1);
  assert.deepEqual(Object.keys(b.network.calls[0]).sort(),['decision','id','version']);
});
await check('A server failure cannot enable analytics', async () => {
  const b=createEnv();b.network.handler=async()=>({ok:false});
  await assert.rejects(b.consent.setAnalyticsDecision('accepted'));
  b.metrika.syncMetrika();assert.equal(b.files.size,0);assert.equal(b.consent.getAnalyticsDecision(),null);
});
await check('A refusal works offline and retries the same receipt on a later visit', async () => {
  const b=createEnv();b.network.handler=async()=>{throw Error('offline');};
  await b.consent.setAnalyticsDecision('rejected');assert.equal(b.consent.getAnalyticsDecision(),'rejected');
  const originalId=b.network.calls[0].id;
  b.network.handler=async body=>({ok:true,json:async()=>({receiptId:body.id,version:body.version,decision:body.decision,receivedAt:new Date().toISOString()})});
  await b.consent.retryPendingAnalyticsDecision();
  assert.equal(b.network.calls[1].id,originalId);assert.equal(b.network.calls[1].decision,'rejected');
  assert.equal(JSON.parse(b.storage.get('tiyaksa_analytics_consent')).serverSaved,true);assert.equal(b.files.size,0);
});
await check('A later refusal wins over a delayed acceptance', async () => {
  const b=createEnv();let finish;
  b.network.handler=body=>body.decision==='accepted'?new Promise(resolve=>{finish=()=>resolve({ok:true,json:async()=>({receiptId:body.id,version:body.version,decision:body.decision,receivedAt:new Date().toISOString()})});}):Promise.resolve({ok:true,json:async()=>({receiptId:body.id,version:body.version,decision:body.decision,receivedAt:new Date().toISOString()})});
  const accept=b.consent.setAnalyticsDecision('accepted');await b.consent.setAnalyticsDecision('rejected');
  finish();await accept;b.metrika.syncMetrika();assert.equal(b.consent.getAnalyticsDecision(),'rejected');assert.equal(b.files.size,0);
  assert.equal(b.network.calls[1].previousReceiptId,b.network.calls[0].id);
});
await check('Another tab can withdraw while acceptance is awaiting the server', async () => {
  const b=createEnv();let finish;
  b.network.handler=body=>new Promise(resolve=>{finish=()=>resolve({ok:true,json:async()=>({receiptId:body.id,version:body.version,decision:body.decision,receivedAt:new Date().toISOString()})});});
  const pending=b.consent.setAnalyticsDecision('accepted');
  b.storage.set('tiyaksa_analytics_consent',JSON.stringify({version:b.config.ANALYTICS_CONSENT_VERSION,decision:'rejected',decidedAt:Date.now(),receiptId:'11111111-1111-4111-8111-111111111111'}));
  finish();await pending;assert.equal(b.consent.getAnalyticsDecision(),'rejected');
});
await check('Quota errors cannot restore a previous acceptance after refusal', async () => {
  const backing=new Map();const b=createEnv(backing);await b.consent.setAnalyticsDecision('accepted');
  const blocked=createEnv(backing,'write');await blocked.consent.setAnalyticsDecision('rejected');
  assert.equal(blocked.consent.getAnalyticsDecision(),'rejected');
  const reloaded=createEnv(backing);assert.notEqual(reloaded.consent.getAnalyticsDecision(),'accepted');
});
console.log(`Completed ${checks} checks without network requests or lead submissions.`);

})().catch(error => { console.error(error); process.exitCode = 1; });

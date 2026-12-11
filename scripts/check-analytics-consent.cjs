// Exercises the real endpoint and durable writer in an isolated temporary directory.
// Does not start an HTTP server or contact production services.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const ts = require(path.join(root, 'node_modules/typescript'));
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tiyaksa-consent-check-'));
const environment = { LEAD_LOG_DIR: directory, NODE_ENV: 'production' };
const context = vm.createContext({ Buffer, URL, process: { env: environment },
  console: { ...console, error() {} } });
const cache = new Map();
function load(file) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file).exports;
  const mod = { exports: {} }; cache.set(file, mod);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText;
  const run = vm.runInContext(`(function(require,module,exports){${code}\n})`, context, { filename: file });
  run(id => {
    if (id.startsWith('@/')) return load(path.join(root, id.slice(2)) + '.ts');
    if (id === 'next/server') return { NextResponse: { json: (body, options) => Response.json(body, options) } };
    if (id === 'zod') return require(path.join(root, 'node_modules/zod'));
    if (id.startsWith('node:')) return require(id);
    throw Error('Unsupported test import: '+id);
  }, mod, mod.exports);
  return mod.exports;
}
const { POST } = load(path.join(root,'app/api/analytics-consent/route.ts'));
const { ANALYTICS_CONSENT_VERSION: version } = load(path.join(root,'lib/config/privacy.ts'));
const { analyticsNoticeSnapshot } = load(path.join(root,'lib/analytics/notice.ts'));
const receipts = path.join(directory,'analytics-consents');
let checks = 0;
function choice(extra={}) { return { id: randomUUID(), decision:'accepted', version, ...extra }; }
function request(body, extra={}) {
  return new Request('https://tiyaksa.ru/api/analytics-consent', {
    method:'POST', headers:{ 'origin':'https://tiyaksa.ru','content-type':'application/json',...extra },
    body: typeof body==='string' ? body : JSON.stringify(body),
  });
}
async function check(label, fn) { await fn();checks++;console.log('PASS',label); }
(async()=>{
  const first = choice();let firstReceipt;
  await check('A valid choice is durably recorded with server time and no client PII',async()=>{
    const response=await POST(request(first,{'x-forwarded-for':'192.0.2.123','user-agent':'not-recorded'}));
    assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
    firstReceipt=await response.json();assert.equal(firstReceipt.receiptId,first.id);
    const stored=JSON.parse(fs.readFileSync(path.join(receipts,first.id+'.json'),'utf8'));
    assert.equal(stored.method,'banner_button');assert.equal(stored.decision,'accepted');
    assert.ok(Number.isFinite(Date.parse(stored.receivedAt)));
    assert.deepEqual(Object.keys(stored).sort(),['id','version','decision','previousReceiptId','receivedAt','method','documentHash'].sort());
    assert.doesNotMatch(JSON.stringify(stored),/192\.0\.2\.123|not-recorded|utm_|phone/);
    assert.equal(fs.statSync(path.join(receipts,first.id+'.json')).mode & 0o777,0o600);
  });
  await check('The exact shared notice and consent text are archived with a matching hash',async()=>{
    const snapshot=fs.readFileSync(path.join(receipts,'documents',version+'.json'),'utf8');
    assert.equal(snapshot,JSON.stringify(analyticsNoticeSnapshot()));
    const stored=JSON.parse(fs.readFileSync(path.join(receipts,first.id+'.json'),'utf8'));
    assert.equal(stored.documentHash,createHash('sha256').update(snapshot).digest('hex'));
  });
  await check('Retrying a choice returns the same receipt and original server time',async()=>{
    const response=await POST(request(first));assert.equal(response.status,200);
    assert.deepEqual(await response.json(),firstReceipt);
  });
  await check('A receipt cannot be overwritten with a different choice',async()=>{
    const response=await POST(request({...first,decision:'rejected'}));assert.equal(response.status,409);
    assert.equal(JSON.parse(fs.readFileSync(path.join(receipts,first.id+'.json'),'utf8')).decision,'accepted');
  });
  await check('A withdrawal creates a separate linked receipt',async()=>{
    const withdrawal=choice({decision:'rejected',previousReceiptId:first.id});
    assert.equal((await POST(request(withdrawal))).status,200);
    const saved=JSON.parse(fs.readFileSync(path.join(receipts,withdrawal.id+'.json'),'utf8'));
    assert.equal(saved.previousReceiptId,first.id);assert.equal(saved.decision,'rejected');
  });
  await check('Foreign, missing and cross-site browser origins are refused',async()=>{
    assert.equal((await POST(request(choice(),{origin:'https://example.com'}))).status,403);
    assert.equal((await POST(request(choice(),{origin:''}))).status,403);
    assert.equal((await POST(request(choice(),{'sec-fetch-site':'cross-site'}))).status,403);
  });
  await check('Old versions, PII fields, path traversal and invalid decisions are refused',async()=>{
    for (const body of [choice({version:'2026-11-24'}),choice({phone:'not-allowed'}),choice({id:'../../file'}),choice({decision:'yes'})]) {
      assert.equal((await POST(request(body))).status,400);
    }
  });
  await check('Invalid JSON, wrong content type and oversized bodies are bounded',async()=>{
    assert.equal((await POST(request('{broken'))).status,400);
    assert.equal((await POST(request(choice(),{'content-type':'text/plain'}))).status,415);
    assert.equal((await POST(request('x'.repeat(3000)))).status,413);
    assert.equal((await POST(request(choice(),{'content-length':'3000'}))).status,413);
  });
  await check('Changing published text without changing its version fails closed',async()=>{
    const file=path.join(receipts,'documents',version+'.json');const original=fs.readFileSync(file);
    fs.writeFileSync(file,'changed text');
    try{assert.equal((await POST(request(choice()))).status,503);}finally{fs.writeFileSync(file,original);}
  });
  await check('A disk failure never returns a successful receipt',async()=>{
    const blocked=path.join(directory,'not-a-directory');fs.writeFileSync(blocked,'x');environment.LEAD_LOG_DIR=blocked;
    try{assert.equal((await POST(request(choice()))).status,503);}finally{environment.LEAD_LOG_DIR=directory;}
  });
  await check('Repeated writes are rate limited before filling disk',async()=>{
    const body=choice();const ip={'x-forwarded-for':'192.0.2.200'};
    for(let i=0;i<30;i++)assert.equal((await POST(request(body,ip))).status,200);
    assert.equal((await POST(request(body,ip))).status,429);
  });
  console.log(`Completed ${checks} server receipt checks without network requests.`);
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>fs.rmSync(directory,{recursive:true,force:true}));

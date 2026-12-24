const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const source = require('node:fs').readFileSync(path.join(__dirname, '../lib/server/newsletter.ts'), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const mod = { exports: {} };
new Function('module', 'exports', 'require', code)(mod, mod.exports, require);
const { getNewsletterConfig, assertConsentSnapshots, reserveNewsletter, finishNewsletter, postToListmonk, allowNewsletterIp } = mod.exports;

(async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'tiyaksa-newsletter-test-'));
  const originalFetch = global.fetch;
  try {
    delete process.env.NEWSLETTER_ENABLED;
    assert.equal(getNewsletterConfig(), null);
    const hash = s => crypto.createHash('sha256').update(s).digest('hex');
    Object.assign(process.env, {
      NEWSLETTER_ENABLED:'true', NEWSLETTER_CONSENTS_APPROVED:'true', NEWSLETTER_CONSENT_FLOW:'pd-then-mailing-v1',
      NEWSLETTER_LIST_ID:'1', NEWSLETTER_LIST_UUID:'11111111-1111-4111-8111-111111111111',
      NEWSLETTER_BRIDGE_SECRET:'b'.repeat(64), NEWSLETTER_HMAC_SECRET:'a'.repeat(64),
      NEWSLETTER_DATA_CONSENT_VERSION:'test-data-v1', NEWSLETTER_EMAIL_CONSENT_VERSION:'test-email-v1',
      NEWSLETTER_DATA_CONSENT_SHA256:hash('Test data consent'), NEWSLETTER_EMAIL_CONSENT_SHA256:hash('Test email consent'),
      LEAD_LOG_DIR:temp,
    });
    delete process.env.NEWSLETTER_CONSENT_FLOW; assert.equal(getNewsletterConfig(),null);
    process.env.NEWSLETTER_CONSENT_FLOW='pd-then-mailing-v1';
    const cfg = getNewsletterConfig();
    assert.ok(cfg);
    const docs = path.join(cfg.directory, 'documents');
    await fs.mkdir(docs, { recursive:true });
    await fs.writeFile(path.join(docs,'data-test-data-v1.txt'),'Test data consent');
    await fs.writeFile(path.join(docs,'email-test-email-v1.txt'),'Test email consent');
    await assertConsentSnapshots(cfg);
    await assert.rejects(() => assertConsentSnapshots({...cfg,email:{...cfg.email,sha256:'c'.repeat(64)}}));
    const now = new Date('2026-12-24T12:00:00Z');
    const one = await reserveNewsletter(cfg,'first@example.invalid','blog-test',now,'request-checklist');
    assert.equal(one.kind,'new'); assert.equal(one.record.requestAction.action,'request-checklist'); assert.equal(one.record.requestAction.label,'Подписаться и получить чек-лист');
    await assert.rejects(() => reserveNewsletter(cfg,'bad@example.invalid','blog-test',now,'other'));
    await finishNewsletter(cfg,one.record,true);
    assert.equal((await reserveNewsletter(cfg,'first@example.invalid','blog-test',now,'request-checklist')).kind,'duplicate');
    for (let i=0;i<39;i++) assert.equal((await reserveNewsletter(cfg,'mock'+i+'@example.invalid','blog-test',now,'request-checklist')).kind,'new');
    assert.equal((await reserveNewsletter(cfg,'other@example.invalid','blog-test',now,'request-checklist')).kind,'limit');
    const boundary = {...cfg,directory:path.join(temp,'boundary')};
    const before = new Date('2026-12-31T23:59:30Z');
    for(let i=0;i<40;i++) assert.equal((await reserveNewsletter(boundary,'boundary'+i+'@example.invalid','blog-test',before,'request-checklist')).kind,'new');
    assert.equal((await reserveNewsletter(boundary,'midnight@example.invalid','blog-test',new Date('2027-01-01T00:01:00Z'),'request-checklist')).kind,'limit');
    assert.equal((await reserveNewsletter(boundary,'next-hour@example.invalid','blog-test',new Date('2027-01-01T01:01:00Z'),'request-checklist')).kind,'limit');
    assert.equal((await reserveNewsletter(boundary,'next-day@example.invalid','blog-test',new Date('2027-01-02T00:01:00Z'),'request-checklist')).kind,'new');
    console.log('PASS rolling caps cannot reset at year/month/day boundary');
    const content = await fs.readFile(path.join(cfg.directory,'2026-12.jsonl'),'utf8');
    assert.ok(!content.includes('@example.invalid'));
    assert.ok(content.includes('test-data-v1') && !content.includes('test-email-v1')); assert.equal(one.record.emailConsent,undefined);
    for (let i=0;i<6;i++) assert.ok(allowNewsletterIp('192.0.2.1',cfg.hmacKey,now.getTime()));
    assert.ok(!allowNewsletterIp('192.0.2.1',cfg.hmacKey,now.getTime()));

    let calls = [];
    let listType='double';
    let duplicate=false;
    global.fetch = async (url,opt) => {
      calls.push({url,opt});
      if (url.endsWith('/lists/1')) return new Response(JSON.stringify({data:{
        id:1,uuid:cfg.listUuid,type:'private',optin:listType,status:'active'
      }}),{status:200});
      assert.ok(url.endsWith('/subscribers'));
      assert.equal(opt.method,'POST');
      const body=JSON.parse(opt.body);
      assert.equal(body.preconfirm_subscriptions,false);
      assert.deepEqual(body.lists,[1]);
      return duplicate ? new Response('{}',{status:409}) : new Response(JSON.stringify({data:{id:123,lists:[{id:1,subscription_status:'unconfirmed'}]}}),{status:200});
    };
    assert.ok(await postToListmonk('new@example.invalid',cfg));
    assert.deepEqual(calls.map(x=>x.url),['http://127.0.0.1:19002/api/lists/1','http://127.0.0.1:19002/api/subscribers']);
    calls=[];duplicate=true;
    assert.ok(await postToListmonk('duplicate@example.invalid',cfg));
    assert.equal(calls.length,2); // never PUT/PATCH or opt-in resend
    calls=[];listType='single';
    assert.equal(await postToListmonk('blocked@example.invalid',cfg),false);
    assert.equal(calls.length,1);
    console.log('PASS config, both consent snapshots, persistent caps, duplicate/HMAC, IP cap, private DOI list, create-only 409 and no send to single opt-in');
  } finally { global.fetch=originalFetch; await fs.rm(temp,{recursive:true,force:true}); }
})().catch(err => { console.error(err); process.exitCode=1; });

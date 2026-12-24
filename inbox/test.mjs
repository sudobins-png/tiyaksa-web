// Isolated smoke test, no live credentials or external requests.
import { mkdtempSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { once } from 'node:events'
import http from 'node:http'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const dir=mkdtempSync('/tmp/tiyaksa-test-')
Object.assign(process.env,{INBOX_TEST:'1',INBOX_STORE:dir,LEAD_LOG_DIR:dir,TELEGRAM_BOT_TOKEN:'dummy',TELEGRAM_CHAT_ID:'test'})
const {cabinet,bridge}=await import('./server.mjs')
const {run,one,token,hashPassword,reserveLogin,idleMs,purgeExpired}=await import('./db.mjs')
const {notify}=await import('./notify.mjs')
const socket=dir+'/inbox/accept.sock'
mkdirSync(dir+'/inbox')
const serve=(server,path)=>new Promise((resolve,reject)=>server.once('error',reject).listen(path,resolve))
const close=async server=>{
  if (!server.listening) return
  const stopped=once(server,'close')
  server.close()
  server.closeAllConnections()
  await stopped
  assert(!server.listening)
}
try {
  await serve(bridge,socket)
  await serve(cabinet,{host:'127.0.0.1',port:0})
  const request=(path,form,cookie='',origin='https://tiyaksa.ru',extra={})=>new Promise((resolve,reject)=>{
    const req=http.request({host:'127.0.0.1',port:cabinet.address().port,path:'/cabinet/'+path,method:form?'POST':'GET',
      headers:{host:'tiyaksa.ru','x-forwarded-proto':'https',origin,cookie,'content-type':'application/x-www-form-urlencoded',...extra}},res=>{
      const chunks=[]
      res.on('data',c=>chunks.push(c))
      res.on('end',()=>resolve({code:res.statusCode,headers:res.headers,text:Buffer.concat(chunks).toString()}))
    })
    req.on('error',reject)
    req.end(form?new URLSearchParams(form).toString():undefined)
  })
  for(const path of ['','style.css','lead/1','file/1','unknown']){
    const r=await request(path)
    assert.match(r.headers['x-robots-tag'],/noindex, nofollow/)
    assert.equal(r.headers['cross-origin-resource-policy'],'same-origin')
    assert.equal(r.headers['referrer-policy'],'same-origin')
    assert.match(r.headers['content-security-policy'],/frame-ancestors 'none'/)
    assert.match(r.headers['cache-control'],/no-store/)
    if (!path) assert.match(r.text,/<meta name="robots" content="noindex, nofollow/)
  }
  assert.equal((await request('login',{},'',undefined,{'sec-fetch-site':'cross-site'})).code,403)
  assert.equal((await request('login',{password:'a'.repeat(2200)})).code,413)
  const now=Date.now()
  for(let i=0;i<12;i++) assert.equal(reserveLogin('trial','example'+i,now),0)
  assert.equal(reserveLogin('trial','new',now),600)
  for(let i=0;i<6;i++) assert.equal(reserveLogin('login'+i,'example',now),0)
  assert.equal(reserveLogin('login6','example',now),600)
  purgeExpired(now+600001)
  assert.equal(one('SELECT count(*) n FROM login_limits').n,0)
  console.log('PASS crawler directives, headers, request limits and persistent throttle expiry')
  const password=token(), salt=token()
  run('INSERT INTO staff VALUES(?,?,?)','test',salt,await hashPassword(password,salt))
  assert.equal((await request('lead/1')).code,401)
  assert.equal((await request('file/1')).code,401)
  assert.equal((await request('login',{login:'test',password:'incorrect'})).code,401)
  const login=await request('login',{login:'test',password})
  assert.equal(login.code,303)
  const header=login.headers['set-cookie'][0]
  assert.match(header,/Secure; HttpOnly; SameSite=Strict/)
  const cookie=header.split(';')[0]
  const blank=await request('',null,cookie)
  assert.match(blank.text,/Новых заявок пока нет/)
  assert.match(blank.headers['cache-control'],/no-store/)
  const csrf=blank.text.match(/name="csrf" value="([^"]+)"/)[1]
  assert.equal((await request('logout',{csrf},cookie,'https://elsewhere.invalid')).code,403)
  console.log('PASS sign-in, session, cache, origin and anonymous access')
  const pdf='%PDF-1.6 test'
  let submit
  if (process.env.WITH_SITE==='yes') {
    // tsx is unnecessary: load the project's real handlers with the installed TypeScript compiler.
    const require=createRequire(import.meta.url),ts=require('typescript'),fs=require('fs'),path=require('path')
    const modules=new Map()
    function load(file) {
      file=path.resolve(file)
      if(!fs.existsSync(file) || fs.statSync(file).isDirectory()) file=fs.existsSync(file+'.ts')?file+'.ts':file+'/index.ts'
      if(modules.has(file)) return modules.get(file)
      const exports={}
      modules.set(file,exports)
      const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText
      new Function('require','exports',js)(name=>name.startsWith('@/')?load(name.slice(2)):name.startsWith('.')?load(path.join(path.dirname(file),name)):require(name),exports)
      return exports
    }
    const version=load('lib/config/privacy').PERSONAL_DATA_CONSENT_VERSION
    submit=async(route,payload,file)=>{
      const fields={...payload,personalDataConsentVersion:version}
      let body=JSON.stringify(fields)
      if(file) {
        body=new FormData()
        for (const [k,v] of Object.entries(fields)) body.append(k,v)
        body.append('file',new Blob([file]),'sample.pdf')
      }
      return (await load('app/api/'+route+'/route').POST(new Request('https://tiyaksa.ru/api/'+route,{method:'POST',body}))).status
    }
    const quiz={name:'<test>',phone:'demo-contact',aptType:'Новостройка',fromQuiz:true,area:'30–50 м²'}
    for (let i=0;i<2;i++) assert.equal(await submit('lead',quiz),200)
    assert.equal(await submit('estimate',{name:'Test',phone:'demo-contact'},pdf),200)
    assert.equal(await submit('handoff',{messages:[{role:'user',content:'test transcript'}],contact:'test',reason:'asked_human',consent:true}),200)
    assert.match((await request('lead/1',null,cookie)).text,/tiyaksa.ru\/offer\//)
    assert.match((await request('lead/3',null,cookie)).text,/test transcript/)
    console.log('PASS real handlers: quiz, attachment, chat and duplicate submission')
  } else {
    for(const [route,file] of [['lead'],['lead'],['estimate','sample.pdf'],['handoff']]) {
      const code=await new Promise((resolve,reject)=>{
        const req=http.request({socketPath:socket,method:'POST',path:'/accept'},res=>{res.resume();resolve(res.statusCode)})
        req.on('error',reject)
        req.end(JSON.stringify({route,file,source:'test',name:'<test>',phone:'demo-contact'})+'\n'+(file?pdf:''))
      })
      assert.equal(code,201)
    }
  }
  assert.equal(one('SELECT COUNT(*) n FROM leads').n,3)
  const screen=(await request('',null,cookie)).text
  assert.match(screen,/&lt;test&gt;/)
  assert.doesNotMatch(screen,/<test>|metrika|webvisor|<script/)
  assert.equal((await request('file/2',null,cookie)).text,pdf)
  assert.equal((await request('file/2')).code,401)
  const edit={status:'contract',note:'test note',revision:0,csrf}
  assert.equal((await request('lead/2',{...edit,csrf:''},cookie)).code,403)
  assert.equal((await request('lead/2',edit,cookie)).code,303)
  assert.equal((await request('lead/2',edit,cookie)).code,409)
  assert.match((await request('?status=contract',null,cookie)).text,/Договор/)
  assert.match((await request('lead/2',null,cookie)).text,/test note/)
  const terminal={status:'closed',contact:todayForTest(),note:'review synthetic',revision:0,csrf,retentionReview:'no-contract-no-hold'}
  function todayForTest(){return new Date(Date.now()+3*3600000).toISOString().slice(0,10)}
  assert.equal((await request('lead/1',terminal,cookie)).code,303)
  assert.equal(one('SELECT count(*) n FROM retention_reviews WHERE id=1').n,1)
  assert.match((await request('lead/1',null,cookie)).text,/Ранее подтверждено/)
  const {retentionReview,...withoutReview}=terminal
  assert.equal((await request('lead/1',{...withoutReview,revision:1,note:'changed'},cookie)).code,303)
  assert.equal(one('SELECT count(*) n FROM retention_reviews WHERE id=1').n,0)
  assert.equal((await request('lead/2',{...terminal,revision:1},cookie)).code,400)
  console.log('PASS retention review explicit terminal/date, clears on change, no historical contract review')

  await notify(async()=>({ok:false}))
  assert.equal(one('SELECT attempts FROM leads WHERE id=1').attempts,1)
  run('UPDATE leads SET pending=0 WHERE id=1')
  let sent
  await notify(async(_,opts)=>{sent=opts.body;return {ok:true,json:async()=>({ok:true})}})
  assert.doesNotMatch(sent,/demo-contact|<test>|offer\/|sample.pdf|transcript/)
  assert.match(sent,/https:\/\/tiyaksa.ru\/cabinet\//)
  assert(one('SELECT notified FROM leads WHERE id=1').notified)
  assert.equal((await request('logout',{csrf},cookie)).code,303)
  assert.equal((await request('file/2',null,cookie)).code,401)
  const enter=async()=>{
    const r=await request('login',{login:'test',password})
    assert.equal(r.code,303)
    assert.match(r.headers['set-cookie'][0],/Max-Age=28800/)
    return r.headers['set-cookie'][0].split(';')[0]
  }
  const first=await enter(),second=await enter()
  const check=await request('',null,first)
  const allToken=check.text.match(/name="csrf" value="([^"]+)"/)[1]
  assert.equal((await request('logout',{csrf:allToken,scope:'all'},first)).code,303)
  assert.equal((await request('file/2',null,second)).code,401)
  const stale=await enter()
  run('UPDATE sessions SET seen=?',Date.now()-idleMs-1)
  assert.equal((await request('lead/1',null,stale)).code,401)
  purgeExpired()
  assert.equal(one('SELECT count(*) n FROM sessions').n,0)
  run('UPDATE login_limits SET attempts=6 WHERE bucket LIKE ?', 'ip:%')
  const limited=await request('login',{login:'test',password})
  assert.equal(limited.code,429)
  assert(+limited.headers['retry-after']>0)
  console.log('PASS logout everywhere, inactivity expiry and login throttling')
  await close(bridge)
  if (submit) assert.equal(await submit('lead',{name:'test'}),503)
  console.log('PASS download, status, conflict, failed delivery, retry, privacy, logout, closed bridge')
} finally {
  await close(bridge)
  await close(cabinet)
  assert(!existsSync(socket))
  rmSync(dir,{recursive:true,force:true})
  console.log('Stopped both test listeners')
}

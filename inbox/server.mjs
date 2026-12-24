import http from 'node:http'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { readFileSync, rmSync, chmodSync } from 'node:fs'
import { one, run, transaction, loginSession, digest, storeLead, event, idleMs, lifetimeMs, reserveLogin, purgeExpired } from './db.mjs'
import { list, signin, detail, today, stages } from './view.mjs'
import { notify } from './notify.mjs'

const css = readFileSync(new URL('./style.css',import.meta.url))
const origin='https://tiyaksa.ru'
const cookie='__Secure-tiyaksa_inbox'
let checking=0
let proxyIp, proxyUntil=0, resolving
// Docker assigns the proxy a new IP after recreation. Resolve its own service
// name, never a request header. The private import socket is independent.
async function trustedProxy(address) {
  if (process.env.INBOX_TEST==='1') return address==='127.0.0.1'
  if (Date.now()>=proxyUntil) {
    resolving ??= lookup('n8n-traefik-1',{family:4}).then(({address})=>{
      proxyIp=address
      proxyUntil=Date.now()+5000
    }).finally(()=>{resolving=undefined})
    await resolving
  }
  return address===proxyIp
}

async function body(req,limit) {
  if (Number(req.headers['content-length'])>limit) throw new RangeError('body limit')
  const parts=[]
  let size=0
  for await (const chunk of req) {
    size+=chunk.length
    if (size>limit) throw new RangeError('body limit')
    parts.push(chunk)
  }
  return Buffer.concat(parts)
}

function wrap(fn) {
  const server=http.createServer({requestTimeout:30000,headersTimeout:10000,connectionsCheckingInterval:5000,maxHeaderSize:16384},async(req,res)=>{
    const send=(code,text='',type='text/plain; charset=utf-8')=>{
      res.writeHead(code,{'Content-Type':type})
      res.end(text)
    }
    res.setHeader('Cache-Control','private, no-store, max-age=0')
    res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive, nosnippet, noimageindex')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Cross-Origin-Opener-Policy','same-origin')
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=(), usb=()')
    res.setHeader('X-DNS-Prefetch-Control','off')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    // Native forms must send a same-origin Origin header to pass CSRF checks.
    res.setHeader('Referrer-Policy','same-origin')
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
    try { await fn(req,res,send) }
    catch (err) {
      if (!res.headersSent && err instanceof RangeError && err.message==='body limit') return send(413)
      console.error('Cabinet request failed')
      if (!res.headersSent) send(503,'Сервис временно недоступен')
      else res.destroy()
    }
  })
  server.maxRequestsPerSocket=100
  server.setTimeout(30000)
  return server
}

export const cabinet=wrap(async(req,res,send)=>{
  const page=(code,html)=>send(code,html,'text/html; charset=utf-8')
  const go=path=>{res.setHeader('Location',path);send(303)}
  const setSession=(value,ttl)=>res.setHeader('Set-Cookie',cookie+'='+value+'; Path=/cabinet; Secure; HttpOnly; SameSite=Strict; Max-Age='+ttl)
  if (!await trustedProxy(req.socket.remoteAddress)) return send(403)
  if (req.headers.host!=='tiyaksa.ru' || req.headers['x-forwarded-proto']!=='https') return send(403)
  let url
  try { url = new URL(req.url,origin) } catch { return send(400) }
  const path=url.pathname
  if (url.origin!==origin) return send(403)
  const post=req.method==='POST'
  if (!post && req.method!=='GET' && req.method!=='HEAD') return send(405)
  if (!post && path==='/cabinet/style.css') return send(200,css,'text/css; charset=utf-8')
  let form
  if (post) {
    if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site']!=='same-origin') return send(403)
    if (req.headers.origin!==origin || req.headers['content-type']?.split(';')[0]!=='application/x-www-form-urlencoded') return send(403)
    form=new URLSearchParams((await body(req,path==='/cabinet/login'?2048:40000)).toString())
  }
  const now=Date.now()
  const cookies=req.headers.cookie?.split(/;\s*/).filter(x=>x.startsWith(cookie+'=')) || []
  if (cookies.length>1) return send(400)
  const key=digest(cookies[0]?.slice(cookie.length+1)||'')
  const session=one('SELECT login,csrf FROM sessions WHERE digest=? AND expires>? AND seen>?',key,now,now-idleMs)
  if (post && path==='/cabinet/login') {
    const ip=req.headers['x-forwarded-for']?.split(',').pop().trim()||req.socket.remoteAddress
    if (!isIP(ip)) return send(400)
    const login=(form.get('login')||'').trim().toLowerCase()
    const password=form.get('password')||''
    const wait=checking>=3 ? 5 : reserveLogin(login,ip)
    if (wait) {
      res.setHeader('Retry-After',wait)
      return page(429,signin('Слишком много попыток. Попробуйте через '+wait+' с.'))
    }
    if (!/^[a-z][a-z0-9._-]{2,31}$/.test(login) || !password || password.length>128)
      return page(401,signin('Проверьте логин и пароль.'))
    let secret
    checking++
    try {secret=await loginSession(login,password)}
    finally {checking--}
    if (!secret) return page(401,signin('Проверьте логин и пароль.'))
    run('DELETE FROM sessions WHERE digest=?',key)
    run('UPDATE login_limits SET attempts=max(0,attempts-1) WHERE bucket IN (?,?)','ip:'+digest(ip),'global')
    setSession(secret,lifetimeMs/1000)
    return go('/cabinet/')
  }
  if (!session) return !post && ['/cabinet','/cabinet/'].includes(path) ? page(200,signin()) : send(401,'Войдите на tiyaksa.ru/cabinet/')
  if (post && form.get('csrf')!==session.csrf) return send(403)
  run('UPDATE sessions SET seen=? WHERE digest=?',now,key)
  if (post && path==='/cabinet/logout') {
    if (form.get('scope')==='all') run('DELETE FROM sessions WHERE login=?',session.login)
    else run('DELETE FROM sessions WHERE digest=?',key)
    setSession('',0)
    return go('/cabinet/')
  }
  if (!post && ['/cabinet','/cabinet/'].includes(path)) return page(200,list(session,url))
  const match=path.match(/^\/cabinet\/(lead|file)\/([1-9]\d{0,12})$/)
  if (!match) return send(404)
  const id=Number(match[2])
  const row=one('SELECT * FROM leads WHERE id=?',id)
  if (!row) return send(404)
  if (match[1]==='file') {
    if (post) return send(405)
    const file=one('SELECT bytes FROM files WHERE id=?',id)
    const name=JSON.parse(row.payload).file
    if (!file || !name) return send(404)
    event(id,session.login,'download')
    res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(name))
    return send(200,Buffer.from(file.bytes),'application/octet-stream')
  }
  if (!post) {
    event(id,session.login,'open')
    return page(200,detail(session,row,url.searchParams.has('saved')))
  }
  const status=form.get('status'),contact=form.get('contact')||'',note=form.get('note')||''
  if (!stages.has(status) || note.length>3000 || (contact && (!/^\d{4}-\d\d-\d\d$/.test(contact) ||
      contact<today(row.created) || contact>today() || !Number.isFinite(Date.parse(contact)) ||
      new Date(contact).toISOString().slice(0,10)!==contact))) return send(400,'Проверьте поля и дату.')
  const review=form.get('retentionReview')==='no-contract-no-hold'
  if(review && (!['closed','spam'].includes(status)||!contact||row.status==='contract'||one("SELECT 1 FROM events WHERE id=? AND action='update:contract' LIMIT 1",id))) return send(400,'Для подтверждения срока укажите завершённый статус и дату последнего общения. Заявки с договором исключены.')
  const changed=transaction(()=>{
    const result=run('UPDATE leads SET status=?,contact=?,note=?,editor=?,revision=revision+1 WHERE id=? AND revision=?',
      status,contact,note,session.login,id,form.get('revision'))
    if (result.changes) {
      event(id,session.login,'update:'+status)
      run('DELETE FROM retention_reviews WHERE id=?',id)
      if(review){
        run('INSERT INTO retention_reviews VALUES(?,?,?,?,?)',id,Number(form.get('revision'))+1,contact,session.login,Date.now())
        event(id,session.login,'retention:reviewed')
      }
    }
    return result.changes
  })
  if (!changed) return send(409,'Заявка уже изменена. Обновите карточку перед сохранением.')
  go(path+'?saved=1')
})

// Only the Unix socket mounted into the public site accepts lead submissions.
// The HTTP listener routed by Traefik never exposes this endpoint.
export const bridge=wrap(async(req,res,send)=>{
  if (req.method!=='POST' || req.url!=='/accept') return send(404)
  const raw=await body(req,20*1024*1024+256*1024)
  const n=raw.indexOf(10)
  if (n<2 || n>256*1024) return send(400)
  const data=JSON.parse(raw.subarray(0,n).toString())
  const bytes=raw.subarray(n+1)
  if (!['lead','estimate','handoff'].includes(data.route) || typeof data.source!=='string' ||
      bytes.length>20*1024*1024 || Boolean(bytes.length)!==Boolean(data.file) ||
      (bytes.length && (data.route!=='estimate' || !/\.(pdf|jpg|jpeg|png|docx|xlsx)$/i.test(data.file)))) return send(400)
  storeLead(data,bytes)
  send(201,'ok')
})
if (process.env.INBOX_TEST!=='1') {
  const socket='/bridge/accept.sock'
  rmSync(socket,{force:true})
  bridge.listen(socket,()=>chmodSync(socket,0o600))
  cabinet.listen(8080,'0.0.0.0')
  purgeExpired()
  setInterval(()=>{try{purgeExpired()}catch{console.error('Session cleanup unavailable')}},60000)
  setInterval(()=>notify().catch(()=>console.error('Outbox unavailable')),5000)
}

import { one, run } from './db.mjs'

let busy = false
export async function notify(send = fetch) {
  if (busy) return
  const row = one('SELECT id,attempts FROM leads WHERE notified IS NULL AND pending<=? ORDER BY pending LIMIT 1', Date.now())
  if (!row) return
  busy=true
  try {
    const next = Date.now()+Math.min(3600,30*2**Math.min(row.attempts,7))*1000
    run('UPDATE leads SET pending=?, attempts=attempts+1 WHERE id=?',next,row.id)
    const {TELEGRAM_BOT_TOKEN:key,TELEGRAM_CHAT_ID:chat_id} = process.env
    if (!key || !chat_id) throw Error()
    const res = await send('https://api.telegram.org/bot'+key+'/sendMessage',{
      method:'POST', headers:{'Content-Type':'application/json'}, signal:AbortSignal.timeout(12000),
      body:JSON.stringify({chat_id,text:'Новая заявка · ТиЯКСа.Ремонт',reply_markup:{
        inline_keyboard:[[{text:'Открыть кабинет',url:'https://tiyaksa.ru/cabinet/'}]]
      }})
    })
    if (!res.ok || !(await res.json()).ok) throw Error()
    run('UPDATE leads SET notified=? WHERE id=?',Date.now(),row.id)
  } catch {
    console.error('Cabinet notification pending retry')
  } finally { busy=false }
}

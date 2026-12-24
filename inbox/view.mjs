import { all, one } from './db.mjs'

const html = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const time = date => new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}).format(date)
export const today = (now=Date.now()) => new Date(now+3*3600000).toISOString().slice(0,10)
export const stages = new Map([
  ['new','Новая'],['missed','Нет ответа'],['contact','На связи'],['visit','Замер назначен'],
  ['measured','Замер проведён'],['contract','Договор'],['closed','Отказ'],['spam','Спам']
])
const badge = status => `<span class="badge ${status}">${stages.get(status)}</span>`
const csrf = session => `<input type="hidden" name="csrf" value="${session.csrf}">`
const brand = '<a class="brand" href="/cabinet/"><i>Т</i>ТиЯКСа<span>.Ремонт</span></a>'
function page(body,session) {
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow, noarchive, nosnippet, noimageindex">
  <title>Заявки · ТиЯКСа.Ремонт</title><link rel="stylesheet" href="/cabinet/style.css"></head>
  <body>${session ? `<header><div>${brand}<form action="/cabinet/logout" method="post">${csrf(session)}${html(session.login)}<button class="light">Выйти</button><button class="light" name="scope" value="all">Выйти везде</button></form></div></header>` : ''}
  <main>${body}</main></body></html>`
}
export function signin(error='') {
  return page(`<section class="signin">${brand}<h1>Кабинет заявок</h1><p>Вход для сотрудников</p>
  ${error ? `<p class="warn" role="alert">${html(error)}</p>` : ''}
  <form method="post" action="/cabinet/login">
  <label>Логин<input name="login" required autofocus maxlength="32" autocomplete="username" autocapitalize="none"></label>
  <label>Пароль<input name="password" type="password" required maxlength="128" autocomplete="current-password"></label>
  <button>Войти</button></form></section>`)
}
export function list(session,url) {
  const filter=url.searchParams.get('status') || ''
  const selected=stages.has(filter) ? filter : ''
  const stats=new Map(all('SELECT status,COUNT(*) n FROM leads GROUP BY status').map(x=>[x.status,x.n]))
  const total=[...stats.values()].reduce((a,b)=>a+b,0)
  const count=selected ? stats.get(selected)||0 : total
  const last=Math.max(1,Math.ceil(count/30))
  const n=Math.max(1,Math.min(last,parseInt(url.searchParams.get('page'),10)||1))
  const rows=all("SELECT id,created,status,payload,notified FROM leads WHERE ?='' OR status=? ORDER BY id DESC LIMIT 30 OFFSET ?",selected,selected,(n-1)*30)
  const links=[['','Все'],...stages].map(([key,title])=>`<a ${selected===key?'aria-current="page"':''} href="/cabinet/?status=${key}">${title} <b>${key?stats.get(key)||0:total}</b></a>`).join('')
  const entries=rows.map(row=>{
    const d=JSON.parse(row.payload)
    return `<a class="row" href="/cabinet/lead/${row.id}"><span><small>№ ${row.id}</small>${time(row.created)}</span>
    <span><strong>${html(d.name||'Без имени')}</strong>${html(d.phone||'См. обращение')}</span>
    <span>${html(d.source)}<small>${html((d.params||d.file||d.message||'').slice(0,110))}</small></span>
    <span>${badge(row.status)}${row.notified?'':'<small>Уведомление в очереди</small>'}</span></a>`
  }).join('')
  const link=(i,text)=>`<a href="/cabinet/?status=${selected}&amp;page=${i}">${text}</a>`
  return page(`<div class="top"><h1>Заявки <small>${total}</small></h1><a class="light" href="/cabinet/?status=${selected}&amp;page=${n}">Обновить</a></div>
  <nav>${links}</nav><section class="list">${entries||`<div class="empty"><h2>${total?'Здесь пока нет заявок':'Новых заявок пока нет'}</h2><p>${total?'Выберите другой статус.':'Здесь появятся обращения с сайта, сметы и диалоги, переданные сотруднику.'}</p></div>`}</section>
  <footer>Время московское ${n>1?link(n-1,'← Назад'):''} ${last>1?n+' / '+last:''} ${n<last?link(n+1,'Дальше →'):''}</footer>`,session)
}
export function detail(session,row,saved) {
  const d=JSON.parse(row.payload)
  const retention=one('SELECT revision,contact,reviewed_at FROM retention_reviews WHERE id=?',row.id)
  const reviewed=retention?.revision===row.revision && retention.contact===row.contact
  const everContract=Boolean(one("SELECT 1 FROM events WHERE id=? AND action='update:contract' LIMIT 1",row.id))||row.status==='contract'
  const field=(k,v)=> v?`<dt>${k}</dt><dd>${html(v)}</dd>`:''
  const phone=/^\+?[\d ()-]{7,26}$/.test(d.phone||'') ? `<a href="tel:${d.phone.replace(/[ ()-]/g,'')}">${html(d.phone)}</a>` : html(d.phone)
  const offer=d.offerText?.match(/https:\/\/tiyaksa\.ru\/offer\/[A-Za-z0-9_-]+/)
  return page(`<a href="/cabinet/">← Все заявки</a>
  <div class="top"><h1>Заявка № ${row.id}</h1>${badge(row.status)}</div>
  ${saved?'<p role="status">Изменения сохранены</p>':''}
  <div class="cols"><div><section><h2>${html(d.name||'Без имени')}</h2>${phone||'Контакт не указан'}
  <dl>${field('Создана',time(row.created)+' МСК')}${field('Источник',d.source)}${field('Параметры',d.params)}
  ${field('Комментарий',d.message)}${field('Переписка',d.transcript)}${field('Метки',d.utm)}
  ${d.file?`<dt>Смета</dt><dd><a href="/cabinet/file/${row.id}">Скачать · ${html(d.file)}</a></dd>`:''}
  ${field('Согласие',d.consent?.version?'Версия '+d.consent.version+' · '+time(Date.parse(d.consent.receivedAt)):'Версия не подтверждена')}
  ${field('Уведомление',row.notified?'Отправлено · '+time(row.notified):'В очереди')}</dl></section>
  ${offer?`<section><h2>Расчёт для клиента</h2><textarea readonly rows="10" aria-label="Текст для клиента">${html(d.offerText)}</textarea><a target="_blank" rel="noreferrer" href="${html(offer[0])}">Открыть расчёт ↗</a></section>`:''}</div>
  <section><h2>Работа с заявкой</h2><form method="post" action="/cabinet/lead/${row.id}">${csrf(session)}
  <input type="hidden" name="revision" value="${row.revision}">
  <label>Статус<select name="status">${[...stages].map(([k,v])=>`<option value="${k}" ${k===row.status?'selected':''}>${v}</option>`).join('')}</select></label>
  <label>Последнее общение<input type="date" name="contact" value="${html(row.contact)}" min="${today(row.created)}" max="${today()}"></label>
  <label>Заметка для сотрудников<textarea rows="5" name="note" maxlength="3000">${html(row.note)}</textarea></label>
  <div class="retention-review"><h3>Срок хранения</h3>${everContract?'<p>По заявке был договор. Автоматическая очистка исключена.</p>':`<p>${reviewed?'Ранее подтверждено отсутствие договора и иных оснований хранения.':'Нет подтверждения для автоматической очистки.'} При изменении карточки подтверждение требуется заново.</p><label><input type="checkbox" name="retentionReview" value="no-contract-no-hold"> Подтверждаю: общение завершено, договор не заключался, нет спора, обязательства или иного законного основания хранения.</label>`}</div>
  <button>Сохранить</button></form><small>${row.editor?'Обновил '+html(row.editor):''}</small></section></div>`,session)
}

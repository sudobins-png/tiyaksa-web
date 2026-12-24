import { DatabaseSync } from 'node:sqlite'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { statfsSync } from 'node:fs'

process.umask(0o077)
const root = process.env.INBOX_STORE || '/store'
const db = new DatabaseSync(root + '/inbox.sqlite')
db.exec(`
 PRAGMA busy_timeout=5000;
 PRAGMA journal_mode=WAL;
 PRAGMA synchronous=FULL;
 PRAGMA foreign_keys=ON;
 PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS staff (
   login TEXT PRIMARY KEY, salt TEXT NOT NULL, verifier BLOB NOT NULL
 );
 CREATE TABLE IF NOT EXISTS sessions (
   digest TEXT PRIMARY KEY, login TEXT REFERENCES staff ON DELETE CASCADE,
   csrf TEXT, expires INTEGER, seen INTEGER
 );
 CREATE TABLE IF NOT EXISTS login_limits (
   bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, until INTEGER NOT NULL
 );
 CREATE INDEX IF NOT EXISTS limits_expiry ON login_limits(until);
 CREATE TABLE IF NOT EXISTS leads (
   id INTEGER PRIMARY KEY AUTOINCREMENT, created INTEGER NOT NULL,
   fingerprint TEXT NOT NULL, payload TEXT NOT NULL, status TEXT DEFAULT 'new',
   contact TEXT DEFAULT '', note TEXT DEFAULT '', editor TEXT DEFAULT '', revision INTEGER DEFAULT 0,
   attempts INTEGER DEFAULT 0, pending INTEGER NOT NULL, notified INTEGER
 );
 CREATE INDEX IF NOT EXISTS duplicates ON leads(fingerprint,created);
 CREATE INDEX IF NOT EXISTS outbox ON leads(notified,pending);
 CREATE TABLE IF NOT EXISTS files (
   id INTEGER PRIMARY KEY REFERENCES leads ON DELETE CASCADE, bytes BLOB NOT NULL
 );
 CREATE TABLE IF NOT EXISTS events (
   id INTEGER REFERENCES leads ON DELETE CASCADE, login TEXT, at INTEGER, action TEXT
 );
 CREATE TABLE IF NOT EXISTS retention_reviews (
   id INTEGER PRIMARY KEY REFERENCES leads ON DELETE CASCADE,
   revision INTEGER NOT NULL, contact TEXT NOT NULL, reviewer TEXT NOT NULL, reviewed_at INTEGER NOT NULL
 );
`)
export const one = (q, ...args) => db.prepare(q).get(...args)
export const all = (q, ...args) => db.prepare(q).all(...args)
export const run = (q, ...args) => db.prepare(q).run(...args)
export function transaction(fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
export const token = () => randomBytes(32).toString('base64url')
export const digest = s => createHash('sha256').update(s).digest('hex')
export const idleMs = 30 * 60000
export const lifetimeMs = 8 * 3600000
export function purgeExpired(now=Date.now()) {
  run('DELETE FROM sessions WHERE expires<=? OR seen<=?',now,now-idleMs)
  run('DELETE FROM login_limits WHERE until<=?',now)
}

// Count attempts before doing the expensive password check. Do not retain IPs,
// attempted usernames or passwords in the table. The global limit bounds its size.
export function reserveLogin(login,ip,now=Date.now()) {
  const keys = [['ip:'+digest(ip),6], ['account:'+digest(login),12], ['global',60]]
  return transaction(()=>{
    purgeExpired(now)
    for (const [bucket,max] of keys) {
      const current=one('SELECT attempts,until FROM login_limits WHERE bucket=?',bucket)
      if (current && current.attempts>=max) return Math.ceil((current.until-now)/1000)
    }
    for (const [bucket] of keys) {
      run('INSERT INTO login_limits VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1',
        bucket,now+600000)
    }
    return 0
  })
}
const derive = promisify(scrypt)
export const hashPassword = (password,salt) =>
  derive(password,salt,64,{N: 32768, r:8, p:3, maxmem: 64*1024*1024})
export async function loginSession(login,password) {
  const account = one('SELECT * FROM staff WHERE login=?',login)
  const verifier = await hashPassword(password,account?.salt ?? token())
  if (!account || !timingSafeEqual(account.verifier,verifier)) return null
  const secret = token(), now = Date.now()
  // Do not create a session if the credentials changed while scrypt was running.
  return transaction(()=>{
    const result = run('INSERT INTO sessions SELECT ?,login,?,?,? FROM staff WHERE login=? AND salt=?',
      digest(secret),token(),now+lifetimeMs,now,login,account.salt)
    if (!result.changes) return null
    run('DELETE FROM login_limits WHERE bucket=?','account:'+digest(login))
    run('DELETE FROM sessions WHERE login=? AND digest NOT IN (SELECT digest FROM sessions WHERE login=? ORDER BY expires DESC, rowid DESC LIMIT 3)',login,login)
    return secret
  })
}
export function checkpointDeletedPages() { return one('PRAGMA wal_checkpoint(TRUNCATE)') }
export function event(id,login,action) {
  run('INSERT INTO events VALUES(?,?,?,?)',id,login,Date.now(),action)
}
export function storeLead(data,bytes) {
  // Derived offer text contains a fresh URL. Consent timestamps also vary on retry.
  const comparable = {...data,offerText:undefined,consent:data.consent?.version}
  const fingerprint = createHash('sha256').update(JSON.stringify(comparable)).update(bytes).digest('hex')
  const now=Date.now()
  const disk=statfsSync(root)
  if (disk.bavail * disk.bsize < 1024**3 + 4*bytes.length) throw Error('low space')
  return transaction(() => {
    const old = one('SELECT id FROM leads WHERE fingerprint=? AND created>?',fingerprint,now-300000)
    if (old) return old.id
    const id = run('INSERT INTO leads(created,fingerprint,payload,pending) VALUES(?,?,?,?)',
      now,fingerprint,JSON.stringify(data),now).lastInsertRowid
    if (bytes.length) run('INSERT INTO files VALUES(?,?)',id,bytes)
    return id
  })
}

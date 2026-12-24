import {mkdtempSync,rmSync} from 'node:fs'
import assert from 'node:assert/strict'
const directory=mkdtempSync('/tmp/tiyaksa-retention-test-')
process.env.INBOX_STORE=directory
const {run,one}=await import('./db.mjs')
const {report,apply,cutoffFor}=await import('./retention.mjs')
const now=Date.parse('2026-12-24T05:00:00Z'),old=Date.parse('2026-09-01T10:00:00Z')
let id=0
function add({status='closed',contact='2026-09-24',offerText='',review=true,rev=0,reviewRev=rev,notified=old,contractEver=false}={}){
 id++;run('INSERT INTO leads(id,created,fingerprint,payload,status,contact,revision,pending,notified) VALUES(?,?,?,?,?,?,?,?,?)',id,old,'synthetic'+id,JSON.stringify({name:'synthetic',offerText}),status,contact,rev,old,notified)
 if(review)run('INSERT INTO retention_reviews VALUES(?,?,?,?,?)',id,reviewRev,contact,'synthetic-reviewer',now-1)
 if(contractEver)run('INSERT INTO events VALUES(?,?,?,?)',id,'synthetic',old,'update:contract')
 return id
}
try{
 const good=add();run('INSERT INTO files VALUES(?,?)',good,Buffer.from('synthetic file'));run('INSERT INTO events VALUES(?,?,?,?)',good,'synthetic',old,'update:closed')
 const keep=[add({status:'contact'}),add({status:'contract'}),add({contractEver:true}),add({offerText:'https://tiyaksa.ru/offer/synthetic'}),add({review:false}),add({contact:''}),add({contact:'2026-09-25'}),add({contact:'2026-09-26'}),add({contact:'2026-09-31'}),add({contact:'2026-08-31'}),add({rev:1,reviewRev:0}),add({notified:null})]
 assert.equal(cutoffFor(now),'2026-09-25');const before=report(now);assert.equal(before.candidate_count,1);assert.equal(before.total,13);assert.throws(()=>apply(now),/Verified backup/);assert.equal(one('SELECT count(*) n FROM leads').n,13)
 const result=apply(now,{backupVerified:true});assert.equal(result.deleted,1);assert.equal(result.wal_checkpoint_busy,0);assert.equal(one('SELECT count(*) n FROM files WHERE id=?',good).n,0);assert.equal(one('SELECT count(*) n FROM events WHERE id=?',good).n,0);assert.equal(one('SELECT count(*) n FROM retention_reviews WHERE id=?',good).n,0)
 for(const k of keep)assert.equal(one('SELECT count(*) n FROM leads WHERE id=?',k).n,1)
 assert.equal(apply(now,{backupVerified:true}).deleted,0)
 console.log('PASS synthetic retention: 90 full Moscow calendar days, review+revision, no contract ever, no active/unknown/offer/pending; dry report, backup prerequisite, attachment/events/review cascades, WAL checkpoint, idempotent. No production data.')
} finally {rmSync(directory,{recursive:true,force:true})}

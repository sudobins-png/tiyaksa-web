// Cabinet retention. Default is read-only aggregate report. Never print lead IDs/content.
import {one,all,run,transaction,checkpointDeletedPages} from './db.mjs'
import {today} from './view.mjs'

export function cutoffFor(now=Date.now()) {
  // Contact is a confirmed Moscow calendar date, not timestamp. Wait until
  // the full 90th day passes; never destroy before the actual contact time.
  return today(now-90*86400000)
}
const candidateSql=`SELECT l.id FROM leads l JOIN retention_reviews r ON r.id=l.id AND r.revision=l.revision AND r.contact=l.contact
WHERE l.status IN ('closed','spam') AND l.contact<>'' AND l.contact<?
 AND l.contact>=date(l.created/1000,'unixepoch','+3 hours')
 AND length(l.contact)=10 AND date(l.contact,'+0 days')=l.contact
 AND r.reviewed_at>=l.created AND r.reviewed_at<=?
 AND l.notified IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM events e WHERE e.id=l.id AND e.action='update:contract')
 AND (json_extract(l.payload,'$.offerText') IS NULL OR json_extract(l.payload,'$.offerText')='')`
export function report(now=Date.now()) {
 const cut=cutoffFor(now)
 return {
  cutoff_exclusive_moscow:cut,
  total:one('SELECT count(*) n FROM leads').n,
  missing_contact:one("SELECT count(*) n FROM leads WHERE contact='' OR contact IS NULL").n,
  active_or_contract:one("SELECT count(*) n FROM leads WHERE status NOT IN ('closed','spam')").n,
  contract_ever:one("SELECT count(DISTINCT id) n FROM events WHERE action='update:contract'").n,
  linked_offer:one("SELECT count(*) n FROM leads WHERE coalesce(json_extract(payload,'$.offerText'),'')<>''").n,
  terminal_old_without_review:one("SELECT count(*) n FROM leads l WHERE l.status IN ('closed','spam') AND l.contact<>'' AND l.contact<? AND NOT EXISTS(SELECT 1 FROM retention_reviews r WHERE r.id=l.id AND r.revision=l.revision AND r.contact=l.contact)",cut).n,
  candidate_count:all(candidateSql,cut,now).length,
 }
}
// Caller must independently verify a successful protected backup for current UTC day.
// This function is not invoked by report or by web requests.
export function apply(now=Date.now(), {backupVerified=false}={}) {
 if(!backupVerified) throw Error('Verified backup prerequisite missing')
 const count=transaction(()=>{
  const ids=all(candidateSql,cutoffFor(now),now)
  // Re-evaluate the exact revision/contact/status conditions inside the same
  // IMMEDIATE transaction. Cascades delete attachment/event/review records.
  let n=0
  for(const {id} of ids) n+=Number(run('DELETE FROM leads WHERE id=?',id).changes)
  return n
 })
 // secure_delete already ON; checkpoint so obsolete frames are truncated when
 // possible. Never treat a busy checkpoint as successful physical cleanup.
 const checkpoint=count?checkpointDeletedPages():{busy:0}
 return {deleted:count,wal_checkpoint_busy:Number(checkpoint.busy||0)}
}
if(import.meta.url===new URL(`file://${process.argv[1]}`).href){
 // CLI default/report only. Apply path explicitly gated by trusted root wrapper
 // and user-confirmed deployment; no external API endpoint.
 const args=process.argv.slice(2)
 if(args.length===0||args.join(' ')==='--report') console.log(JSON.stringify(report()))
 else if(args.join(' ')==='--apply --verified-backup' && process.env.INBOX_RETENTION_APPLY==='yes') console.log(JSON.stringify(apply(Date.now(),{backupVerified:true})))
 else { console.error('Retention command disabled or invalid');process.exitCode=2 }
}

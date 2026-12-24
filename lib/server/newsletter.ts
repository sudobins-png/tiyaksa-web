import { createHash, createHmac, randomUUID } from 'node:crypto';
import { mkdir, open, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const DAY_MS = 86400_000;
const HOUR_MS = 3600_000;
const MAX_ATTEMPTS_HOUR = 40;
const RATE_WINDOW = 600_000;
const MAX_ATTEMPTS_DAY = 40;
const MAX_ATTEMPTS_MONTH = 400;
const ipHits = new Map<string, { start: number; count: number }>();
let queue: Promise<void> = Promise.resolve();

type ConsentDoc = { version: string; sha256: string };
export type NewsletterConfig = {
  listUuid: string; listId: number; bridgeSecret: string; hmacKey: string; directory: string;
  data: ConsentDoc; email: ConsentDoc;
};
type Record = {
  id: string; emailHmac: string; event: 'attempt' | 'accepted' | 'failed';
  receivedAt: string; sourceSlug: string;
  dataConsent: ConsentDoc; emailConsent?: ConsentDoc;
  requestAction?: { action: 'request-checklist'; label: string; notice: string };
};

const safeVersion = /^[a-zA-Z0-9._-]{1,64}$/;
const sha256 = /^[a-f0-9]{64}$/i;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

// Intentionally disabled until the published consent texts, SMTP, and
// double-opt-in + unsubscribe flow have all been verified separately.
export function getNewsletterConfig(): NewsletterConfig | null {
  const e = process.env;
  const listId = Number(e.NEWSLETTER_LIST_ID);
  if (e.NEWSLETTER_ENABLED !== 'true' || e.NEWSLETTER_CONSENTS_APPROVED !== 'true' ||
      e.NEWSLETTER_CONSENT_FLOW !== 'pd-then-mailing-v1' ||
      !Number.isSafeInteger(listId) || listId < 1 ||
      !sha256.test(e.NEWSLETTER_BRIDGE_SECRET || '') ||

      !uuid.test(e.NEWSLETTER_LIST_UUID || '') ||
      !sha256.test(e.NEWSLETTER_HMAC_SECRET || '') ||
      !safeVersion.test(e.NEWSLETTER_DATA_CONSENT_VERSION || '') ||
      !safeVersion.test(e.NEWSLETTER_EMAIL_CONSENT_VERSION || '') ||
      !sha256.test(e.NEWSLETTER_DATA_CONSENT_SHA256 || '') ||
      !sha256.test(e.NEWSLETTER_EMAIL_CONSENT_SHA256 || '')) return null;
  return {
    listUuid: e.NEWSLETTER_LIST_UUID!, listId, bridgeSecret: e.NEWSLETTER_BRIDGE_SECRET!,
    hmacKey: e.NEWSLETTER_HMAC_SECRET!,
    directory: join(e.LEAD_LOG_DIR || '/app/data', 'newsletter-consents'),
    data: { version: e.NEWSLETTER_DATA_CONSENT_VERSION!, sha256: e.NEWSLETTER_DATA_CONSENT_SHA256!.toLowerCase() },
    email: { version: e.NEWSLETTER_EMAIL_CONSENT_VERSION!, sha256: e.NEWSLETTER_EMAIL_CONSENT_SHA256!.toLowerCase() },
  };
}

export async function readConsentSnapshot(cfg: NewsletterConfig, prefix: 'data' | 'email') {
  const doc = cfg[prefix];
  const body = await readFile(join(cfg.directory, 'documents', prefix + '-' + doc.version + '.txt'));
  if (createHash('sha256').update(body).digest('hex') !== doc.sha256) throw new Error('Newsletter consent snapshot mismatch');
  return body.toString('utf8');
}

export async function assertConsentSnapshots(cfg: NewsletterConfig) {
  await Promise.all([readConsentSnapshot(cfg, 'data'), readConsentSnapshot(cfg, 'email')]);
}

export function allowNewsletterIp(ip: string, key: string, now = Date.now()) {
  ipHits.forEach((v, k) => { if (now - v.start >= RATE_WINDOW) ipHits.delete(k); });
  const digest = createHmac('sha256', key).update(ip).digest('hex');
  const current = ipHits.get(digest) || { start: now, count: 0 };
  if (current.count >= 6 || (!ipHits.has(digest) && ipHits.size >= 2000)) return false;
  ipHits.set(digest, { ...current, count: current.count + 1 });
  return true;
}

function monthKey(date: Date) { return date.toISOString().slice(0, 7); }
async function records(directory: string, key: string): Promise<Record[]> {
  const content = await readFile(join(directory, key + '.jsonl'), 'utf8').catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return '';
    throw err;
  });
  return content.split('\n').filter(Boolean).map(line => JSON.parse(line) as Record);
}
async function append(directory: string, record: Record) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = await open(join(directory, monthKey(new Date(record.receivedAt)) + '.jsonl'), 'a', 0o600);
  try { await file.writeFile(JSON.stringify(record) + '\n', 'utf8'); await file.sync(); }
  finally { await file.close(); }
}

function serial<T>(fn: () => Promise<T>): Promise<T> {
  const result = queue.then(fn, fn);
  queue = result.then(() => undefined, () => undefined);
  return result;
}

export type ReserveResult = { kind: 'new'; record: Record } | { kind: 'duplicate' } | { kind: 'limit' };

// The site runs one Node process. Persistent monthly ledgers keep the cap
// and address deduplication through restarts. No plain e-mail, IP or payload
// is ever written to this audit ledger. A failed attempt still costs quota.
export function reserveNewsletter(cfg: NewsletterConfig, email: string, sourceSlug: string, now = new Date(), action: 'request-checklist'): Promise<ReserveResult> {
  if (action !== 'request-checklist') return Promise.reject(new Error('Invalid checklist request action'));
  return serial(async () => {
    const hash = createHmac('sha256', cfg.hmacKey).update(email).digest('hex');
    // Rolling windows across midnight and month boundaries. Read at most three
    // monthly ledger files, so a calendar boundary cannot reset the safety cap.
    const t = now.getTime();
    const months = new Set(Array.from({ length: 32 }, (_, i) => monthKey(new Date(t - i * DAY_MS))));
    const rows = (await Promise.all(Array.from(months).map(month => records(cfg.directory, month)))).flat();
    if (rows.some(row => !Number.isFinite(Date.parse(row.receivedAt)) || Date.parse(row.receivedAt) > t)) throw new Error('Invalid newsletter ledger clock');
    const recent = rows.filter(row => row.emailHmac === hash && t - Date.parse(row.receivedAt) < DAY_MS &&
      row.dataConsent.sha256 === cfg.data.sha256 && row.dataConsent.version === cfg.data.version && row.requestAction?.action === action);
    if (recent.some(row => row.event === 'accepted') ||
        recent.some(row => row.event === 'attempt' && t - Date.parse(row.receivedAt) < 15 * 60_000)) return { kind: 'duplicate' };
    const attempts = rows.filter(row => row.event === 'attempt');
    if (attempts.filter(row => t - Date.parse(row.receivedAt) < 31 * DAY_MS).length >= MAX_ATTEMPTS_MONTH ||
        attempts.filter(row => t - Date.parse(row.receivedAt) < DAY_MS).length >= MAX_ATTEMPTS_DAY ||
        attempts.filter(row => t - Date.parse(row.receivedAt) < HOUR_MS).length >= MAX_ATTEMPTS_HOUR) return { kind: 'limit' };
    const record: Record = {
      id: randomUUID(), emailHmac: hash, event: 'attempt', receivedAt: now.toISOString(), sourceSlug,
      dataConsent: cfg.data, requestAction: {action, label: 'Подписаться и получить чек-лист', notice: 'Что продумать до начала работ, чтобы не забыть важное.'},
    };
    await append(cfg.directory, record); // fail closed: record evidence before accepting contact.
    return { kind: 'new', record };
  });
}
export function finishNewsletter(cfg: NewsletterConfig, record: Record, accepted: boolean) {
  return serial(() => append(cfg.directory, { ...record, event: accepted ? 'accepted' : 'failed' }));
}

// The production Next.js container uses host networking. The Listmonk
// create-only bridge is bound to this exact private loopback endpoint, not Traefik.
// Listmonk v6.2's public API allows re-subscribing opted-out contacts.
// Instead, use the create-only private API with a narrowly scoped token.
// The duplicate-email 409 path does not update membership or send mail.
export async function postToListmonk(email: string, cfg: NewsletterConfig): Promise<boolean> {
  const base = 'http://127.0.0.1:19002/api';
  const headers = {
    'Authorization': 'Bearer ' + cfg.bridgeSecret,
    'Content-Type': 'application/json',
  };
  const timeout = AbortSignal.timeout(8000);
  const list = await fetch(base + '/lists/' + cfg.listId, {
    headers, cache: 'no-store', redirect: 'error', signal: timeout,
  });
  if (!list.ok) return false;
  const settings = await list.json() as { data?: { id?: number; uuid?: string; type?: string; optin?: string; status?: string } };
  if (settings.data?.id !== cfg.listId || settings.data.uuid !== cfg.listUuid ||
      settings.data.type !== 'private' || settings.data.optin !== 'double' || settings.data.status !== 'active') return false;

  const result = await fetch(base + '/subscribers', {
    method: 'POST', headers,
    body: JSON.stringify({
      email, name: 'Подписчик', status: 'enabled', lists: [cfg.listId],
      preconfirm_subscriptions: false,
    }),
    cache: 'no-store', redirect: 'error', signal: timeout,
  });
  if (result.status === 409) return true; // return same neutral response, preserve opt-out
  if (!result.ok) return false;
  const response = await result.json() as { data?: { id?: number; lists?: { id?: number; subscription_status?: string }[] } };
  // No confirmed membership should ever be created by this entry point.
  return Number.isSafeInteger(response.data?.id) &&
    Array.isArray(response.data?.lists) && response.data.lists.some(l => l.id === cfg.listId && l.subscription_status === 'unconfirmed');
}

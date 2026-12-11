import { ANALYTICS_CONSENT_VERSION } from '@/lib/config/privacy';

export const ANALYTICS_STORAGE_KEY = 'tiyaksa_analytics_consent';
export const ANALYTICS_CHANGED_EVENT = 'tiyaksa:analytics-changed';
export const ANALYTICS_SETTINGS_EVENT = 'tiyaksa:analytics-settings';
const MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Decision = 'accepted' | 'rejected';
interface ConsentRecord {
  version: string;
  decision: Decision;
  decidedAt: number;
  receiptId?: string;
  previousReceiptId?: string;
  serverSaved?: boolean;
  serverReceivedAt?: string;
}
let memoryRecord: ConsentRecord | null = null;
let memoryOnly = false;
let sequence = 0;
let pendingReceiptId: string | undefined;
let retry: Promise<void> | null = null;

function readRecord(): ConsentRecord | null {
  if (typeof window === 'undefined') return null;
  let record: ConsentRecord | null = memoryRecord;
  if (!memoryOnly) {
    try {
      const raw = localStorage.getItem(ANALYTICS_STORAGE_KEY);
      try { record = JSON.parse(raw || 'null'); } catch { return null; }
    } catch { /* Storage restrictions: honor the in-memory preference. */ }
  }
  if (!record || record.version !== ANALYTICS_CONSENT_VERSION ||
      !['accepted', 'rejected'].includes(record.decision) ||
      !Number.isFinite(record.decidedAt) || record.decidedAt > Date.now() ||
      Date.now() - record.decidedAt >= MAX_AGE_MS) return null;
  return record;
}

export function getAnalyticsDecision(): Decision | null {
  const record = readRecord();
  if (!record) return null;
  if (record.decision === 'accepted' && (record.serverSaved !== true ||
      !UUID.test(record.receiptId || '') || !Number.isFinite(Date.parse(record.serverReceivedAt || '')))) return null;
  return record.decision;
}

function applyRecord(record: ConsentRecord): void {
  memoryRecord = record;
  try {
    localStorage.setItem(ANALYTICS_STORAGE_KEY, JSON.stringify(record));
    localStorage.removeItem('cookie_accepted');
    memoryOnly = false;
  } catch {
    memoryOnly = true;
    // A full storage quota may still allow removal. Do not revive an older
    // persisted acceptance on reload after the visitor has refused.
    try { localStorage.removeItem(ANALYTICS_STORAGE_KEY); } catch { /* blocked storage */ }
  }
  window.dispatchEvent(new Event(ANALYTICS_CHANGED_EVENT));
}

function newId(): string | undefined {
  try { return window.crypto.randomUUID(); } catch { return undefined; }
}

async function sendRecord(record: ConsentRecord): Promise<ConsentRecord> {
  if (!record.receiptId) throw new Error('receipt id unavailable');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch('/api/analytics-consent', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store', keepalive: true,
      signal: controller.signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: record.receiptId, version: record.version,
        decision: record.decision, previousReceiptId: record.previousReceiptId }),
    });
    if (!response.ok) throw new Error('receipt not saved');
    const saved = await response.json();
    if (saved.receiptId !== record.receiptId || saved.version !== record.version ||
        saved.decision !== record.decision || !Number.isFinite(Date.parse(saved.receivedAt))) {
      throw new Error('invalid receipt response');
    }
    return { ...record, serverSaved: true, serverReceivedAt: saved.receivedAt };
  } finally { clearTimeout(timeout); }
}

export async function setAnalyticsDecision(decision: Decision): Promise<void> {
  const attempt = ++sequence;
  const before = readRecord();
  const record: ConsentRecord = {
    version: ANALYTICS_CONSENT_VERSION, decision, decidedAt: Date.now(),
    receiptId: newId(), previousReceiptId: pendingReceiptId || before?.receiptId,
    serverSaved: false,
  };
  pendingReceiptId = record.receiptId;
  // Refusing or withdrawing always stops analytics, even while offline.
  if (decision === 'rejected') applyRecord(record);
  try {
    const saved = await sendRecord(record);
    if (attempt !== sequence) return;
    const current = readRecord();
    // Do not undo a preference written by another tab while awaiting the server.
    const expectedId = decision === 'rejected' ? record.receiptId : before?.receiptId;
    if (current?.receiptId !== expectedId) return;
    applyRecord(saved);
  } catch (error) {
    if (decision === 'accepted' && attempt === sequence) throw error;
    // An unsaved refusal remains effective and is retried on the next visit.
  } finally {
    if (attempt === sequence) pendingReceiptId = undefined;
  }
}

export function retryPendingAnalyticsDecision(): Promise<void> {
  if (retry) return retry;
  const record = readRecord();
  if (!record || record.decision !== 'rejected' || record.serverSaved) return Promise.resolve();
  if (!record.receiptId) {
    record.receiptId = newId();
    applyRecord(record);
  }
  const attempt = sequence;
  retry = sendRecord(record).then((saved) => {
    if (attempt === sequence && readRecord()?.receiptId === record.receiptId) applyRecord(saved);
  }).catch(() => undefined).finally(() => { retry = null; });
  return retry;
}

export function openAnalyticsSettings(): void {
  window.dispatchEvent(new Event(ANALYTICS_SETTINGS_EVENT));
}

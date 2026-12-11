import { createHash } from 'node:crypto';
import { mkdir, open, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { ANALYTICS_CONSENT_VERSION } from '@/lib/config/privacy';
import { analyticsNoticeSnapshot } from '@/lib/analytics/notice';

export interface AnalyticsChoice {
  id: string;
  version: string;
  decision: 'accepted' | 'rejected';
  previousReceiptId?: string;
}

export class ReceiptConflict extends Error {}

async function writeOnce(path: string, value: string): Promise<string> {
  const file = await open(path, 'wx', 0o600).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'EEXIST') return null;
    throw error;
  });
  if (!file) return readFile(path, 'utf8');
  try {
    await file.writeFile(value, 'utf8');
    await file.sync();
    return value;
  } catch (error) {
    // Remove only the incomplete new file created by this request.
    await unlink(path).catch(() => undefined);
    throw error;
  } finally { await file.close(); }
}

export async function saveAnalyticsChoice(choice: AnalyticsChoice) {
  const directory = join(process.env.LEAD_LOG_DIR || '/app/data', 'analytics-consents');
  const documents = join(directory, 'documents');
  await mkdir(documents, { recursive: true, mode: 0o700 });
  const canonical = JSON.stringify(analyticsNoticeSnapshot());
  const hash = createHash('sha256').update(canonical).digest('hex');
  const archived = await writeOnce(join(documents, `${ANALYTICS_CONSENT_VERSION}.json`), canonical);
  if (archived !== canonical) throw new Error('analytics consent version text changed');
  const receipt = {
    id: choice.id, version: choice.version, decision: choice.decision,
    previousReceiptId: choice.previousReceiptId || null,
    receivedAt: new Date().toISOString(), method: 'banner_button', documentHash: hash,
  };
  const saved = JSON.parse(await writeOnce(join(directory, `${choice.id}.json`), JSON.stringify(receipt)));
  if (saved.id !== receipt.id || saved.version !== receipt.version ||
      saved.decision !== receipt.decision || saved.previousReceiptId !== receipt.previousReceiptId ||
      saved.documentHash !== hash) throw new ReceiptConflict('receipt id already used');
  if (typeof saved.receivedAt !== 'string' || !Number.isFinite(Date.parse(saved.receivedAt))) {
    throw new Error('invalid saved receipt');
  }
  return { receiptId: saved.id as string, version: saved.version as string,
    decision: saved.decision as 'accepted' | 'rejected', receivedAt: saved.receivedAt as string };
}

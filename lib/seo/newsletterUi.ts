import { assertConsentSnapshots, getNewsletterConfig } from '@/lib/server/newsletter';

/** Fail closed: the form renders only when the backend configuration and
 * exact two approved consent snapshots are present and validated. */
export async function getNewsletterUiConfig(): Promise<{ dataConsentVersion: string; consentVersion: string } | null> {
  const cfg = getNewsletterConfig();
  if (!cfg) return null;
  try { await assertConsentSnapshots(cfg); }
  catch { return null; }
  return { dataConsentVersion: cfg.data.version, consentVersion: cfg.email.version };
}

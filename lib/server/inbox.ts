import { request } from 'node:http';
import { join } from 'node:path';
import { NextResponse } from 'next/server';
import type { FormConsentEvidence } from './formConsent';

export interface Application {
  route: 'lead' | 'estimate' | 'handoff';
  source: string;
  name: string;
  phone: string;
  consent?: FormConsentEvidence;
  message?: string;
  params?: string;
  transcript?: string;
  utm?: string;
  offerText?: string;
  file?: string;
}

// Metadata is a single JSON line. The rest of the body contains the original
// attachment, if any. Only the private service can read the stored records.
export async function receiveApplication(data: Application, file?: Buffer) {
  const socketPath = join(process.env.LEAD_LOG_DIR || '/app/data', 'inbox/accept.sock');
  const meta = Buffer.from(JSON.stringify(data) + '\n');
  try {
    await new Promise<void>((resolve, reject) => {
      const req = request({
        socketPath, path: '/accept', method: 'POST', agent: false,
        headers: { 'Content-Length': meta.length + (file?.length || 0) },
        signal: AbortSignal.timeout(20000),
      }, res => {
        res.on('error', reject);
        res.on('end', () => res.statusCode === 201 ? resolve() : reject(new Error('not stored')));
        res.resume();
      });
      req.on('error', reject);
      req.write(meta);
      req.end(file);
    });
    return NextResponse.json({ ok: true });
  } catch {
    console.error('[inbox] submission not confirmed', data.route);
    return NextResponse.json({ error: 'temporarily unavailable' }, { status: 503 });
  }
}

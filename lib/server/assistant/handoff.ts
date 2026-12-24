const HOUR_MS = 60 * 60 * 1000;
const PER_IP_PER_HOUR = 4;
const GLOBAL_PER_DAY = 60;

const hits = new Map<string, number[]>();
let day = '';
let dayCount = 0;

export function allowHandoff(ip: string): boolean {
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  if (today !== day) {
    day = today;
    dayCount = 0;
  }
  if (dayCount >= GLOBAL_PER_DAY) return false;

  const recent = (hits.get(ip) ?? []).filter((t) => now - t < HOUR_MS);
  if (recent.length >= PER_IP_PER_HOUR) {
    hits.set(ip, recent);
    return false;
  }
  recent.push(now);
  hits.set(ip, recent);
  dayCount += 1;
  return true;
}

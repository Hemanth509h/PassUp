/** Pure parts of the security audit. */
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/** True when the entry has not been edited for over a year. */
export function isStale(
  item: { updatedAt?: string; createdAt?: string },
  now = Date.now(),
): boolean {
  const time = Date.parse(item.updatedAt || item.createdAt || '');
  return Number.isFinite(time) && now - time > YEAR_MS;
}

/**
 * How often a password appears in known breaches, from a Have I Been Pwned
 * range reply ("SUFFIX:COUNT" lines). Padding lines have a count of 0.
 */
export function breachCount(reply: string, suffix: string): number {
  for (const line of reply.split('\n')) {
    const [candidate, count] = line.trim().split(':');
    if (candidate === suffix) return Number(count) || 0;
  }
  return 0;
}

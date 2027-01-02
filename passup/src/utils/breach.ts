import * as Crypto from 'expo-crypto';

import { breachCount } from './audit';

const RANGE_URL = 'https://api.pwnedpasswords.com/range/';

/**
 * Counts how often each password appears in known breaches. Only the first five
 * characters of its SHA-1 hash are sent, so the service never learns which
 * password was checked.
 */
export async function checkBreaches(
  passwords: string[],
): Promise<Map<string, number>> {
  const results = new Map<string, number>();
  for (const password of new Set(passwords)) {
    const hash = (
      await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA1, password)
    ).toUpperCase();
    const response = await fetch(RANGE_URL + hash.slice(0, 5), {
      headers: { 'Add-Padding': 'true' },
    });
    if (!response.ok) {
      throw new Error('The breach service is not available. Try again later.');
    }
    results.set(password, breachCount(await response.text(), hash.slice(5)));
  }
  return results;
}

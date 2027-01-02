/** Password generation. The random source is passed in so it can be tested. */
export type PasswordOptions = {
  length: number;
  digits: boolean;
  symbols: boolean;
};

/** Fills the array with secure random numbers. */
export type RandomFill = (array: Uint32Array) => unknown;

export const DEFAULT_PASSWORD_OPTIONS: PasswordOptions = {
  length: 16,
  digits: true,
  symbols: true,
};

export const PASSWORD_LENGTHS = [12, 16, 20, 24, 32];

// Look-alike characters (I l 1 O 0) are left out.
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%^&*-_=+?';

export function generatePassword(
  options: PasswordOptions,
  fill: RandomFill,
): string {
  const sets = [UPPER, LOWER];
  if (options.digits) sets.push(DIGITS);
  if (options.symbols) sets.push(SYMBOLS);
  const all = sets.join('');

  const randomIndex = (max: number) => {
    // Numbers past the last full multiple of max would favor low indexes.
    const limit = Math.floor(0x100000000 / max) * max;
    const value = new Uint32Array(1);
    do {
      fill(value);
    } while (value[0] >= limit);
    return value[0] % max;
  };

  // One from each chosen set, then the rest from all of them.
  const chars = sets.map((set) => set[randomIndex(set.length)]);
  while (chars.length < options.length) {
    chars.push(all[randomIndex(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

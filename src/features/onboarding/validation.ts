const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USERNAME_RE = /^[a-z0-9._]{3,20}$/;

export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim());
}

export function isValidName(value: string): boolean {
  return value.trim().length >= 2;
}

/** Lowercases and strips characters that usernames can't contain. */
export function normalizeUsername(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9._]/g, '').slice(0, 20);
}

export function isValidUsername(value: string): boolean {
  return USERNAME_RE.test(value);
}

/**
 * Rejects PINs that are trivially guessable: all the same digit (1111) or a
 * straight sequence (1234, 9876).
 */
export function isWeakPin(pin: string): boolean {
  if (/^(\d)\1+$/.test(pin)) return true;
  const digits = pin.split('').map(Number);
  const ascending = digits.every((d, i) => i === 0 || d === (digits[i - 1]! + 1) % 10);
  const descending = digits.every((d, i) => i === 0 || d === (digits[i - 1]! + 9) % 10);
  return ascending || descending;
}

/** Progress of each sign-up step in the Figma progress bar (fill / track). */
export const STEP_PROGRESS = {
  name: 38 / 333,
  username: 153 / 333,
  recoveryPhrase: 242 / 333,
  pin: 1,
} as const;

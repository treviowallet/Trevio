/**
 * MOCK sign-up API. There is no backend yet: every call simulates network
 * latency and returns canned results. Replace the bodies with real HTTP calls
 * (via `src/lib/api`) when the endpoints exist — the signatures stay the same.
 */

/** Usernames the mock reports as already taken. */
const TAKEN_USERNAMES = new Set(['trevio', 'admin', 'suporte', 'ajuda']);

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function sendVerificationCode(_email: string): Promise<void> {
  await delay(500);
}

/**
 * MOCK: accepts any 6-digit code so the sign-up flow can be walked through
 * without a real e-mail. The error path stays in the screen for the real API.
 */
export async function verifyEmailCode(_email: string, code: string): Promise<boolean> {
  await delay(700);
  return /^\d{6}$/.test(code);
}

export async function checkUsernameAvailability(username: string): Promise<boolean> {
  await delay(400);
  return !TAKEN_USERNAMES.has(username.toLowerCase());
}

/** A few BIP-39 words — enough for a believable mock. */
const MOCK_WORDLIST = [
  'abandon', 'anchor', 'bamboo', 'beach', 'canvas', 'cherry', 'doctor', 'eagle',
  'fabric', 'galaxy', 'harbor', 'island', 'jungle', 'kitten', 'lemon', 'marble',
  'nature', 'orbit', 'pepper', 'quantum', 'rocket', 'salmon', 'talent', 'umbrella',
  'velvet', 'window', 'yellow', 'zebra', 'bridge', 'castle', 'forest', 'garden',
];

/**
 * ⚠️ MOCK ONLY. A real recovery phrase must come from a cryptographically
 * secure generator (on device or by the custody provider) — never Math.random,
 * and it must never be logged or sent to analytics.
 */
export async function generateRecoveryPhrase(): Promise<string[]> {
  await delay(300);
  return Array.from(
    { length: 12 },
    () => MOCK_WORDLIST[Math.floor(Math.random() * MOCK_WORDLIST.length)] as string,
  );
}

export type CreateAccountInput = {
  email: string;
  name: string;
  username: string;
  pin: string;
};

/** Creates the account. The PIN is only sent here — never stored in app state. */
export async function createAccount(_input: CreateAccountInput): Promise<void> {
  await delay(900);
}

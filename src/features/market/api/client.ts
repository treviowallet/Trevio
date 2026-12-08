/**
 * Thin HTTP client for the CoinGecko API v3. The rest of the app never talks
 * to CoinGecko directly — only through the functions in `./market.ts`, which
 * return Trevio's own types. Swapping the source (e.g. a Trevio backend proxy
 * that holds the key server-side) only touches this file.
 *
 * Configuration (see .env.example):
 * - EXPO_PUBLIC_COINGECKO_API_KEY: optional. Without it we use the public
 *   keyless API, which has a low shared rate limit.
 * - EXPO_PUBLIC_COINGECKO_API_PLAN: "pro" (default) or "demo".
 *
 * ⚠️ EXPO_PUBLIC_ values are inlined into the JS bundle. Fine for local
 * development; production builds must proxy through the backend instead.
 */
const API_KEY = process.env.EXPO_PUBLIC_COINGECKO_API_KEY?.trim() || undefined;
const PLAN = process.env.EXPO_PUBLIC_COINGECKO_API_PLAN === 'demo' ? 'demo' : 'pro';

const BASE_URL =
  API_KEY && PLAN === 'pro'
    ? 'https://pro-api.coingecko.com/api/v3'
    : 'https://api.coingecko.com/api/v3';
const KEY_HEADER = PLAN === 'pro' ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key';

const TIMEOUT_MS = 10_000;

export type Params = Record<string, string | number | boolean | undefined>;

/** Error carrying the HTTP status, so the UI can tell rate limits from outages. */
export class CoinGeckoError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = 'CoinGeckoError';
  }

  get isRateLimited() {
    return this.status === 429;
  }
}

function buildUrl(path: string, params: Params = {}) {
  const query = Object.entries(params)
    .filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  return `${BASE_URL}${path}${query ? `?${query}` : ''}`;
}

export async function cgGet<T>(path: string, params?: Params, signal?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  // React Query cancels stale requests; forward that to our controller.
  signal?.addEventListener('abort', () => controller.abort());

  try {
    const res = await fetch(buildUrl(path, params), {
      headers: { accept: 'application/json', ...(API_KEY && { [KEY_HEADER]: API_KEY }) },
      signal: controller.signal,
    });
    if (!res.ok) throw new CoinGeckoError(`CoinGecko request failed (${res.status})`, res.status);
    return (await res.json()) as T;
  } catch (error) {
    if (error instanceof CoinGeckoError) throw error;
    throw new CoinGeckoError('CoinGecko is unreachable', null);
  } finally {
    clearTimeout(timeout);
  }
}

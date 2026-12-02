import type { DepositAssetId } from './assets';
import { centsToDecimal } from './math';
import { buildPixPayload } from './pix';

/**
 * A quote is the BRL price of one unit of the asset, as a decimal string with
 * 6 places — never a float.
 */
export type Quote = {
  asset: DepositAssetId;
  /** BRL per 1 unit, e.g. "5.929800" */
  rate: string;
  /** Service fee in BRL, decimal string */
  fee: string;
  /** When the market source published this price (ISO) */
  marketTime: string;
  /** ISO timestamp after which the quote must be refreshed */
  expiresAt: string;
};

export const QUOTE_TTL_SECONDS = 30;

/**
 * Live market rates from AwesomeAPI (public, no key). We use the "ask" (sell)
 * price — what a buyer pays. USDT/EURC are priced at the fiat they track.
 *
 * ⚠️ Prototype only: in production the Trevio backend must issue and LOCK the
 * quote (with its spread/fees) so the client can't tamper with the price.
 */
const QUOTE_SOURCE = 'https://economia.awesomeapi.com.br/json/last';
const MARKET_PAIR: Record<Exclude<DepositAssetId, 'BRL'>, { path: string; key: string }> = {
  USDT: { path: 'USD-BRL', key: 'USDBRL' },
  EURC: { path: 'EUR-BRL', key: 'EURBRL' },
};
const QUOTE_TIMEOUT_MS = 8000;

type AwesomeApiResponse = Record<string, { ask?: string; timestamp?: string } | undefined>;

/** "5.9298" → "5.929800"; rejects anything that isn't a plain positive decimal. */
function toRate6(value: string | undefined): string {
  if (!value || !/^\d+(\.\d+)?$/.test(value)) throw new Error('Invalid quote');
  const [int = '0', frac = ''] = value.split('.');
  const rate = `${Number(int)}.${frac.padEnd(6, '0').slice(0, 6)}`;
  if (Number(rate) <= 0) throw new Error('Invalid quote');
  return rate;
}

export async function getQuote(asset: DepositAssetId): Promise<Quote> {
  // Reais into the BRL account: 1 to 1, no market price involved.
  if (asset === 'BRL') {
    const now = Date.now();
    return {
      asset,
      rate: '1.000000',
      fee: '0.00',
      marketTime: new Date(now).toISOString(),
      expiresAt: new Date(now + QUOTE_TTL_SECONDS * 1000).toISOString(),
    };
  }
  const pair = MARKET_PAIR[asset];
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), QUOTE_TIMEOUT_MS);

  try {
    const res = await fetch(`${QUOTE_SOURCE}/${pair.path}`, { signal: controller.signal });
    if (!res.ok) throw new Error(`Quote request failed (${res.status})`);
    const data = (await res.json()) as AwesomeApiResponse;
    const entry = data[pair.key];
    const published = Number(entry?.timestamp) * 1000;

    return {
      asset,
      rate: toRate6(entry?.ask),
      fee: '0.00',
      marketTime: new Date(Number.isFinite(published) ? published : Date.now()).toISOString(),
      expiresAt: new Date(Date.now() + QUOTE_TTL_SECONDS * 1000).toISOString(),
    };
  } finally {
    clearTimeout(timeout);
  }
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export type PixCharge = {
  id: string;
  asset: DepositAssetId;
  /** BRL to pay, integer cents */
  payCents: number;
  /** Asset credited once paid, integer cents */
  receiveCents: number;
  /** Rate locked for this charge (BRL per unit, 6-decimal string) */
  rate: string;
  /** Pix "copia e cola" payload — also encoded in the QR code */
  brCode: string;
  createdAt: string;
  expiresAt: string;
};

export type CreatePixChargeInput = {
  asset: DepositAssetId;
  payCents: number;
  receiveCents: number;
  rate: string;
};

/** Pix charges expire after 30 minutes. */
const CHARGE_TTL_MINUTES = 30;

/**
 * MOCK. The real API locks the quote server-side and returns the provider's
 * BR Code. Here the payload is structurally valid but points to a fictitious
 * key on example.com, so no real payment can be made with it.
 */
export async function createPixCharge(input: CreatePixChargeInput): Promise<PixCharge> {
  await delay(900);
  const id = `TRV${Date.now().toString(36).toUpperCase()}`;
  const now = Date.now();
  return {
    id,
    ...input,
    brCode: buildPixPayload({
      key: 'pagamentos@trevio.example.com',
      merchantName: 'Trevio',
      merchantCity: 'Sao Paulo',
      amount: centsToDecimal(input.payCents),
      txid: id,
    }),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + CHARGE_TTL_MINUTES * 60_000).toISOString(),
  };
}

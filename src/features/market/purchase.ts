import { router } from 'expo-router';
import { create } from 'zustand';

import type { AccountCurrency } from '@/features/accounts/currencies';
import { centsToDecimal } from '@/features/deposit/math';
import { TOKEN_OF_ACCOUNT } from '@/features/send/conversion';
import type { Transaction } from '@/features/wallet/api';

/**
 * Buying a market coin with a Trevio balance (USDT, EURC or reais):
 * amount → review → processing → success. Prices come live from CoinGecko;
 * the purchase itself is MOCK until the swap backend exists.
 */

export type PurchaseCoin = { id: string; name: string; symbol: string; image: string | null };

type CoinPurchaseDraft = {
  coin: PurchaseCoin | null;
  /** Account the money leaves from. */
  source: AccountCurrency;
  /** Amount paid, integer cents of the source currency. */
  payCents: number;
  /** Price of one coin in the source currency, as quoted when reviewed. */
  price: number;
  /** BRL value of the purchase (receipt), integer cents. */
  fiatCents: number;
  result: Transaction | null;
  setSource: (source: AccountCurrency) => void;
  setAmount: (payCents: number, price: number, fiatCents: number) => void;
  setResult: (result: Transaction) => void;
};

export const useCoinPurchase = create<CoinPurchaseDraft>()((set) => ({
  coin: null,
  source: 'USD',
  payCents: 0,
  price: 0,
  fiatCents: 0,
  result: null,
  setSource: (source) => set({ source }),
  setAmount: (payCents, price, fiatCents) => set({ payCents, price, fiatCents }),
  setResult: (result) => set({ result }),
}));

/** Opens the purchase of `coin` on the amount step, paying from dollars by default. */
export function startCoinPurchase(coin: PurchaseCoin) {
  useCoinPurchase.setState({
    coin,
    source: 'USD',
    payCents: 0,
    price: 0,
    fiatCents: 0,
    result: null,
  });
  router.push('/buy/amount');
}

/** How many coins `payCents` buys at `price` (both in the same currency). */
export function unitsFor(payCents: number, price: number): number {
  return price > 0 ? payCents / 100 / price : 0;
}

const unitFormatters = new Map<string, Intl.NumberFormat>();

/** 0.000123456 → "0,0001235 BTC" · 12.3456 → "12,3456 SOL" (pt-BR). */
export function formatUnits(units: number, symbol: string): string {
  const key = units >= 1 ? 'big' : 'small';
  let f = unitFormatters.get(key);
  if (!f) {
    f =
      units >= 1
        ? new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 })
        : new Intl.NumberFormat('pt-BR', { maximumSignificantDigits: 4 });
    unitFormatters.set(key, f);
  }
  return `${f.format(units)} ${symbol.toUpperCase()}`;
}

const priceFormatters = new Map<string, Intl.NumberFormat>();

/** Price of one coin in an account currency: "US$ 92.400,00", "R$ 0,9993". */
export function formatCoinPrice(value: number, currency: AccountCurrency): string {
  const small = Math.abs(value) < 1;
  const key = `${currency}-${small}`;
  let f = priceFormatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency,
      ...(small
        ? { minimumSignificantDigits: 2, maximumSignificantDigits: 4 }
        : { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    });
    priceFormatters.set(key, f);
  }
  return f.format(value).replace(/\s/g, ' ');
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** MOCK: settles the purchase after a short wait and returns it as a transaction. */
export async function buyCoin(input: {
  coin: PurchaseCoin;
  source: AccountCurrency;
  payCents: number;
  fiatCents: number;
}): Promise<Transaction> {
  await delay(2200);
  return {
    id: `buy_${Date.now()}`,
    title: `Compra de ${input.coin.symbol.toUpperCase()}`,
    createdAt: new Date().toISOString(),
    direction: 'out',
    kind: 'purchase',
    amount: centsToDecimal(input.payCents),
    token: TOKEN_OF_ACCOUNT[input.source],
    fiatAmount: centsToDecimal(input.fiatCents),
    status: 'completed',
    feeBRL: '0.00',
  };
}

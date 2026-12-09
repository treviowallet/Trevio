import type { FilterChipOption } from '@/design-system';

import type { MarketCoin } from './api/market';

/**
 * "rank" is the crypto top 100; "stocks" the curated world stocks in their
 * own order; gainers, losers and volume sort crypto and stocks together.
 */
export type MarketSort = 'rank' | 'stocks' | 'favorites' | 'gainers' | 'losers' | 'volume';

export const MARKET_SORTS: readonly FilterChipOption<MarketSort>[] = [
  { value: 'rank', label: 'Cripto' },
  { value: 'stocks', label: 'Ações' },
  { value: 'favorites', label: 'Favoritos' },
  { value: 'gainers', label: 'Maiores altas' },
  { value: 'losers', label: 'Maiores quedas' },
  { value: 'volume', label: 'Volume' },
];

/** Missing values always sink to the bottom, whatever the direction. */
function by(get: (c: MarketCoin) => number | null, direction: 1 | -1) {
  return (a: MarketCoin, b: MarketCoin) => {
    const x = get(a);
    const y = get(b);
    if (x === null) return y === null ? 0 : 1;
    if (y === null) return -1;
    return (x - y) * direction;
  };
}

const COMPARATORS: Record<MarketSort, (a: MarketCoin, b: MarketCoin) => number> = {
  rank: by((c) => c.rank, 1),
  // Stocks keep their curated order (see STOCK_IDS).
  stocks: () => 0,
  // Favorites keep the order they were saved in (see MarketView).
  favorites: () => 0,
  gainers: by((c) => c.change24h, -1),
  losers: by((c) => c.change24h, 1),
  volume: by((c) => c.volume24h, -1),
};

export function sortCoins(coins: readonly MarketCoin[], sort: MarketSort): MarketCoin[] {
  return [...coins].sort(COMPARATORS[sort]);
}

/** Lowercase without accents, so "solana" matches "Solána" and "eth" matches "ETH". */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

export function matchesCoin(coin: MarketCoin, query: string): boolean {
  const q = normalize(query);
  return !q || normalize(coin.name).includes(q) || normalize(coin.symbol).includes(q);
}

/**
 * Search results: instant matches from the loaded list first (exact ticker on
 * top), then anything else CoinGecko found, without duplicates.
 */
export function mergeSearchResults(
  local: readonly MarketCoin[],
  remote: readonly MarketCoin[] | undefined,
  query: string,
): MarketCoin[] {
  const q = normalize(query);
  const exact = (c: MarketCoin) => (normalize(c.symbol) === q ? 0 : 1);
  const ranked = [...local].sort((a, b) => exact(a) - exact(b) || COMPARATORS.rank(a, b));
  const seen = new Set(ranked.map((c) => c.id));
  return [...ranked, ...(remote ?? []).filter((c) => !seen.has(c.id))];
}

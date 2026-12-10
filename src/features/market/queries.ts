import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import {
  getAssetPlatforms,
  getBuyPrices,
  getCoinMarket,
  getCoinProfile,
  getMarkets,
  getPriceChart,
  getStocks,
  getTokenSafety,
  getTrending,
  searchCoins,
  type ChartPeriod,
  type ContractRef,
} from './api/market';

export const marketKeys = {
  all: ['market'] as const,
  list: () => [...marketKeys.all, 'list'] as const,
  stocks: () => [...marketKeys.all, 'stocks'] as const,
  trending: () => [...marketKeys.all, 'trending'] as const,
  search: (query: string) => [...marketKeys.all, 'search', query] as const,
  coins: (ids: readonly string[]) => [...marketKeys.all, 'coins', [...ids].sort().join(',')] as const,
  coinMarket: (id: string) => [...marketKeys.all, 'coin', id, 'market'] as const,
  coinProfile: (id: string) => [...marketKeys.all, 'coin', id, 'profile'] as const,
  buyPrices: (id: string) => [...marketKeys.all, 'coin', id, 'buy-prices'] as const,
  chart: (id: string, days: ChartPeriod) => [...marketKeys.all, 'chart', id, days] as const,
  platforms: () => [...marketKeys.all, 'platforms'] as const,
  safety: (network: string, address: string) =>
    [...marketKeys.all, 'safety', network, address] as const,
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * Refresh cadence. Prices move fast but the API is metered: the list and the
 * open coin refresh every minute (CoinGecko's own cache is ~30–60s); profiles,
 * chains and safety data barely change and are cached for long.
 */
const LIVE_MS = MINUTE;
const TRENDING_MS = 10 * MINUTE;

/** Long ranges barely change minute to minute; cache them longer. */
const CHART_STALE: Record<ChartPeriod, number> = {
  '1': MINUTE,
  '7': 5 * MINUTE,
  '30': 15 * MINUTE,
  '90': 30 * MINUTE,
  '365': HOUR,
  max: 6 * HOUR,
};

/**
 * Polling only while the screen is in front and the app is in the
 * foreground — tabs stay mounted, so without this the Mercado tab would keep
 * spending API calls from the Home.
 */
function useLiveInterval(ms: number): number | false {
  const focused = useIsFocused();
  const [active, setActive] = useState(AppState.currentState === 'active');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => sub.remove();
  }, []);

  return focused && active ? ms : false;
}

export function useMarketList() {
  return useQuery({
    queryKey: marketKeys.list(),
    queryFn: ({ signal }) => getMarkets({ perPage: 100 }, signal),
    staleTime: LIVE_MS / 2,
    refetchInterval: useLiveInterval(LIVE_MS),
  });
}

/** The curated world stocks (tokenized), refreshed like the crypto list. */
export function useStockList() {
  return useQuery({
    queryKey: marketKeys.stocks(),
    queryFn: ({ signal }) => getStocks(signal),
    staleTime: LIVE_MS / 2,
    refetchInterval: useLiveInterval(LIVE_MS),
  });
}

export function useTrendingCoins() {
  return useQuery({
    queryKey: marketKeys.trending(),
    queryFn: ({ signal }) => getTrending(signal),
    staleTime: TRENDING_MS,
    refetchInterval: useLiveInterval(TRENDING_MS),
  });
}

/** Market rows for specific coins (favorites outside the loaded top 100). */
export function useCoinsByIds(ids: readonly string[]) {
  return useQuery({
    queryKey: marketKeys.coins(ids),
    queryFn: ({ signal }) => getMarkets({ ids: [...ids], perPage: ids.length }, signal),
    enabled: ids.length > 0,
    staleTime: LIVE_MS / 2,
    refetchInterval: useLiveInterval(LIVE_MS),
    placeholderData: keepPreviousData,
  });
}

/** Remote search for coins outside the loaded top 100. `query` should be debounced. */
export function useCoinSearch(query: string) {
  const q = query.trim().toLowerCase();
  return useQuery({
    queryKey: marketKeys.search(q),
    queryFn: ({ signal }) => searchCoins(q, signal),
    enabled: q.length >= 2,
    staleTime: 5 * MINUTE,
    placeholderData: keepPreviousData,
  });
}

/** Live price and market figures of one coin. */
export function useCoinMarket(id: string) {
  return useQuery({
    queryKey: marketKeys.coinMarket(id),
    queryFn: ({ signal }) => getCoinMarket(id, signal),
    staleTime: LIVE_MS / 2,
    refetchInterval: useLiveInterval(LIVE_MS),
  });
}

/** Live price in USD / EUR / BRL while the user types a purchase. */
export function useBuyPrices(id: string) {
  return useQuery({
    queryKey: marketKeys.buyPrices(id),
    queryFn: ({ signal }) => getBuyPrices(id, signal),
    enabled: !!id,
    staleTime: LIVE_MS / 2,
    refetchInterval: useLiveInterval(LIVE_MS),
  });
}

export function useCoinProfile(id: string) {
  return useQuery({
    queryKey: marketKeys.coinProfile(id),
    queryFn: ({ signal }) => getCoinProfile(id, signal),
    staleTime: 6 * HOUR,
  });
}

export function usePriceChart(id: string, days: ChartPeriod) {
  const interval = useLiveInterval(CHART_STALE[days]);
  return useQuery({
    queryKey: marketKeys.chart(id, days),
    queryFn: ({ signal }) => getPriceChart(id, days, signal),
    staleTime: CHART_STALE[days],
    refetchInterval: days === '1' ? interval : false,
    // Switching periods keeps the old line on screen until the new one lands.
    placeholderData: keepPreviousData,
  });
}

/** Chain names and logos — one call a day. */
export function useAssetPlatforms() {
  return useQuery({
    queryKey: marketKeys.platforms(),
    queryFn: ({ signal }) => getAssetPlatforms(signal),
    staleTime: 24 * HOUR,
    gcTime: 24 * HOUR,
  });
}

/** Contract safety on GeckoTerminal; disabled for native coins (no contract). */
export function useTokenSafety(contract: ContractRef | undefined) {
  const network = contract?.onchainNetwork ?? '';
  const address = contract?.address ?? '';
  return useQuery({
    queryKey: marketKeys.safety(network, address),
    queryFn: ({ signal }) => getTokenSafety(network, address, signal),
    enabled: !!network && !!address,
    staleTime: 30 * MINUTE,
    retry: 1,
  });
}

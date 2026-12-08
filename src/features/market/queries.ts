import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import {
  getCoinDetail,
  getGlobalMarket,
  getMarkets,
  getPriceChart,
  getTrending,
  searchCoins,
  type ChartPeriod,
} from './api/market';

export const marketKeys = {
  all: ['market'] as const,
  list: () => [...marketKeys.all, 'list'] as const,
  global: () => [...marketKeys.all, 'global'] as const,
  trending: () => [...marketKeys.all, 'trending'] as const,
  search: (query: string) => [...marketKeys.all, 'search', query] as const,
  coin: (id: string) => [...marketKeys.all, 'coin', id] as const,
  chart: (id: string, days: ChartPeriod) => [...marketKeys.all, 'chart', id, days] as const,
};

/**
 * Refresh cadence. Prices move fast but the API is metered: the list and the
 * open coin refresh every minute (CoinGecko's own cache is ~30–60s), slower
 * indicators less often.
 */
const LIVE_MS = 60_000;
const GLOBAL_MS = 5 * 60_000;
const TRENDING_MS = 10 * 60_000;
const MINUTE = 60_000;

/** Long ranges barely change minute to minute; cache them longer. */
const CHART_STALE: Record<ChartPeriod, number> = {
  '1': MINUTE,
  '7': 5 * MINUTE,
  '30': 15 * MINUTE,
  '90': 30 * MINUTE,
  '365': 60 * MINUTE,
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

export function useGlobalMarket() {
  return useQuery({
    queryKey: marketKeys.global(),
    queryFn: ({ signal }) => getGlobalMarket(signal),
    staleTime: GLOBAL_MS / 2,
    refetchInterval: useLiveInterval(GLOBAL_MS),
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

export function useCoinDetail(id: string) {
  return useQuery({
    queryKey: marketKeys.coin(id),
    queryFn: ({ signal }) => getCoinDetail(id, signal),
    staleTime: LIVE_MS / 2,
    refetchInterval: useLiveInterval(LIVE_MS),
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

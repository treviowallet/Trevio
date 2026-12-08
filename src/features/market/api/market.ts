import { cgGet } from './client';

/**
 * Market data in Trevio's own shapes. Raw CoinGecko responses are mapped here
 * and never leak into components. Prices are in US dollars, as in Figma
 * ("US$ 92.400"): this is market information, not money moving into reais.
 */
const VS = 'usd';

export type MarketCoin = {
  id: string;
  name: string;
  symbol: string;
  image: string | null;
  rank: number | null;
  price: number | null;
  change24h: number | null;
  marketCap: number | null;
  volume24h: number | null;
};

export type GlobalMarket = {
  totalMarketCap: number;
  totalVolume24h: number;
  marketCapChange24h: number | null;
  btcDominance: number | null;
  activeCoins: number | null;
};

export type TrendingCoin = {
  id: string;
  name: string;
  symbol: string;
  image: string | null;
  rank: number | null;
  change24h: number | null;
};

export type CoinDetail = MarketCoin & {
  high24h: number | null;
  low24h: number | null;
  change1h: number | null;
  change7d: number | null;
  change30d: number | null;
  change1y: number | null;
  fullyDilutedValuation: number | null;
  circulatingSupply: number | null;
  totalSupply: number | null;
  maxSupply: number | null;
  ath: number | null;
  athChange: number | null;
  athDate: string | null;
  atl: number | null;
  atlDate: string | null;
  homepage: string | null;
  categories: string[];
};

/** [timestamp ms, price] */
export type PricePoint = [number, number];

export const CHART_PERIODS = ['1', '7', '30', '90', '365'] as const;
export type ChartPeriod = (typeof CHART_PERIODS)[number];

// ---------- Raw response types (only the fields we read) ----------

type RawMarket = {
  id: string;
  name: string;
  symbol: string;
  image?: string | null;
  market_cap_rank?: number | null;
  current_price?: number | null;
  price_change_percentage_24h?: number | null;
  market_cap?: number | null;
  total_volume?: number | null;
};

type RawGlobal = {
  data: {
    total_market_cap?: Record<string, number>;
    total_volume?: Record<string, number>;
    market_cap_percentage?: Record<string, number>;
    market_cap_change_percentage_24h_usd?: number;
    active_cryptocurrencies?: number;
  };
};

type RawTrending = {
  coins: {
    item: {
      id: string;
      name: string;
      symbol: string;
      large?: string;
      thumb?: string;
      market_cap_rank?: number | null;
      data?: { price_change_percentage_24h?: Record<string, number> };
    };
  }[];
};

type RawSearch = { coins: { id: string }[] };

type RawCoin = {
  id: string;
  name: string;
  symbol: string;
  market_cap_rank?: number | null;
  image?: { large?: string; small?: string };
  categories?: (string | null)[];
  links?: { homepage?: string[] };
  market_data?: {
    current_price?: Record<string, number>;
    market_cap?: Record<string, number>;
    total_volume?: Record<string, number>;
    high_24h?: Record<string, number>;
    low_24h?: Record<string, number>;
    fully_diluted_valuation?: Record<string, number>;
    ath?: Record<string, number>;
    ath_change_percentage?: Record<string, number>;
    ath_date?: Record<string, string>;
    atl?: Record<string, number>;
    atl_date?: Record<string, string>;
    price_change_percentage_24h?: number | null;
    price_change_percentage_7d?: number | null;
    price_change_percentage_30d?: number | null;
    price_change_percentage_1y?: number | null;
    price_change_percentage_1h_in_currency?: Record<string, number>;
    circulating_supply?: number | null;
    total_supply?: number | null;
    max_supply?: number | null;
  };
};

type RawChart = { prices?: PricePoint[] };

const num = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function toMarketCoin(raw: RawMarket): MarketCoin {
  return {
    id: raw.id,
    name: raw.name,
    symbol: raw.symbol.toUpperCase(),
    image: raw.image ?? null,
    rank: num(raw.market_cap_rank),
    price: num(raw.current_price),
    change24h: num(raw.price_change_percentage_24h),
    marketCap: num(raw.market_cap),
    volume24h: num(raw.total_volume),
  };
}

// ---------- Endpoints ----------

/** Top coins by market cap (`/coins/markets`), or specific ids in rank order. */
export async function getMarkets(
  options: { perPage?: number; ids?: string[] } = {},
  signal?: AbortSignal,
): Promise<MarketCoin[]> {
  const raw = await cgGet<RawMarket[]>(
    '/coins/markets',
    {
      vs_currency: VS,
      order: 'market_cap_desc',
      per_page: options.perPage ?? 100,
      page: 1,
      ids: options.ids?.join(','),
      price_change_percentage: '24h',
    },
    signal,
  );
  return raw.map(toMarketCoin);
}

/** Whole-market indicators (`/global`). */
export async function getGlobalMarket(signal?: AbortSignal): Promise<GlobalMarket> {
  const { data } = await cgGet<RawGlobal>('/global', undefined, signal);
  return {
    totalMarketCap: data.total_market_cap?.[VS] ?? 0,
    totalVolume24h: data.total_volume?.[VS] ?? 0,
    marketCapChange24h: num(data.market_cap_change_percentage_24h_usd),
    btcDominance: num(data.market_cap_percentage?.btc),
    activeCoins: num(data.active_cryptocurrencies),
  };
}

/** Most searched coins on CoinGecko in the last 24h (`/search/trending`). */
export async function getTrending(signal?: AbortSignal): Promise<TrendingCoin[]> {
  const raw = await cgGet<RawTrending>('/search/trending', undefined, signal);
  return raw.coins.map(({ item }) => ({
    id: item.id,
    name: item.name,
    symbol: item.symbol.toUpperCase(),
    image: item.large ?? item.thumb ?? null,
    rank: num(item.market_cap_rank),
    change24h: num(item.data?.price_change_percentage_24h?.[VS]),
  }));
}

/**
 * Search by name or ticker across every listed coin (`/search`), then fetch
 * live prices for the best matches (`/coins/markets?ids=`) — two calls, so the
 * results look exactly like the main list.
 */
export async function searchCoins(query: string, signal?: AbortSignal): Promise<MarketCoin[]> {
  const { coins } = await cgGet<RawSearch>('/search', { query }, signal);
  const ids = coins.slice(0, 20).map((c) => c.id);
  if (ids.length === 0) return [];
  const markets = await getMarkets({ ids, perPage: ids.length }, signal);
  // Keep CoinGecko's relevance order, not market cap order.
  const byId = new Map(markets.map((m) => [m.id, m]));
  return ids.map((id) => byId.get(id)).filter((m): m is MarketCoin => !!m);
}

/** Full profile and performance of one coin (`/coins/{id}`). */
export async function getCoinDetail(id: string, signal?: AbortSignal): Promise<CoinDetail> {
  const raw = await cgGet<RawCoin>(
    `/coins/${encodeURIComponent(id)}`,
    {
      localization: false,
      tickers: false,
      community_data: false,
      developer_data: false,
      sparkline: false,
    },
    signal,
  );
  const m = raw.market_data ?? {};
  const v = (record?: Record<string, number>) => num(record?.[VS]);

  return {
    id: raw.id,
    name: raw.name,
    symbol: raw.symbol.toUpperCase(),
    image: raw.image?.large ?? raw.image?.small ?? null,
    rank: num(raw.market_cap_rank),
    price: v(m.current_price),
    change24h: num(m.price_change_percentage_24h),
    marketCap: v(m.market_cap),
    volume24h: v(m.total_volume),
    high24h: v(m.high_24h),
    low24h: v(m.low_24h),
    change1h: v(m.price_change_percentage_1h_in_currency),
    change7d: num(m.price_change_percentage_7d),
    change30d: num(m.price_change_percentage_30d),
    change1y: num(m.price_change_percentage_1y),
    fullyDilutedValuation: v(m.fully_diluted_valuation),
    circulatingSupply: num(m.circulating_supply),
    totalSupply: num(m.total_supply),
    maxSupply: num(m.max_supply),
    ath: v(m.ath),
    athChange: v(m.ath_change_percentage),
    athDate: m.ath_date?.[VS] ?? null,
    atl: v(m.atl),
    atlDate: m.atl_date?.[VS] ?? null,
    homepage: raw.links?.homepage?.find((url) => !!url) ?? null,
    categories: (raw.categories ?? []).filter((c): c is string => !!c),
  };
}

/**
 * Price history for the chart (`/coins/{id}/market_chart`). CoinGecko picks
 * the granularity from the range: ~5 min for 1 day, hourly up to 90 days,
 * daily beyond.
 */
export async function getPriceChart(
  id: string,
  days: ChartPeriod,
  signal?: AbortSignal,
): Promise<PricePoint[]> {
  const raw = await cgGet<RawChart>(
    `/coins/${encodeURIComponent(id)}/market_chart`,
    { vs_currency: VS, days },
    signal,
  );
  return (raw.prices ?? []).filter(
    (p): p is PricePoint => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]),
  );
}

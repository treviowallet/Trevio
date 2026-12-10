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

/** Live market figures of one coin (light endpoint, refreshed every minute). */
export type CoinMarket = MarketCoin & {
  priceChange24h: number | null;
  high24h: number | null;
  low24h: number | null;
  fullyDilutedValuation: number | null;
  circulatingSupply: number | null;
  totalSupply: number | null;
  maxSupply: number | null;
  ath: number | null;
  athChange: number | null;
  athDate: string | null;
};

export type ContractRef = {
  /** CoinGecko asset platform id, e.g. "solana", "binance-smart-chain". */
  platformId: string;
  address: string;
  /** GeckoTerminal network id for on-chain data, e.g. "eth", "bsc". */
  onchainNetwork: string | null;
};

export type CoinLinks = {
  website: string | null;
  whitepaper: string | null;
  twitter: string | null;
  discord: string | null;
  telegram: string | null;
  explorer: string | null;
};

/** Slow-changing profile: description, links, contracts, community sentiment. */
export type CoinProfile = {
  id: string;
  name: string;
  symbol: string;
  image: string | null;
  description: string | null;
  /** Share of CoinGecko community votes that are bullish (0–100). */
  sentimentUp: number | null;
  genesisDate: string | null;
  categories: string[];
  links: CoinLinks;
  /** Main chain first. Empty for native coins (BTC, ETH, SOL…). */
  contracts: ContractRef[];
  pageUrl: string;
};

export type AssetPlatform = { id: string; name: string; image: string | null };

/** GeckoTerminal security signals for a token contract. */
export type TokenSafety = {
  /** 0–100 */
  score: number | null;
  honeypot: boolean | null;
  /** null when the chain has no such authority (EVM). */
  mintAuthority: boolean | null;
  freezeAuthority: boolean | null;
  verified: boolean | null;
  holders: number | null;
  top10Share: number | null;
  developerShare: number | null;
};

export type TrendingCoin = {
  id: string;
  name: string;
  symbol: string;
  image: string | null;
  rank: number | null;
  change24h: number | null;
};

/** [timestamp ms, price] */
export type PricePoint = [number, number];

export const CHART_PERIODS = ['1', '7', '30', '90', '365', 'max'] as const;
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
  price_change_24h?: number | null;
  market_cap?: number | null;
  total_volume?: number | null;
  high_24h?: number | null;
  low_24h?: number | null;
  fully_diluted_valuation?: number | null;
  circulating_supply?: number | null;
  total_supply?: number | null;
  max_supply?: number | null;
  ath?: number | null;
  ath_change_percentage?: number | null;
  ath_date?: string | null;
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
  asset_platform_id?: string | null;
  image?: { large?: string; small?: string };
  description?: Record<string, string>;
  sentiment_votes_up_percentage?: number | null;
  genesis_date?: string | null;
  categories?: (string | null)[];
  links?: {
    homepage?: string[];
    whitepaper?: string;
    blockchain_site?: string[];
    twitter_screen_name?: string;
    telegram_channel_identifier?: string;
    chat_url?: string[];
  };
  detail_platforms?: Record<string, { contract_address?: string; geckoterminal_url?: string } | undefined>;
};

type RawPlatform = { id: string; name: string; image?: { small?: string; thumb?: string } | null };

type RawTokenInfo = {
  data?: {
    attributes?: {
      gt_score?: number | null;
      gt_verified?: boolean | null;
      is_honeypot?: boolean | 'unknown' | null;
      mint_authority?: string | null;
      freeze_authority?: string | null;
      holders?: { count?: number | null; distribution_percentage?: Record<string, string> } | null;
      developer_holding_percentage?: string | null;
    };
  };
};

type RawChart = { prices?: PricePoint[] };

const num = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const numStr = (v: string | null | undefined) => (v == null ? null : num(Number(v)));
const firstUrl = (urls?: (string | null | undefined)[]) =>
  urls?.map((u) => u?.trim()).find((u): u is string => !!u && /^https?:\/\//.test(u)) ?? null;

/**
 * World stocks, as Backed xStocks: tokens on Solana backed 1:1 by the share,
 * priced by CoinGecko like any coin. Curated, in display order — the token's
 * own market cap says nothing about the company's size.
 */
export const STOCK_IDS = [
  'anthropic-xstock',
  'apple-xstock',
  'tesla-xstock',
  'nvidia-xstock',
  'microsoft-xstock',
  'alphabet-xstock',
  'amazon-xstock',
  'meta-xstock',
  'spacex-xstocks',
  'broadcom-xstock',
  'tsmc-xstock',
  'berkshire-hathaway-xstock',
  'eli-lilly-xstock',
  'jpmorgan-chase-xstock',
  'netflix-xstock',
  'oracle-xstock',
  'amd-xstock',
  'palantir-xstock',
  'coinbase-xstock',
  'circle-xstock',
  'robinhood-xstock',
  'coca-cola-xstock',
  'mcdonald-s-xstock',
] as const;

const isStockId = (id: string) => /-xstocks?$/.test(id);

/** "Apple xStock" / "aaplx" → "Apple" / "AAPL": people know the company, not the wrapper. */
function displayName(id: string, name: string): string {
  return isStockId(id) ? name.replace(/\s*xStocks?$/i, '') : name;
}

function displaySymbol(id: string, symbol: string): string {
  const upper = symbol.toUpperCase();
  return isStockId(id) ? upper.replace(/X$/, '') : upper;
}

function toMarketCoin(raw: RawMarket): MarketCoin {
  return {
    id: raw.id,
    name: displayName(raw.id, raw.name),
    symbol: displaySymbol(raw.id, raw.symbol),
    image: raw.image ?? null,
    rank: num(raw.market_cap_rank),
    price: num(raw.current_price),
    change24h: num(raw.price_change_percentage_24h),
    marketCap: num(raw.market_cap),
    volume24h: num(raw.total_volume),
  };
}

/** CoinGecko descriptions are HTML with links; we show plain paragraphs. */
function plainText(html: string | undefined): string | null {
  if (!html) return null;
  const text = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text || null;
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

/** The curated world stocks, in `STOCK_IDS` order. */
export async function getStocks(signal?: AbortSignal): Promise<MarketCoin[]> {
  const markets = await getMarkets({ ids: [...STOCK_IDS], perPage: STOCK_IDS.length }, signal);
  const byId = new Map(markets.map((m) => [m.id, m]));
  return STOCK_IDS.map((id) => byId.get(id)).filter((m): m is MarketCoin => !!m);
}

/** Live figures of one coin — ~1 KB, cheap enough to poll every minute. */
export async function getCoinMarket(id: string, signal?: AbortSignal): Promise<CoinMarket | null> {
  const [raw] = await cgGet<RawMarket[]>('/coins/markets', { vs_currency: VS, ids: id }, signal);
  if (!raw) return null;
  return {
    ...toMarketCoin(raw),
    priceChange24h: num(raw.price_change_24h),
    high24h: num(raw.high_24h),
    low24h: num(raw.low_24h),
    fullyDilutedValuation: num(raw.fully_diluted_valuation),
    circulatingSupply: num(raw.circulating_supply),
    totalSupply: num(raw.total_supply),
    maxSupply: num(raw.max_supply),
    ath: num(raw.ath),
    athChange: num(raw.ath_change_percentage),
    athDate: raw.ath_date ?? null,
  };
}

/**
 * Profile of one coin (`/coins/{id}`), with localizations so the description
 * comes in Portuguese when CoinGecko has it (English otherwise). Heavy, so
 * it's cached for hours and never polled.
 */
export async function getCoinProfile(id: string, signal?: AbortSignal): Promise<CoinProfile> {
  const raw = await cgGet<RawCoin>(
    `/coins/${encodeURIComponent(id)}`,
    { localization: true, tickers: false, market_data: false, community_data: false, developer_data: false, sparkline: false },
    signal,
  );
  const l = raw.links ?? {};
  const contracts = Object.entries(raw.detail_platforms ?? {})
    .map(([platformId, d]): ContractRef | null => {
      const address = d?.contract_address?.trim();
      if (!platformId || !address) return null;
      // ".../eth/tokens/0x…" → "eth"
      const network = d?.geckoterminal_url?.match(/geckoterminal\.com\/([^/]+)\/tokens\//)?.[1] ?? null;
      return { platformId, address, onchainNetwork: network };
    })
    .filter((c): c is ContractRef => !!c)
    .sort((a, b) => Number(b.platformId === raw.asset_platform_id) - Number(a.platformId === raw.asset_platform_id));

  return {
    id: raw.id,
    name: displayName(raw.id, raw.name),
    symbol: displaySymbol(raw.id, raw.symbol),
    image: raw.image?.large ?? raw.image?.small ?? null,
    description: plainText(raw.description?.pt) ?? plainText(raw.description?.en),
    sentimentUp: num(raw.sentiment_votes_up_percentage),
    genesisDate: raw.genesis_date ?? null,
    categories: (raw.categories ?? []).filter((c): c is string => !!c),
    links: {
      website: firstUrl(l.homepage),
      whitepaper: firstUrl([l.whitepaper]),
      twitter: l.twitter_screen_name ? `https://x.com/${l.twitter_screen_name}` : null,
      discord: firstUrl(l.chat_url?.filter((u) => u.includes('discord'))),
      telegram: l.telegram_channel_identifier ? `https://t.me/${l.telegram_channel_identifier}` : null,
      explorer: firstUrl(l.blockchain_site),
    },
    contracts,
    pageUrl: `https://www.coingecko.com/pt/moedas/${raw.id}`,
  };
}

/** Every chain CoinGecko knows (`/asset_platforms`): names and logos. */
export async function getAssetPlatforms(signal?: AbortSignal): Promise<Map<string, AssetPlatform>> {
  const raw = await cgGet<RawPlatform[]>('/asset_platforms', undefined, signal);
  return new Map(
    raw.map((p) => [p.id, { id: p.id, name: p.name, image: p.image?.small ?? p.image?.thumb ?? null }]),
  );
}

/** GeckoTerminal security data for a contract (`/onchain/networks/{n}/tokens/{a}/info`). */
export async function getTokenSafety(
  network: string,
  address: string,
  signal?: AbortSignal,
): Promise<TokenSafety> {
  const raw = await cgGet<RawTokenInfo>(
    `/onchain/networks/${encodeURIComponent(network)}/tokens/${encodeURIComponent(address)}/info`,
    undefined,
    signal,
  );
  const a = raw.data?.attributes ?? {};
  const authority = (v: string | null | undefined) => (v === 'yes' ? true : v === 'no' ? false : null);
  return {
    score: num(a.gt_score),
    honeypot: typeof a.is_honeypot === 'boolean' ? a.is_honeypot : null,
    mintAuthority: authority(a.mint_authority),
    freezeAuthority: authority(a.freeze_authority),
    verified: typeof a.gt_verified === 'boolean' ? a.gt_verified : null,
    holders: num(a.holders?.count),
    top10Share: numStr(a.holders?.distribution_percentage?.top_10),
    developerShare: numStr(a.developer_holding_percentage),
  };
}

/** Most searched coins on CoinGecko in the last 24h (`/search/trending`). */
export async function getTrending(signal?: AbortSignal): Promise<TrendingCoin[]> {
  const raw = await cgGet<RawTrending>('/search/trending', undefined, signal);
  return raw.coins.map(({ item }) => ({
    id: item.id,
    name: displayName(item.id, item.name),
    symbol: displaySymbol(item.id, item.symbol),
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

/** Price of one coin in each Trevio account currency (for buying with a balance). */
export type BuyPrices = { USD: number | null; EUR: number | null; BRL: number | null };

/** `/simple/price` in dollars, euros and reais — tiny, safe to poll while buying. */
export async function getBuyPrices(id: string, signal?: AbortSignal): Promise<BuyPrices> {
  const raw = await cgGet<Record<string, { usd?: number; eur?: number; brl?: number } | undefined>>(
    '/simple/price',
    { ids: id, vs_currencies: 'usd,eur,brl' },
    signal,
  );
  const p = raw[id];
  return { USD: num(p?.usd), EUR: num(p?.eur), BRL: num(p?.brl) };
}

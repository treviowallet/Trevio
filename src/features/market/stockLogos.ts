/** A bundled image: the module id `require()` returns. */
type BundledImage = number;

/**
 * Official company logos for the curated stocks, bundled with the app.
 * CoinGecko's xStock images wrap every logo in the issuer's frame; these are
 * the companies' own marks, drawn on a round tile.
 */
export type StockLogo = {
  source: BundledImage;
  /** Tile color behind the mark (white by default). */
  background?: string;
  /** Space around the mark, as a share of the tile (0 = full bleed). */
  inset?: number;
  /** Repaints the mark in one color (a wordmark on its brand color). */
  tint?: string;
};

const WHITE = '#FFFFFF';
const DEFAULT_INSET = 0.2;

export const STOCK_LOGOS: Record<string, StockLogo> = {
  'anthropic-xstock': { source: require('@/assets/images/stocks/anthropic.png'), inset: 0 },
  'apple-xstock': { source: require('@/assets/images/stocks/apple.png'), inset: 0.05 },
  'tesla-xstock': { source: require('@/assets/images/stocks/tesla.png') },
  'nvidia-xstock': { source: require('@/assets/images/stocks/nvidia.png') },
  'microsoft-xstock': { source: require('@/assets/images/stocks/microsoft.png'), inset: 0.24 },
  'alphabet-xstock': { source: require('@/assets/images/stocks/alphabet.png') },
  'amazon-xstock': { source: require('@/assets/images/stocks/amazon.png'), inset: 0.22 },
  'meta-xstock': { source: require('@/assets/images/stocks/meta.png'), inset: 0.16 },
  'spacex-xstocks': { source: require('@/assets/images/stocks/spacex.png'), inset: 0.1 },
  'broadcom-xstock': { source: require('@/assets/images/stocks/broadcom.png'), inset: 0 },
  'tsmc-xstock': { source: require('@/assets/images/stocks/tsmc.png'), inset: 0.14 },
  'berkshire-hathaway-xstock': { source: require('@/assets/images/stocks/berkshire.png'), inset: 0 },
  'eli-lilly-xstock': { source: require('@/assets/images/stocks/lilly.png') },
  'jpmorgan-chase-xstock': { source: require('@/assets/images/stocks/jpmorgan.png'), inset: 0.22 },
  'netflix-xstock': { source: require('@/assets/images/stocks/netflix.png'), background: '#000000', inset: 0.24 },
  'oracle-xstock': { source: require('@/assets/images/stocks/oracle.png'), inset: 0.18 },
  'amd-xstock': { source: require('@/assets/images/stocks/amd.png'), inset: 0.24 },
  'palantir-xstock': { source: require('@/assets/images/stocks/palantir.png'), inset: 0.22 },
  'coinbase-xstock': { source: require('@/assets/images/stocks/coinbase.png'), inset: 0 },
  'circle-xstock': { source: require('@/assets/images/stocks/circle.png'), inset: 0 },
  'robinhood-xstock': { source: require('@/assets/images/stocks/robinhood.png'), inset: 0.22 },
  'coca-cola-xstock': {
    source: require('@/assets/images/stocks/cocacola.png'),
    background: '#F40009',
    tint: WHITE,
    inset: 0.1,
  },
  'mcdonald-s-xstock': { source: require('@/assets/images/stocks/mcdonalds.png'), background: '#DA291C', inset: 0.2 },
};

export function stockLogo(id: string | undefined): (StockLogo & { background: string; inset: number }) | null {
  const logo = id ? STOCK_LOGOS[id] : undefined;
  if (!logo) return null;
  return { ...logo, background: logo.background ?? WHITE, inset: logo.inset ?? DEFAULT_INSET };
}

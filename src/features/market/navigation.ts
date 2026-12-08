import { router } from 'expo-router';

type CoinLink = { id: string; name: string; symbol: string; image: string | null };

/**
 * Opens a coin's detail screen. Name, ticker and logo travel along so the
 * header renders instantly while the full profile loads.
 */
export function openCoin(coin: CoinLink) {
  router.push({
    pathname: '/market/[id]',
    params: { id: coin.id, name: coin.name, symbol: coin.symbol, image: coin.image ?? '' },
  });
}

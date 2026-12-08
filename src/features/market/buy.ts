import { router } from 'expo-router';

import type { DepositAssetId } from '@/features/deposit/assets';
import { usePurchaseDraft } from '@/features/deposit/store';

/** CoinGecko ids of the coins Trevio sells via Pix today. */
const PIX_ASSETS: Record<string, DepositAssetId> = {
  tether: 'USDT',
  'euro-coin': 'EURC',
};

export function pixAssetFor(coinId: string): DepositAssetId | null {
  return PIX_ASSETS[coinId] ?? null;
}

/** Opens the Pix purchase flow straight on the amount step. */
export function startPixPurchase(asset: DepositAssetId) {
  usePurchaseDraft.getState().setAsset(asset);
  router.push({ pathname: '/deposit/amount', params: { asset } });
}

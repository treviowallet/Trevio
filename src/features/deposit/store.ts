import { create } from 'zustand';

import type { Quote } from './api';
import type { DepositAssetId } from './assets';

/** What the user is about to buy — read by the review screen (block D3). */
type PurchaseDraft = {
  asset: DepositAssetId;
  /** BRL paid via Pix, integer cents */
  payCents: number;
  /** Asset received, integer cents */
  receiveCents: number;
  quote: Quote | null;
  setAsset: (asset: DepositAssetId) => void;
  setAmounts: (payCents: number, receiveCents: number, quote: Quote) => void;
  reset: () => void;
};

const initial = { asset: 'USDT' as DepositAssetId, payCents: 0, receiveCents: 0, quote: null };

export const usePurchaseDraft = create<PurchaseDraft>()((set) => ({
  ...initial,
  setAsset: (asset) => set({ ...initial, asset }),
  setAmounts: (payCents, receiveCents, quote) => set({ payCents, receiveCents, quote }),
  reset: () => set(initial),
}));

/** Mock limits for a single Pix purchase. */
export const MIN_PURCHASE_CENTS = 10_00;
export const MAX_PURCHASE_CENTS = 50_000_00;

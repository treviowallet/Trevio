import { create } from 'zustand';

import type { Transaction } from '@/features/wallet/api';

import type { PixCharge } from './api';
import { getDepositAsset } from './assets';
import { centsToDecimal } from './math';

type PixChargesState = {
  /** Charges waiting for the Pix payment, newest first. */
  pending: PixCharge[];
  /** The charge whose QR code sheet is open (null = closed). Rendered once, app-wide. */
  shown: PixCharge | null;
  add: (charge: PixCharge) => void;
  show: (charge: PixCharge | null) => void;
  /** The Pix was paid: drop it from pending (and close its QR sheet if open). */
  settle: (id: string) => void;
};

/**
 * Client-side mirror of open Pix charges. With a real backend these come from
 * the transactions endpoint; for now they live in memory for the session.
 */
export const usePixCharges = create<PixChargesState>()((set) => ({
  pending: [],
  shown: null,
  add: (charge) => set((s) => ({ pending: [charge, ...s.pending] })),
  show: (charge) => set({ shown: charge }),
  settle: (id) =>
    set((s) => ({
      pending: s.pending.filter((c) => c.id !== id),
      shown: s.shown?.id === id ? null : s.shown,
    })),
}));

/** A pending charge as a transaction row ("Pagamento pendente"). */
export function chargeToTransaction(charge: PixCharge, userName: string): Transaction {
  return {
    id: charge.id,
    title: userName,
    createdAt: charge.createdAt,
    direction: 'in',
    kind: 'deposit',
    amount: centsToDecimal(charge.receiveCents),
    token: getDepositAsset(charge.asset).ticker,
    fiatAmount: centsToDecimal(charge.payCents),
    status: 'pending',
  };
}

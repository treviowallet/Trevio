import { create } from 'zustand';

import type { Transaction } from '@/features/wallet/api';

type TransactionDetailsState = {
  /** Transaction whose details sheet is open (one host in (app)/_layout). */
  shown: Transaction | null;
  show: (transaction: Transaction | null) => void;
};

export const useTransactionDetails = create<TransactionDetailsState>()((set) => ({
  shown: null,
  show: (transaction) => set({ shown: transaction }),
}));

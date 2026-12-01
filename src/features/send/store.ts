import { create } from 'zustand';

import type { AccountCurrency } from '@/features/accounts/currencies';
import type { Transaction } from '@/features/wallet/api';

import type { Recipient } from './api';

type SendDraft = {
  /** "De onde deseja enviar?" */
  source: AccountCurrency | null;
  recipient: Recipient | null;
  saveRecipient: boolean;
  /** Amount in the source token, integer cents. */
  amountCents: number;
  /** What the recipient gets, integer cents of the destination token. */
  receiveCents: number;
  /** Rate used (BRL per unit, 6-decimal string), when there's a conversion. */
  rate: string | null;
  /** BRL equivalent of the amount (details, receipt), integer cents. */
  fiatCents: number;
  /** The finished transfer (success screen + receipt). */
  result: Transaction | null;
  setSource: (source: AccountCurrency) => void;
  setRecipient: (recipient: Recipient | null) => void;
  setSaveRecipient: (save: boolean) => void;
  setAmounts: (
    amountCents: number,
    receiveCents: number,
    rate: string | null,
    fiatCents: number,
  ) => void;
  setResult: (result: Transaction) => void;
  reset: () => void;
};

const EMPTY = {
  source: null,
  recipient: null,
  saveRecipient: false,
  amountCents: 0,
  receiveCents: 0,
  rate: null,
  fiatCents: 0,
  result: null,
};

/** The send flow in progress (in memory; reset each time "Enviar" starts it). */
export const useSendDraft = create<SendDraft>()((set) => ({
  ...EMPTY,
  setSource: (source) => set({ source }),
  setRecipient: (recipient) => set({ recipient }),
  setSaveRecipient: (saveRecipient) => set({ saveRecipient }),
  setAmounts: (amountCents, receiveCents, rate, fiatCents) =>
    set({ amountCents, receiveCents, rate, fiatCents }),
  setResult: (result) => set({ result }),
  reset: () => set(EMPTY),
}));

import type { QueryClient } from '@tanstack/react-query';
import { create } from 'zustand';

import type { AccountCurrency } from '@/features/accounts/currencies';
import { useSetup } from '@/features/setup/progress';
import { transactionKeys } from '@/features/transactions/queries';
import { addAmounts } from '@/lib/money/cents';
import { useSession } from '@/stores/session';

import type { Transaction, WalletSummary } from './api';
import { walletKeys } from './queries';

/** Money that just arrived (a confirmed deposit or an incoming transfer). */
export type Credit = {
  /** Unique per arrival — the Home plays the animation once per id. */
  id: string;
  transaction: Transaction;
};

type CreditsState = {
  last: Credit | null;
};

export const useCredits = create<CreditsState>()(() => ({ last: null }));

// A credit belongs to the session it arrived in: signing in or out clears it,
// so an old arrival never replays on someone's fresh Home.
useSession.subscribe((state, previous) => {
  if (state.user !== previous.user) useCredits.setState({ last: null });
});

/** Which currency account a token lands in. */
export function accountForToken(token: string): AccountCurrency {
  if (token === 'EURC') return 'EUR';
  if (token === 'BRL') return 'BRL';
  return 'USD';
}

/**
 * Applies an incoming transaction: updates the cached balance and lists, then
 * announces it so the Home can celebrate (glow, rolling balance, amount pill).
 * With a real backend this runs when the push / websocket event arrives.
 */
export function creditAccount(queryClient: QueryClient, transaction: Transaction) {
  const account = accountForToken(transaction.token);
  // First money in the account completes the "Inserir dinheiro" setup step.
  useSetup.getState().completeStep('deposit');

  queryClient.setQueryData<WalletSummary>(walletKeys.summary, (summary) =>
    summary
      ? {
          ...summary,
          balances: {
            ...summary.balances,
            [account]: addAmounts(summary.balances[account], transaction.amount),
          },
          recentTransactions: [transaction, ...summary.recentTransactions].slice(
            0,
            Math.max(summary.recentTransactions.length, 2),
          ),
        }
      : summary,
  );
  queryClient.setQueryData<Transaction[]>(transactionKeys.all, (list) =>
    list ? [transaction, ...list] : list,
  );

  useCredits.setState({ last: { id: `${transaction.id}-${Date.now()}`, transaction } });
}

/**
 * Applies a transfer the user sent: takes it off the account's cached balance
 * and adds it to the lists. (No celebration — that's only for money arriving.)
 */
export function debitAccount(
  queryClient: QueryClient,
  transaction: Transaction,
  account: AccountCurrency,
) {
  queryClient.setQueryData<WalletSummary>(walletKeys.summary, (summary) =>
    summary
      ? {
          ...summary,
          balances: {
            ...summary.balances,
            [account]: addAmounts(summary.balances[account], `-${transaction.amount}`),
          },
          recentTransactions: [transaction, ...summary.recentTransactions].slice(
            0,
            Math.max(summary.recentTransactions.length, 2),
          ),
        }
      : summary,
  );
  queryClient.setQueryData<Transaction[]>(transactionKeys.all, (list) =>
    list ? [transaction, ...list] : list,
  );
}

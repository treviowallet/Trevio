import { useQuery } from '@tanstack/react-query';

import { getWalletSummary } from './api';

export const walletKeys = {
  summary: ['wallet', 'summary'] as const,
};

export function useWalletSummary() {
  return useQuery({ queryKey: walletKeys.summary, queryFn: getWalletSummary });
}

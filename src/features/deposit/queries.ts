import { useMutation, useQuery } from '@tanstack/react-query';

import { createPixCharge, getQuote, QUOTE_TTL_SECONDS, type CreatePixChargeInput } from './api';
import type { DepositAssetId } from './assets';

/** Extra time a quote stays usable if a refresh fails, before buying is blocked. */
const STALE_GRACE_MS = 15_000;

export function useCreatePixCharge() {
  return useMutation({ mutationFn: (input: CreatePixChargeInput) => createPixCharge(input) });
}

/**
 * Live market quote, refreshed every TTL while the screen is open.
 * `usableQuote` is null when there's no quote yet, or when refreshing failed
 * and the last one expired — money must never move on a stale price.
 */
export function useQuote(asset: DepositAssetId) {
  const query = useQuery({
    queryKey: ['deposit', 'quote', asset],
    queryFn: () => getQuote(asset),
    refetchInterval: QUOTE_TTL_SECONDS * 1000,
    staleTime: QUOTE_TTL_SECONDS * 1000,
    retry: 2,
  });

  const quote = query.data;
  // Failing for longer than the quote's lifetime (+grace) means it's expired.
  // Uses React Query's own timestamps, so it stays pure during render.
  const expired =
    query.isError &&
    query.errorUpdatedAt > query.dataUpdatedAt + QUOTE_TTL_SECONDS * 1000 + STALE_GRACE_MS;
  const usableQuote = quote && !expired ? quote : null;

  return {
    usableQuote,
    isLoading: query.isPending,
    /** No usable quote because the source failed. */
    isUnavailable: !usableQuote && query.isError,
    retry: () => void query.refetch(),
  };
}

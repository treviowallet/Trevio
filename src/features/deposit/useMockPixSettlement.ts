import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { creditAccount } from '@/features/wallet/credits';
import { useSession } from '@/stores/session';

import { getDepositAsset } from './assets';
import { usePixCharges } from './charges';
import { centsToDecimal } from './math';

/** How long the mock "bank" takes to confirm a Pix after the QR is created. */
const SETTLE_AFTER_MS = 12_000;

/**
 * MOCK: pretends every Pix charge gets paid a few seconds after it's created,
 * so the "money added" moment (glow + rolling balance) can be tried end to
 * end. Replace with the backend's payment webhook / push when it exists.
 */
export function useMockPixSettlement() {
  const queryClient = useQueryClient();
  const pending = usePixCharges((s) => s.pending);
  const settle = usePixCharges((s) => s.settle);
  const userName = useSession((s) => s.user?.name) || 'Você';
  const scheduled = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    for (const charge of pending) {
      if (scheduled.current.has(charge.id)) continue;
      const timer = setTimeout(() => {
        scheduled.current.delete(charge.id);
        settle(charge.id);
        creditAccount(queryClient, {
          id: charge.id,
          title: userName,
          createdAt: new Date().toISOString(),
          direction: 'in',
          kind: 'deposit',
          amount: centsToDecimal(charge.receiveCents),
          token: getDepositAsset(charge.asset).ticker,
          fiatAmount: centsToDecimal(charge.payCents),
          status: 'completed',
          pix: { endToEndId: `E${charge.id}`.padEnd(32, '0').slice(0, 32) },
          feeBRL: '0.00',
        });
      }, SETTLE_AFTER_MS);
      scheduled.current.set(charge.id, timer);
    }
  }, [pending, settle, queryClient, userName]);

  useEffect(() => {
    const timers = scheduled.current;
    return () => timers.forEach(clearTimeout);
  }, []);
}

import { useEffect, useRef, useState } from 'react';

import { toast } from '@/design-system';
import type { Transaction } from '@/features/wallet/api';
import { useCredits } from '@/features/wallet/credits';
import { formatToken } from '@/lib/money/format';
import { playUiSound } from '@/lib/sound/uiSounds';

/** Toast + chime first, then the digits roll. */
const START_MS = 120;
const ROLL_MS = 650;

/** "Você recebeu 258,71 USDT" · "Depósito de 36,67 USDT confirmado" */
function creditMessage(tx: Transaction): string {
  const amount = formatToken(tx.amount, tx.token);
  return tx.kind === 'deposit' ? `Depósito de ${amount} confirmado` : `Você recebeu ${amount}`;
}

/**
 * Plays the "money arrived" moment once per credit, when the Home is on screen
 * (a credit that lands on another tab waits for the Home): standard success
 * toast with the amount + "money in" chime → balance rolls to the new value.
 *
 * `heldBack` is the credit whose amount the balance should not show yet, so
 * the roll goes from the old value to the new one.
 */
export function useCreditCelebration(focused: boolean) {
  const last = useCredits((s) => s.last);
  const [revealedId, setRevealedId] = useState<string | null>(null);
  const handled = useRef<string | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    if (!focused || !last || handled.current === last.id) return;
    handled.current = last.id;
    timers.current.push(
      setTimeout(() => {
        toast.success(creditMessage(last.transaction));
        playUiSound('moneyIn');
      }, START_MS),
      setTimeout(() => setRevealedId(last.id), ROLL_MS),
    );
  }, [focused, last]);

  // Timers outlive focus changes (the sequence finishes), not the screen.
  useEffect(() => {
    const pendingTimers = timers.current;
    return () => pendingTimers.forEach(clearTimeout);
  }, []);

  const heldBack = last && revealedId !== last.id ? last.transaction : null;
  return { heldBack };
}

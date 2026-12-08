import { Stack } from 'expo-router';

import { colors } from '@/design-system';
import { usePixCharges } from '@/features/deposit/charges';
import { PixQrSheet } from '@/features/deposit/components/PixQrSheet';
import { useMockPixSettlement } from '@/features/deposit/useMockPixSettlement';
import { usePriceAlertWatcher } from '@/features/market/usePriceAlertWatcher';
import { TransactionDetailsSheet } from '@/features/transactions/components/TransactionDetailsSheet';
import { useTransactionDetails } from '@/features/transactions/details';

export default function AppLayout() {
  const shownCharge = usePixCharges((s) => s.shown);
  const showCharge = usePixCharges((s) => s.show);
  // MOCK: confirms pending Pix deposits after a few seconds (see the hook).
  useMockPixSettlement();
  // Mercado price alerts fire from any screen while the app is open.
  usePriceAlertWatcher();
  const shownTransaction = useTransactionDetails((s) => s.shown);
  const showTransaction = useTransactionDetails((s) => s.show);

  return (
    <>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      />

      {/* One instance of each sheet for the whole signed-in app (Home, Transações…). */}
      <PixQrSheet charge={shownCharge} onClose={() => showCharge(null)} />
      <TransactionDetailsSheet transaction={shownTransaction} onClose={() => showTransaction(null)} />
    </>
  );
}

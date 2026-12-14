import { useQueryClient } from '@tanstack/react-query';
import { router, useIsFocused } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, RefreshControl, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  colors,
  PressableScale,
  scale,
  screenGutter,
  spacing,
  Text,
  toast,
} from '@/design-system';
import { nextAccount } from '@/features/accounts/currencies';
import { BalanceSummary } from '@/features/home/components/BalanceSummary';
import { DepositSheet } from '@/features/home/components/DepositSheet';
import { HomeHeader } from '@/features/home/components/HomeHeader';
import { QuickActions } from '@/features/home/components/QuickActions';
import { RefreshOrb } from '@/features/home/components/RefreshOrb';
import { SetupBanner } from '@/features/home/components/SetupBanner';
import { usePullToRefresh } from '@/features/home/hooks/usePullToRefresh';
import { TransactionRow } from '@/features/home/components/TransactionRow';
import { chargeToTransaction, usePixCharges } from '@/features/deposit/charges';
import { useTabBarHeight } from '@/features/navigation/TabBar';
import { useSendDraft } from '@/features/send/store';
import { SetupSheet } from '@/features/setup/components/SetupSheet';
import { type SetupStepId, useSetup, useSetupProgress } from '@/features/setup/progress';
import { ScanCard, type ScanOrigin } from '@/features/pay/components/ScanCard';
import { useTransactionDetails } from '@/features/transactions/details';
import { useWalletSummary, walletKeys } from '@/features/wallet/queries';
import { signOutSupabase } from '@/lib/supabase/client';
import { useCreditCelebration } from '@/features/home/hooks/useCreditCelebration';
import { accountForToken, creditAccount } from '@/features/wallet/credits';
import { mockIncomingTransfer } from '@/features/wallet/mockCredits';
import { addAmounts } from '@/lib/money/cents';
import { usePreferences } from '@/stores/preferences';
import { useFirstName, useSession } from '@/stores/session';

/** Figma: "Página inicial" (Home screen filled). Wallet data is mocked. */
export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useTabBarHeight();
  const queryClient = useQueryClient();

  const firstName = useFirstName();
  const clearSession = useSession((s) => s.signOut);
  const hideBalance = usePreferences((s) => s.hideBalance);
  const toggleHideBalance = usePreferences((s) => s.toggleHideBalance);
  const accountCurrency = usePreferences((s) => s.accountCurrency);
  const setAccountCurrency = usePreferences((s) => s.setAccountCurrency);
  // Back on every launch until documents, first money and card are all done.
  const setup = useSetupProgress();
  const dismissSetupBanner = useSetup((s) => s.dismissBanner);

  // Flag pill: next currency account; only the balance follows it.
  const switchAccount = () => {
    const next = nextAccount(accountCurrency);
    setAccountCurrency(next.id);
    toast.success(`Você está na conta em ${next.name}`);
  };

  const { data: wallet } = useWalletSummary();
  const [depositOpen, setDepositOpen] = useState(false);

  // Money arriving: toast with the amount + chime, and the balance rolls to the
  // new value (until then it keeps showing the amount before the credit).
  const { heldBack: held } = useCreditCelebration(useIsFocused());
  const balance = wallet?.balances[accountCurrency];
  const shownBalance =
    balance !== undefined && held && accountForToken(held.token) === accountCurrency
      ? addAmounts(balance, `-${held.amount}`)
      : balance;

  // "Enviar": a fresh send flow every time.
  const resetSend = useSendDraft((s) => s.reset);
  const startSend = () => {
    resetSend();
    router.push('/send/source');
  };

  // DEV ONLY: long-press the balance to simulate receiving a Pix.
  const simulateIncoming = () => creditAccount(queryClient, mockIncomingTransfer());

  // "Pagar": camera card that grows out of the tapped button.
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanOrigin, setScanOrigin] = useState<ScanOrigin | null>(null);
  const openScanner = (origin: ScanOrigin) => {
    setScanOrigin(origin);
    setScannerOpen(true);
  };
  const handleScanned = (target: { kind: 'pix' | 'crypto' }) => {
    setScannerOpen(false);
    // The payment flow itself comes next; for now confirm what was read.
    toast.success(target.kind === 'pix' ? 'QR Code Pix lido' : 'Endereço de carteira lido');
  };

  // Open Pix purchases appear first as "Pagamento pendente"; tapping one
  // reopens its QR code.
  const userName = useSession((s) => s.user?.name) || 'Você';
  const pendingCharges = usePixCharges((s) => s.pending);
  const showCharge = usePixCharges((s) => s.show);
  const showDetails = useTransactionDetails((s) => s.show);

  const { scrollHandler, pull, refreshing, spacerStyle, start } = usePullToRefresh(() =>
    queryClient.refetchQueries({ queryKey: walletKeys.summary }),
  );

  const soon = (what: string) => Alert.alert('Em breve', `${what} ainda não está disponível.`);

  // Setup checklist: one sheet closes before the next action opens.
  const [setupOpen, setSetupOpen] = useState(false);
  const afterSetupCloses = (action: () => void) => {
    setSetupOpen(false);
    setTimeout(action, 320);
  };
  const startSetupStep = (step: SetupStepId) => {
    if (step === 'deposit') afterSetupCloses(() => setDepositOpen(true));
    // TODO: identity verification (KYC) and card request flows.
    else if (step === 'documents') afterSetupCloses(() => soon('A verificação de identidade'));
    else afterSetupCloses(() => soon('O cartão'));
  };
  const setupHelp = () =>
    afterSetupCloses(() =>
      Alert.alert('Em breve', 'O atendimento pelo app estará disponível em breve.'),
    );

  const signOut = async () => {
    try {
      await signOutSupabase();
    } catch {
      // Local route state must still clear if the local Auth service is offline.
    }
    clearSession();
  };

  const openProfile = () =>
    Alert.alert(firstName || 'Perfil', undefined, [
      { text: 'Sair da conta', style: 'destructive', onPress: signOut },
      { text: 'Cancelar', style: 'cancel' },
    ]);

  return (
    <View style={styles.screen}>
      <View style={styles.content}>
        {/* Sits behind the content; revealed as the user pulls down. */}
        <View style={[styles.orbSlot, { top: insets.top + spacing.xs }]} pointerEvents="none">
          <RefreshOrb pull={pull} refreshing={refreshing} />
        </View>

        <Animated.ScrollView
          onScroll={scrollHandler}
          scrollEventThrottle={16}
          contentContainerStyle={{
            paddingTop: insets.top + scale(36),
            paddingBottom: tabBarHeight + spacing.lg,
          }}
          showsVerticalScrollIndicator={false}
          // iOS uses the custom orb (rubber-band overscroll); Android has no
          // overscroll offset, so it keeps the native control driving the same flow.
          refreshControl={
            Platform.OS === 'android' ? (
              <RefreshControl refreshing={refreshing} onRefresh={start} colors={[colors.primary]} />
            ) : undefined
          }
        >
          <Animated.View style={spacerStyle} />
          <View style={styles.header}>
            <HomeHeader
              firstName={firstName}
              hideBalance={hideBalance}
              onToggleBalance={toggleHideBalance}
              onPressProfile={openProfile}
              currency={accountCurrency}
              onPressCurrency={switchAccount}
            />

            <PressableScale style={styles.companyEntry} onPress={() => router.push('/company')}>
              <View style={styles.companyEntryText}>
                <Text variant="label">Gastos da empresa</Text>
                <Text variant="caption" color="textTertiary">
                  Policies, tesouraria e despesas via API local
                </Text>
              </View>
              <Text variant="label" color="primary">Abrir</Text>
            </PressableScale>

            <View style={styles.balanceSection}>
              <BalanceSummary
                balance={shownBalance}
                currency={accountCurrency}
                change24h={wallet?.change24h}
                hidden={hideBalance}
                onLongPress={__DEV__ ? simulateIncoming : undefined}
              />
              <QuickActions
                onSend={startSend}
                onDeposit={() => setDepositOpen(true)}
                onPay={(e) => openScanner({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })}
              />
            </View>
          </View>

          {setup.showBanner && (
            <SetupBanner
              completed={setup.completed}
              total={setup.total}
              onPress={() => setSetupOpen(true)}
              onDismiss={dismissSetupBanner}
              style={styles.setupBanner}
            />
          )}

          <View style={styles.transactions}>
            <View style={styles.transactionsHeader}>
              <Text variant="label" accessibilityRole="header">
                Transações
              </Text>
              <PressableScale
                haptic={false}
                hitSlop={8}
                onPress={() => router.navigate('/transactions')}
              >
                <Text variant="caption" color="textSeeAll">
                  Ver todas
                </Text>
              </PressableScale>
            </View>

            <View style={styles.list}>
              {pendingCharges.map((charge) => (
                <TransactionRow
                  key={charge.id}
                  transaction={chargeToTransaction(charge, userName)}
                  hidden={hideBalance}
                  onPress={() => showCharge(charge)}
                />
              ))}
              {wallet?.recentTransactions.map((tx) => (
                <TransactionRow
                  key={tx.id}
                  transaction={tx}
                  hidden={hideBalance}
                  onPress={() => showDetails(tx)}
                />
              ))}
            </View>
          </View>
        </Animated.ScrollView>
      </View>

      <ScanCard
        visible={scannerOpen}
        origin={scanOrigin}
        onClose={() => setScannerOpen(false)}
        onScanned={handleScanned}
      />

      <DepositSheet
        visible={depositOpen}
        onClose={() => setDepositOpen(false)}
        onPix={() => {
          setDepositOpen(false);
          // Let the sheet start closing before the screen pushes.
          setTimeout(() => router.push('/deposit/asset'), 180);
        }}
        onCrypto={() => {
          setDepositOpen(false);
          setTimeout(() => soon('O depósito via cripto'), 300);
        }}
      />

      <SetupSheet
        visible={setupOpen}
        onClose={() => setSetupOpen(false)}
        onStart={startSetupStep}
        onHelp={setupHelp}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  content: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  orbSlot: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  header: {
    gap: scale(48),
    paddingHorizontal: screenGutter,
    paddingBottom: spacing.md,
  },
  companyEntry: {
    padding: spacing.md,
    borderRadius: scale(18),
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  companyEntryText: { gap: spacing.xxs },
  balanceSection: {
    gap: spacing.xl,
  },
  setupBanner: {
    // Padding, not margin: it collapses with the banner when closed.
    paddingTop: spacing.md,
    paddingHorizontal: screenGutter,
  },
  transactions: {
    marginTop: spacing.lg,
    gap: spacing.md,
    paddingHorizontal: screenGutter,
  },
  transactionsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  list: {
    gap: spacing.xs,
  },
});

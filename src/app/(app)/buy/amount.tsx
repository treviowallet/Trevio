import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  AmountText,
  type AmountDigit,
  BackButton,
  Button,
  colors,
  duration,
  easing,
  NumberPad,
  PressableScale,
  radius,
  scale,
  screenGutter,
  sizes,
  spacing,
  Text,
} from '@/design-system';
import { getAccount } from '@/features/accounts/currencies';
import { appendDigit, centsToDecimal } from '@/features/deposit/math';
import { CoinAvatar } from '@/features/market/components/CoinAvatar';
import { PayFromSheet } from '@/features/market/components/buy/PayFromSheet';
import { formatUnits, unitsFor, useCoinPurchase } from '@/features/market/purchase';
import { useBuyPrices } from '@/features/market/queries';
import { balanceCents } from '@/features/send/conversion';
import { useWalletSummary } from '@/features/wallet/queries';
import { formatCurrency } from '@/lib/money/format';

const TYPING_CAP_CENTS = 999_999_99;

/**
 * "Informe a quantidade" for a market coin: the user types how much of a
 * balance to spend and sees, live, how much of the coin it buys.
 */
export default function BuyAmountScreen() {
  const insets = useSafeAreaInsets();
  const coin = useCoinPurchase((s) => s.coin);
  const source = useCoinPurchase((s) => s.source);
  const draftCents = useCoinPurchase((s) => s.payCents);
  const setSource = useCoinPurchase((s) => s.setSource);
  const setAmount = useCoinPurchase((s) => s.setAmount);
  const { data: wallet } = useWalletSummary();
  const prices = useBuyPrices(coin?.id ?? '');
  const [payFromOpen, setPayFromOpen] = useState(false);
  // Typed digits, each with an id so it animates as one element as it moves.
  const [digits, setDigits] = useState<AmountDigit[]>(() =>
    draftCents > 0
      ? String(draftCents)
          .split('')
          .map((digit, id) => ({ id, digit }))
      : [],
  );
  const [nextId, setNextId] = useState(() => (draftCents > 0 ? String(draftCents).length : 0));
  const cents = digits.length ? Number(digits.map((d) => d.digit).join('')) : 0;

  if (!coin) return null;

  const typeDigit = (digit: string) => {
    if (cents === 0 && digit === '0') return; // no leading zeros
    if (appendDigit(cents, digit, TYPING_CAP_CENTS) === cents) return; // at the cap
    setDigits((list) => [...list, { id: nextId, digit }]);
    setNextId((id) => id + 1);
  };

  const price = prices.data?.[source] ?? null;
  const units = price ? unitsFor(cents, price) : 0;
  const available = balanceCents(wallet?.balances[source]);
  const overBalance = cents > available;
  const canReview = cents > 0 && !overBalance && !!price;

  // "US$ 0,00" → "US$ " (the symbol stays still while the digits animate).
  const zeroText = formatCurrency('0', source);
  const amountPrefix = zeroText.slice(0, zeroText.search(/\d/));
  const availableText = formatCurrency(centsToDecimal(available), source);
  const balanceLabel = overBalance
    ? `Saldo insuficiente · ${availableText}`
    : `Saldo disponível: ${availableText}`;
  const symbol = coin.symbol.toUpperCase();

  const review = () => {
    if (!canReview || !price) return;
    // Reais value for the receipt: the amount itself, or the coin at its BRL price.
    const brlPrice = prices.data?.BRL ?? null;
    const fiatCents = source === 'BRL' ? cents : brlPrice ? Math.floor(units * brlPrice * 100) : 0;
    setAmount(cents, price, fiatCents);
    router.push('/buy/review');
  };

  const fade = {
    entering: FadeIn.duration(duration.base).easing(easing.out),
    exiting: FadeOut.duration(duration.fast),
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + scale(36) }]}>
      <View style={styles.top}>
        <View style={styles.header}>
          <BackButton onPress={() => router.back()} />
          <Text variant="label" style={styles.headerTitle} accessibilityRole="header">
            Comprar {symbol}
          </Text>
        </View>

        <View style={styles.amountBlock}>
          <Text variant="label" color="textFaint">
            Quanto você quer investir?
          </Text>
          <AmountText
            digits={digits}
            prefix={amountPrefix}
            fontSize={AMOUNT_SIZE}
            lineHeight={AMOUNT_LINE}
            accessibilityLabel={`Valor: ${formatCurrency(centsToDecimal(cents), source)}`}
          />
          {/* What that buys, at the live CoinGecko price. */}
          <View style={styles.hint}>
            {prices.isError && !price ? (
              <PressableScale
                haptic={false}
                onPress={() => void prices.refetch()}
                accessibilityRole="button"
              >
                <Text variant="caption" color="danger">
                  Cotação indisponível · Tentar de novo
                </Text>
              </PressableScale>
            ) : (
              <View style={styles.receive}>
                <CoinAvatar id={coin.id} uri={coin.image} symbol={symbol} size={RECEIVE_AVATAR} />
                <Text variant="caption" color="textRowSecondary">
                  {price ? `Você recebe ≈ ${formatUnits(units, symbol)}` : '…'}
                </Text>
              </View>
            )}
          </View>
        </View>
      </View>

      <View style={[styles.keyboard, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
        <PressableScale
          haptic={false}
          pressedScale={0.99}
          onPress={() => setPayFromOpen(true)}
          accessibilityLabel={`${balanceLabel}. Toque para trocar a conta de pagamento`}
          style={styles.pairRow}
        >
          <View style={styles.pairLeft}>
            <View style={styles.flags}>
              <Image source={getAccount(source).flag} style={[styles.flag, styles.flagBack]} />
              <CoinAvatar id={coin.id} uri={coin.image} symbol={symbol} size={FLAG} />
            </View>
            <Animated.View key={overBalance ? 'over' : 'balance'} {...fade} style={styles.pairText}>
              <Text
                variant="label"
                color={overBalance ? 'danger' : 'textPrimary'}
                numberOfLines={1}
              >
                {balanceLabel}
              </Text>
            </Animated.View>
          </View>
          <Image source={require('@/assets/icons/deposit/pencil.svg')} style={styles.pencil} />
        </PressableScale>

        <Button title="Revisar" disabled={!canReview} onPress={review} />

        <NumberPad
          onDigit={typeDigit}
          onBackspace={() => setDigits((list) => list.slice(0, -1))}
          onClear={() => setDigits([])}
        />
      </View>

      <PayFromSheet
        visible={payFromOpen}
        onClose={() => setPayFromOpen(false)}
        selected={source}
        balances={wallet?.balances}
        onSelect={(account) => {
          setSource(account);
          setPayFromOpen(false);
        }}
      />
    </View>
  );
}

const FLAG = scale(24);
const RECEIVE_AVATAR = scale(16);
const AMOUNT_SIZE = scale(48);
const AMOUNT_LINE = scale(57.6);

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'space-between',
    backgroundColor: colors.background,
  },
  top: {
    gap: scale(100),
    paddingHorizontal: screenGutter,
  },
  header: {
    height: sizes.icon,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerTitle: {
    position: 'absolute',
    left: 0,
    right: 0,
    textAlign: 'center',
    pointerEvents: 'none',
  },
  amountBlock: {
    gap: spacing.xs,
  },
  hint: {
    minHeight: scale(16),
  },
  receive: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  keyboard: {
    gap: spacing.md,
    paddingTop: spacing.md,
    paddingHorizontal: scale(7.67),
  },
  pairRow: {
    height: sizes.control,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: spacing.xs,
    paddingRight: spacing.md,
    borderRadius: radius.lg,
  },
  pairLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  pairText: {
    flexShrink: 1,
  },
  flags: {
    flexDirection: 'row',
  },
  flag: {
    width: FLAG,
    height: FLAG,
    borderRadius: FLAG / 2,
  },
  flagBack: {
    marginRight: -scale(10),
  },
  pencil: {
    width: scale(20),
    height: scale(20),
  },
});

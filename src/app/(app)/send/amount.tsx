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
import { appendDigit, centsToDecimal, rateToMicros } from '@/features/deposit/math';
import { useQuote } from '@/features/deposit/queries';
import {
  balanceCents,
  DISPLAY_CURRENCY,
  flagOfAccount,
  flagOfToken,
  pairFor,
  receiveCentsFor,
} from '@/features/send/conversion';
import { isWalletKey } from '@/features/send/keys';
import { useSendDraft } from '@/features/send/store';
import { useWalletSummary } from '@/features/wallet/queries';
import { formatCurrency } from '@/lib/money/format';

const TYPING_CAP_CENTS = 999_999_99;

/** Figma "5. Usuário informa o valor" (+ "filled"). */
export default function SendAmountScreen() {
  const insets = useSafeAreaInsets();
  const source = useSendDraft((s) => s.source);
  const recipient = useSendDraft((s) => s.recipient);
  const draftCents = useSendDraft((s) => s.amountCents);
  const setAmounts = useSendDraft((s) => s.setAmounts);
  const { data: wallet } = useWalletSummary();
  // Typed digits, each with an id so it animates as one element as it moves.
  const [digits, setDigits] = useState<AmountDigit[]>(() =>
    draftCents > 0 ? String(draftCents).split('').map((digit, id) => ({ id, digit })) : [],
  );
  const [nextId, setNextId] = useState(() => (draftCents > 0 ? String(draftCents).length : 0));
  const cents = digits.length ? Number(digits.map((d) => d.digit).join('')) : 0;

  const typeDigit = (digit: string) => {
    if (cents === 0 && digit === '0') return; // no leading zeros
    if (appendDigit(cents, digit, TYPING_CAP_CENTS) === cents) return; // at the cap
    setDigits((list) => [...list, { id: nextId, digit }]);
    setNextId((id) => id + 1);
  };

  const pair = pairFor(source ?? 'USD', !!recipient && isWalletKey(recipient.keyType));
  // The stablecoin that sets the BRL value: converts Pix payouts and values
  // wallet transfers in reais. A real-to-real Pix needs no quote at all.
  const valuationAsset = pair.from === 'BRL' ? (pair.to === 'BRL' ? null : pair.to) : pair.from;
  const { usableQuote: quote, isUnavailable, retry } = useQuote(valuationAsset ?? 'USDT');
  // Only a conversion needs the quote to go ahead. A crypto-to-crypto
  // transfer still records its value in reais when the quote is there, but
  // never waits for it or shows it.
  const needsQuote = pair.quoteAsset !== null;
  const rateMicros = valuationAsset !== null && quote ? rateToMicros(quote.rate) : 0;
  const receiveCents = receiveCentsFor(pair, cents, rateMicros);
  const fiatCents =
    pair.from === 'BRL' ? cents : pair.to === 'BRL' ? receiveCents : Math.floor((cents * rateMicros) / 1_000_000);

  if (!source || !recipient) return null;

  const fromCurrency = DISPLAY_CURRENCY[pair.from];
  const toCurrency = DISPLAY_CURRENCY[pair.to];
  const available = balanceCents(wallet?.balances[source]);
  const overBalance = cents > available;
  const canReview = cents > 0 && !overBalance && (!needsQuote || !!quote);
  // "US$ 0,00" → "US$ " (the symbol stays still while the digits animate).
  const zeroText = formatCurrency('0', fromCurrency);
  const amountPrefix = zeroText.slice(0, zeroText.search(/\d/));
  const availableText = formatCurrency(centsToDecimal(available), fromCurrency);
  const balanceLabel = overBalance
    ? `Saldo insuficiente · ${availableText}`
    : `Saldo disponível: ${availableText}`;
  // What the recipient gets, when it's a conversion: reais for a Pix paid
  // from dollars / euros, USDT for a wallet funded with reais. Nothing for a
  // crypto-to-crypto transfer (same token on-chain) or a real-to-real Pix.
  const converted = pair.from !== pair.to ? { cents: receiveCents, currency: toCurrency } : null;

  const review = () => {
    if (!canReview) return;
    setAmounts(cents, receiveCents, pair.quoteAsset && quote ? quote.rate : null, fiatCents);
    router.push('/send/review');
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
            Informe o valor
          </Text>
        </View>

        <View style={styles.amountBlock}>
          <AmountText
            digits={digits}
            prefix={amountPrefix}
            fontSize={AMOUNT_SIZE}
            lineHeight={AMOUNT_LINE}
            accessibilityLabel={`Valor: ${formatCurrency(centsToDecimal(cents), fromCurrency)}`}
          />
          {/* The same amount in the other currency (reais, or the token a
              real-funded wallet transfer delivers). */}
          {converted && (
            <View style={styles.hint}>
              {needsQuote && isUnavailable ? (
                <PressableScale haptic={false} onPress={retry} accessibilityRole="button">
                  <Text variant="caption" color="danger">
                    Cotação indisponível · Tentar de novo
                  </Text>
                </PressableScale>
              ) : (
                <Text variant="caption" color="textRowSecondary">
                  {needsQuote && !quote
                    ? '…'
                    : formatCurrency(centsToDecimal(converted.cents), converted.currency)}
                </Text>
              )}
            </View>
          )}
        </View>
      </View>

      <View style={[styles.keyboard, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
        <PressableScale
          haptic={false}
          pressedScale={0.99}
          onPress={() => router.dismissTo('/send/source')}
          accessibilityLabel={`${balanceLabel}. Toque para trocar a conta de origem`}
          style={styles.pairRow}
        >
          <View style={styles.pairLeft}>
            <View style={styles.flags}>
              <Image source={flagOfAccount(source)} style={[styles.flag, styles.flagBack]} />
              <Image source={flagOfToken(pair.to)} style={styles.flag} />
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
    </View>
  );
}

const FLAG = scale(24);
const AMOUNT_SIZE = scale(48);
const AMOUNT_LINE = scale(57.6);

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'space-between',
    backgroundColor: colors.background,
  },
  top: {
    gap: scale(140),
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

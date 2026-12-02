import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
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
import { BRL_FLAG, getDepositAsset, isSameCurrency } from '@/features/deposit/assets';
import { AmountCard } from '@/features/deposit/components/AmountCard';
import { QuoteInfoSheet } from '@/features/deposit/components/QuoteInfoSheet';
import {
  appendDigit,
  assetToBrlCents,
  brlToAssetCents,
  centsToDecimal,
  rateToMicros,
  removeDigit,
} from '@/features/deposit/math';
import { formatRate } from '@/features/deposit/format';
import { useQuote } from '@/features/deposit/queries';
import { MAX_PURCHASE_CENTS, MIN_PURCHASE_CENTS, usePurchaseDraft } from '@/features/deposit/store';
import { formatBRL, formatWithSign } from '@/lib/money/format';

/** Which currency the keypad types into. */
type Typed = 'brl' | 'asset';

/** Cards settle into their new places after a swap. */
const swapIn = FadeIn.duration(duration.base).easing(easing.out);

/** Typing cap (well above the purchase limit, so the limit message can show). */
const TYPING_CAP_CENTS = 999_999_99;

/** Figma: "4. Enter amount" (empty + filled). Quote is mocked — see deposit/api.ts. */
export default function AmountScreen() {
  const insets = useSafeAreaInsets();
  const { asset: assetParam } = useLocalSearchParams<{ asset?: string }>();
  const asset = getDepositAsset(assetParam);
  const sameCurrency = isSameCurrency(asset.id);
  const setAmounts = usePurchaseDraft((s) => s.setAmounts);
  const setAsset = usePurchaseDraft((s) => s.setAsset);

  const { usableQuote: quote, isUnavailable, retry } = useQuote(asset.id);
  const rateMicros = quote ? rateToMicros(quote.rate) : 0;

  // Always a purchase. Default order: reais (Pix) on top, asset below; the
  // swap flips it to the asset on top ("Você compra") and reais below
  // ("Você paga"). The keypad types into one currency; the other comes from the quote.
  const [assetFirst, setAssetFirst] = useState(false);
  const [typed, setTyped] = useState<Typed>('brl');
  const [typedCents, setTypedCents] = useState(0);
  const [quoteInfoOpen, setQuoteInfoOpen] = useState(false);

  const brlCents = typed === 'brl' ? typedCents : assetToBrlCents(typedCents, rateMicros);
  const assetCents = typed === 'asset' ? typedCents : brlToAssetCents(typedCents, rateMicros);

  const tooLow = brlCents > 0 && brlCents < MIN_PURCHASE_CENTS;
  const tooHigh = brlCents > MAX_PURCHASE_CENTS;
  const canContinue = !!quote && brlCents >= MIN_PURCHASE_CENTS && !tooHigh;

  const swapRotation = useSharedValue(0);
  const swapStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${swapRotation.get()}deg` }],
  }));

  // Swap: the currencies trade places. Each amount travels with its
  // currency, so the numbers the user typed stay the same.
  const swapCurrencies = () => {
    const nextAssetFirst = !assetFirst;
    // The keypad stays on the top card: whichever currency moves up is typed.
    const top: Typed = nextAssetFirst ? 'asset' : 'brl';
    if (top !== typed) {
      setTypedCents(top === 'brl' ? brlCents : assetCents);
      setTyped(top);
    }
    setAssetFirst(nextAssetFirst);
    swapRotation.set(
      withTiming(swapRotation.get() + 180, { duration: duration.slow, easing: easing.out }),
    );
  };

  // Tapping a card types into it, keeping both values.
  const typeInto = (next: Typed) => {
    if (next === typed) return;
    setTypedCents(next === 'brl' ? brlCents : assetCents);
    setTyped(next);
  };

  const handleContinue = () => {
    if (!quote || !canContinue) return;
    // The review reads the draft: keep its asset in step with this screen's.
    setAsset(asset.id);
    setAmounts(brlCents, assetCents, quote);
    router.push('/deposit/review');
  };

  const brlCard = {
    amount: brlCents > 0 ? formatBRL(centsToDecimal(brlCents)) : null,
    placeholder: 'R$ 0',
    chipFlag: BRL_FLAG,
    chipLabel: 'PIX',
    active: typed === 'brl',
    onPress: () => typeInto('brl'),
  };
  const assetCard = {
    amount: assetCents > 0 ? formatWithSign(centsToDecimal(assetCents), asset.sign) : null,
    placeholder: `${asset.sign} 0`,
    chipFlag: asset.flag,
    chipLabel: asset.ticker,
    active: typed === 'asset',
    onPress: () => typeInto('asset'),
  };
  const topCard = assetFirst ? assetCard : brlCard;
  const bottomCard = assetFirst ? brlCard : assetCard;

  const rateLabel = quote ? formatRate(quote.rate) : '…';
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
            Informe a quantidade
          </Text>
        </View>

        <View style={styles.cards}>
          <Animated.View key={`top-${assetFirst}`} entering={swapIn}>
            <AmountCard
              label="Você compra"
              labelColor="textFaint"
              amountColor="textBalance"
              {...topCard}
            />
          </Animated.View>
          <Animated.View key={`bottom-${assetFirst}`} entering={swapIn}>
            <AmountCard
              label={assetFirst ? 'Você paga' : 'Você recebe'}
              labelColor="textAction"
              amountColor="textPrimary"
              {...bottomCard}
            />
          </Animated.View>

          {/* Reais for reais has nothing to swap. */}
          {!sameCurrency && (
            <View style={styles.swapSlot} pointerEvents="box-none">
              <PressableScale
                accessibilityLabel="Inverter as moedas"
                pressedScale={0.9}
                onPress={swapCurrencies}
                style={styles.swap}
              >
                <Animated.View style={swapStyle}>
                  <Image
                    source={require('@/assets/icons/deposit/arrows-down-up.svg')}
                    style={styles.swapIcon}
                  />
                </Animated.View>
              </PressableScale>
            </View>
          )}
        </View>

        <View style={styles.hint}>
          {(tooLow || tooHigh) && (
            <Animated.View key={tooLow ? 'low' : 'high'} {...fade}>
              <Text variant="caption" color="danger" style={styles.center}>
                {tooLow
                  ? `Valor mínimo: ${formatBRL(centsToDecimal(MIN_PURCHASE_CENTS))}`
                  : `Valor máximo por Pix: ${formatBRL(centsToDecimal(MAX_PURCHASE_CENTS))}`}
              </Text>
            </Animated.View>
          )}
        </View>
      </View>

      <View style={[styles.keyboard, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
        {sameCurrency ? (
          // Reais into the BRL account: nothing to quote.
          <View style={[styles.quote, styles.quoteRow]}>
            <View style={styles.quoteLeft}>
              <Image source={BRL_FLAG} style={styles.quoteFlag} />
              <Text variant="label" color="textRowSecondary">
                Sem conversão · você recebe o mesmo valor
              </Text>
            </View>
          </View>
        ) : (
          <PressableScale
            haptic={false}
            pressedScale={0.99}
            onPress={() => (isUnavailable ? retry() : setQuoteInfoOpen(true))}
            accessibilityLabel={
              isUnavailable
                ? 'Cotação indisponível. Toque para tentar de novo'
                : `Cotação do ${asset.fiatName}: ${rateLabel}. Toque para ver detalhes`
            }
            style={styles.quote}
          >
            <View style={styles.quoteRow}>
              <View style={styles.quoteLeft}>
                <View style={styles.flags}>
                  <Image source={BRL_FLAG} style={[styles.quoteFlag, styles.quoteFlagBack]} />
                  <Image source={asset.flag} style={styles.quoteFlag} />
                </View>
                {isUnavailable ? (
                  <Text variant="label" color="danger">
                    Cotação indisponível · Tentar de novo
                  </Text>
                ) : (
                  <Text variant="label" color="textRowSecondary">
                    Cotação do {asset.fiatName}: {rateLabel}
                  </Text>
                )}
              </View>
              {!isUnavailable && (
                <Image
                  source={require('@/assets/icons/deposit/info.svg')}
                  tintColor={colors.textRowSecondary}
                  style={styles.info}
                />
              )}
            </View>
          </PressableScale>
        )}

        <Button title="Continuar" disabled={!canContinue} onPress={handleContinue} />

        <NumberPad
          onDigit={(d) => setTypedCents((c) => appendDigit(c, d, TYPING_CAP_CENTS))}
          onBackspace={() => setTypedCents(removeDigit)}
          onClear={() => setTypedCents(0)}
        />
      </View>

      <QuoteInfoSheet
        visible={quoteInfoOpen}
        onClose={() => setQuoteInfoOpen(false)}
        asset={asset}
        quote={quote}
      />
    </View>
  );
}

const SWAP = scale(32);
const QUOTE_FLAG = scale(24);

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'space-between',
    backgroundColor: colors.background,
  },
  top: {
    gap: spacing.xl + spacing.md,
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
  cards: {
    gap: spacing.sm,
  },
  swapSlot: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swap: {
    width: SWAP,
    height: SWAP,
    borderRadius: SWAP / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.swapButton,
  },
  swapIcon: {
    width: scale(20),
    height: scale(20),
  },
  hint: {
    minHeight: scale(16),
    marginTop: -spacing.lg,
  },
  center: {
    textAlign: 'center',
  },
  keyboard: {
    gap: spacing.xs,
    paddingTop: spacing.md,
    paddingHorizontal: scale(7.67),
  },
  quote: {
    paddingLeft: spacing.xs,
    paddingRight: spacing.md,
    borderRadius: radius.lg,
  },
  quoteRow: {
    height: sizes.control,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  quoteLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  flags: {
    flexDirection: 'row',
  },
  quoteFlag: {
    width: QUOTE_FLAG,
    height: QUOTE_FLAG,
    borderRadius: QUOTE_FLAG / 2,
  },
  quoteFlagBack: {
    marginRight: -scale(10),
  },
  info: {
    width: scale(18),
    height: scale(18),
  },
});

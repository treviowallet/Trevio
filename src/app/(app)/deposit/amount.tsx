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
import { BRL_FLAG, getDepositAsset } from '@/features/deposit/assets';
import { AmountCard } from '@/features/deposit/components/AmountCard';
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
import {
  MAX_PURCHASE_CENTS,
  MIN_PURCHASE_CENTS,
  usePurchaseDraft,
} from '@/features/deposit/store';
import { formatBRL, formatWithSign } from '@/lib/money/format';

type Side = 'pay' | 'receive';

const QUOTE_TIME = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Typing cap (well above the purchase limit, so the limit message can show). */
const TYPING_CAP_CENTS = 999_999_99;

/** Figma: "4. Enter amount" (empty + filled). Quote is mocked — see deposit/api.ts. */
export default function AmountScreen() {
  const insets = useSafeAreaInsets();
  const { asset: assetParam } = useLocalSearchParams<{ asset?: string }>();
  const asset = getDepositAsset(assetParam);
  const setAmounts = usePurchaseDraft((s) => s.setAmounts);

  const { usableQuote: quote, isUnavailable, retry } = useQuote(asset.id);
  const rateMicros = quote ? rateToMicros(quote.rate) : 0;

  // The side the keypad types into; the other side is derived from the quote.
  const [side, setSide] = useState<Side>('pay');
  const [typedCents, setTypedCents] = useState(0);
  const [showQuoteDetails, setShowQuoteDetails] = useState(false);

  const payCents = side === 'pay' ? typedCents : assetToBrlCents(typedCents, rateMicros);
  const receiveCents = side === 'receive' ? typedCents : brlToAssetCents(typedCents, rateMicros);

  const tooLow = payCents > 0 && payCents < MIN_PURCHASE_CENTS;
  const tooHigh = payCents > MAX_PURCHASE_CENTS;
  const canContinue = !!quote && payCents >= MIN_PURCHASE_CENTS && !tooHigh;

  // Swap: switch which card is being typed into, keeping both values.
  const swapRotation = useSharedValue(0);
  const swapStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${swapRotation.get()}deg` }],
  }));

  const selectSide = (next: Side) => {
    if (next === side) return;
    setTypedCents(next === 'pay' ? payCents : receiveCents);
    setSide(next);
    swapRotation.set(
      withTiming(swapRotation.get() + 180, { duration: duration.slow, easing: easing.out }),
    );
  };

  const handleContinue = () => {
    if (!quote || !canContinue) return;
    setAmounts(payCents, receiveCents, quote);
    router.push('/deposit/review');
  };

  const rateLabel = quote ? formatRate(quote.rate) : '…';
  const quoteTime = quote ? QUOTE_TIME.format(new Date(quote.marketTime)) : '';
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
          <AmountCard
            label="Você compra"
            labelColor="textFaint"
            amount={payCents > 0 ? formatBRL(centsToDecimal(payCents)) : null}
            placeholder="R$ 0"
            amountColor="textBalance"
            chipFlag={BRL_FLAG}
            chipLabel="PIX"
            active={side === 'pay'}
            onPress={() => selectSide('pay')}
          />
          <AmountCard
            label="Você recebe"
            labelColor="textAction"
            amount={receiveCents > 0 ? formatWithSign(centsToDecimal(receiveCents), asset.sign) : null}
            placeholder={`${asset.sign} 0`}
            amountColor="textPrimary"
            chipFlag={asset.flag}
            chipLabel={asset.ticker}
            active={side === 'receive'}
            onPress={() => selectSide('receive')}
          />

          <View style={styles.swapSlot} pointerEvents="box-none">
            <PressableScale
              accessibilityLabel="Inverter campo de digitação"
              pressedScale={0.9}
              onPress={() => selectSide(side === 'pay' ? 'receive' : 'pay')}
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
        <PressableScale
          haptic={false}
          pressedScale={0.99}
          onPress={() => (isUnavailable ? retry() : setShowQuoteDetails((v) => !v))}
          accessibilityLabel={
            isUnavailable
              ? 'Cotação indisponível. Toque para tentar de novo'
              : `Cotação do ${asset.fiatName}: ${rateLabel}`
          }
          accessibilityState={{ expanded: showQuoteDetails }}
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
                source={require('@/assets/icons/deposit/caret-down.svg')}
                tintColor={colors.textRowSecondary}
                style={[styles.caret, showQuoteDetails && styles.caretOpen]}
              />
            )}
          </View>
          {showQuoteDetails && quote && !isUnavailable && (
            <Animated.View {...fade} style={styles.quoteDetails}>
              <Text variant="caption" color="textRowSecondary">
                Dólar comercial (venda), atualizado às {quoteTime}
              </Text>
              <Text variant="caption" color="textRowSecondary">
                Taxa de serviço: {formatBRL(quote.fee)}
              </Text>
              <Text variant="caption" color="textRowSecondary">
                A cotação é atualizada a cada 30 segundos.
              </Text>
            </Animated.View>
          )}
        </PressableScale>

        <Button title="Continuar" disabled={!canContinue} onPress={handleContinue} />

        <NumberPad
          onDigit={(d) => setTypedCents((c) => appendDigit(c, d, TYPING_CAP_CENTS))}
          onBackspace={() => setTypedCents(removeDigit)}
          onClear={() => setTypedCents(0)}
        />
      </View>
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
  caret: {
    width: scale(16),
    height: scale(16),
  },
  caretOpen: {
    transform: [{ rotate: '180deg' }],
  },
  quoteDetails: {
    gap: spacing.xxs,
    paddingBottom: spacing.sm,
    paddingLeft: QUOTE_FLAG * 2 - scale(10) + spacing.xs,
  },
});

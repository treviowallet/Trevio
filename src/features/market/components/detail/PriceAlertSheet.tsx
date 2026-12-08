import { Image } from 'expo-image';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';

import {
  Button,
  colors,
  PressableScale,
  radius,
  scale,
  Sheet,
  spacing,
  Text,
  TextField,
  toast,
} from '@/design-system';

import { formatPrice } from '../../format';
import { directionFor, useWatchlist, type CoinRef } from '../../watchlist';
import { ICON } from './parts';

type Props = {
  visible: boolean;
  onClose: () => void;
  coin: CoinRef;
  /** Live USD price; null while loading. */
  price: number | null;
};

const QUICK_STEPS = [-10, -5, 5, 10] as const;

/** "US$ 1.234,56" → "1.234,56" (what the field shows). */
function toInput(value: number): string {
  return formatPrice(value, true).replace(/^US\$\s?/, '');
}

/** Reads "1.234,56", "0,00002" or "58.09" as a number. */
export function parsePriceInput(text: string): number | null {
  let s = text.replace(/[^\d.,]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if ((s.match(/\./g) ?? []).length > 1) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Create or remove price alerts for one coin. The alert fires once when the
 * price crosses the target (checked while the app is open) and then goes away.
 */
export function PriceAlertSheet({ visible, onClose, coin, price }: Props) {
  const allAlerts = useWatchlist((s) => s.alerts);
  const addAlert = useWatchlist((s) => s.addAlert);
  const removeAlert = useWatchlist((s) => s.removeAlert);
  const alerts = allAlerts.filter((a) => a.coin.id === coin.id);

  const [text, setText] = useState('');
  const close = () => {
    setText('');
    onClose();
  };

  const target = parsePriceInput(text);
  const sameAsNow = target !== null && price !== null && target === price;
  const canCreate = target !== null && price !== null && !sameAsNow;
  const direction = target !== null && price !== null ? directionFor(target, price) : null;
  const pct = target !== null && price ? (target / price - 1) * 100 : null;

  const create = () => {
    if (!canCreate || target === null || price === null) return;
    const alert = addAlert(coin, target, price);
    toast.success(
      `Alerta criado: ${coin.symbol} ${alert.direction === 'above' ? 'acima' : 'abaixo'} de ${formatPrice(target, true)}`,
    );
    setText('');
  };

  return (
    <Sheet visible={visible} onClose={close} showClose={false} showHandle>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.body}>
          <View style={styles.texts}>
            <Text variant="title3" accessibilityRole="header" style={styles.center}>
              Alerta de preço
            </Text>
            <Text variant="footnote" color="textTertiary" style={styles.center}>
              {price !== null
                ? `${coin.symbol} está em ${formatPrice(price, true)}. Avisamos quando chegar ao valor escolhido enquanto o app estiver aberto.`
                : 'Carregando o preço atual…'}
            </Text>
          </View>

          <View style={styles.field}>
            <TextField
              value={text}
              onChangeText={setText}
              placeholder={price !== null ? toInput(price) : 'Preço em dólar'}
              keyboardType="decimal-pad"
              accessibilityLabel="Preço alvo em dólar"
              returnKeyType="done"
              onSubmitEditing={create}
              renderIcon={() => (
                <Text variant="label" color="textRowSecondary">
                  US$
                </Text>
              )}
            />
            <Text variant="caption" color="textRowSecondary" style={styles.hint}>
              {sameAsNow
                ? 'Escolha um valor diferente do preço atual.'
                : direction && pct !== null
                  ? `Avisar quando ${direction === 'above' ? 'subir' : 'cair'} ${Math.abs(pct).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% até esse valor`
                  : 'Digite um valor ou use um atalho.'}
            </Text>
          </View>

          <View style={styles.quick}>
            {QUICK_STEPS.map((step) => (
              <PressableScale
                key={step}
                pressedScale={0.95}
                disabled={price === null}
                onPress={() => price !== null && setText(toInput(price * (1 + step / 100)))}
                accessibilityLabel={`${step > 0 ? 'Mais' : 'Menos'} ${Math.abs(step)}% do preço atual`}
                style={styles.quickPill}
              >
                <Text variant="caption" color="textStrong">
                  {step > 0 ? `+${step}%` : `${step}%`}
                </Text>
              </PressableScale>
            ))}
          </View>

          <Button title="Criar alerta" onPress={create} disabled={!canCreate} />

          {alerts.length > 0 && (
            <View style={styles.list}>
              <Text variant="label" color="textStrong">
                Alertas ativos
              </Text>
              {alerts.map((a) => (
                <View key={a.id} style={styles.alertRow}>
                  <Image
                    source={require('@/assets/icons/market/bell.svg')}
                    tintColor={colors.textRowSecondary}
                    style={styles.icon}
                  />
                  <Text variant="label" color="textAction" style={styles.flex} numberOfLines={1}>
                    {a.direction === 'above' ? 'Acima de ' : 'Abaixo de '}
                    <Text variant="label" color="textStrong">
                      {formatPrice(a.target, true)}
                    </Text>
                  </Text>
                  <PressableScale
                    pressedScale={0.9}
                    hitSlop={spacing.xs}
                    onPress={() => removeAlert(a.id)}
                    accessibilityLabel={`Remover alerta de ${formatPrice(a.target, true)}`}
                    style={styles.remove}
                  >
                    <Image
                      source={require('@/assets/icons/market/trash.svg')}
                      tintColor={colors.textAction}
                      style={styles.icon}
                    />
                  </PressableScale>
                </View>
              ))}
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: spacing.md,
  },
  texts: {
    gap: spacing.xs,
  },
  center: {
    textAlign: 'center',
  },
  field: {
    gap: spacing.xs,
  },
  hint: {
    paddingHorizontal: spacing.xxs,
  },
  quick: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  quickPill: {
    flex: 1,
    height: scale(32),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.full,
  },
  list: {
    gap: spacing.xs,
  },
  alertRow: {
    height: scale(44),
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderCurve: 'continuous',
  },
  flex: {
    flex: 1,
  },
  remove: {
    width: scale(28),
    height: scale(28),
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: {
    width: ICON,
    height: ICON,
  },
});

import { StyleSheet, View } from 'react-native';

import { Button, scale, spacing, Text } from '@/design-system';

import { CoinGeckoError } from '../api/client';

type Props = {
  error: unknown;
  onRetry: () => void;
  retrying?: boolean;
  /** Tighter layout for a section inside a screen. */
  compact?: boolean;
};

/** Explains why market data is missing and offers a retry. */
export function MarketErrorState({ error, onRetry, retrying, compact }: Props) {
  const rateLimited = error instanceof CoinGeckoError && error.isRateLimited;
  const offline = error instanceof CoinGeckoError && error.status === null;

  const title = rateLimited
    ? 'Muitas consultas seguidas'
    : offline
      ? 'Sem conexão com o mercado'
      : 'Não foi possível carregar o mercado';
  const message = rateLimited
    ? 'Aguarde alguns segundos e tente de novo.'
    : offline
      ? 'Verifique sua internet e tente novamente.'
      : 'Os dados da CoinGecko estão indisponíveis agora.';

  return (
    <View style={[styles.container, compact && styles.compact]} accessibilityLiveRegion="polite">
      <View style={styles.texts}>
        <Text variant="headline" color="textTitle" style={styles.center}>
          {title}
        </Text>
        <Text variant="body" color="textTertiary" style={styles.center}>
          {message}
        </Text>
      </View>
      <Button title="Tentar novamente" variant="secondary" loading={retrying} onPress={onRetry} style={styles.button} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    gap: spacing.md,
    paddingTop: scale(48),
    paddingHorizontal: spacing.lg,
  },
  compact: {
    paddingTop: spacing.lg,
  },
  texts: {
    gap: spacing.xxs,
  },
  center: {
    textAlign: 'center',
  },
  button: {
    alignSelf: 'center',
    minWidth: scale(180),
  },
});

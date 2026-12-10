import * as WebBrowser from 'expo-web-browser';
import { StyleSheet, View } from 'react-native';

import { scale, spacing, Text } from '@/design-system';

import type { CoinMarket } from '../../api/market';
import { formatCompactNumber, formatCompactUsd, formatPrice } from '../../format';
import { SkeletonBlock } from '../Skeleton';
import { DetailCard, InfoRow, MutedPill } from './parts';

type Props = {
  market: CoinMarket | null | undefined;
  pageUrl: string;
};

const ROWS = 4;

/**
 * Figma "Mercado" tab: one gray card with the four key stats (ranking, market
 * cap, all-time high, circulating supply) and a short centered disclaimer.
 */
export function MarketTab({ market, pageUrl }: Props) {
  return (
    <View style={styles.container}>
      <DetailCard style={styles.stats}>
        {market === undefined ? (
          <View style={styles.statsSkeleton}>
            {Array.from({ length: ROWS }, (_, i) => (
              <SkeletonBlock key={i} width="100%" height={scale(16)} />
            ))}
          </View>
        ) : (
          <Stats market={market} />
        )}
      </DetailCard>

      <Text variant="micro" color="textLegal" style={styles.disclaimer}>
        Dados fornecidos pela CoinGecko e atualizados a cada minuto. Não constituem recomendação de
        investimento.{' '}
        <Text
          variant="micro"
          color="textRowSecondary"
          style={styles.link}
          onPress={() => void WebBrowser.openBrowserAsync(pageUrl)}
          accessibilityRole="link"
        >
          Saiba mais
        </Text>
      </Text>
    </View>
  );
}

function Stats({ market }: { market: CoinMarket | null }) {
  if (!market) {
    return (
      <Text variant="body" color="textTertiary" style={styles.center}>
        Sem dados de mercado para este ativo.
      </Text>
    );
  }
  const noData = <MutedPill label="Sem dados" />;

  return (
    <>
      <InfoRow
        icon={require('@/assets/icons/market/ranking.svg')}
        label="Ranking"
        value={market.rank !== null ? `#${market.rank}` : noData}
      />
      <InfoRow
        icon={require('@/assets/icons/market/trend-up.svg')}
        label="Valor de mercado"
        value={market.marketCap !== null ? formatCompactUsd(market.marketCap) : noData}
      />
      <InfoRow
        icon={require('@/assets/icons/market/trophy.svg')}
        label="Recorde histórico"
        value={market.ath !== null ? formatPrice(market.ath, true) : noData}
      />
      <InfoRow
        icon={require('@/assets/icons/market/globe.svg')}
        label="Em circulação"
        value={market.circulatingSupply !== null ? formatCompactNumber(market.circulatingSupply) : noData}
      />
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.md,
  },
  stats: {
    paddingVertical: 0,
    paddingHorizontal: spacing.sm,
  },
  statsSkeleton: {
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  disclaimer: {
    textAlign: 'center',
    paddingHorizontal: spacing.xs,
  },
  link: {
    textDecorationLine: 'underline',
  },
  center: {
    textAlign: 'center',
    paddingVertical: spacing.md,
  },
});

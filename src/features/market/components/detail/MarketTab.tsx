import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { scale, spacing, Text } from '@/design-system';

import type { CoinMarket } from '../../api/market';
import { formatCompactNumber, formatCompactUsd, formatDate, formatPercent, formatPrice } from '../../format';
import { SkeletonBlock } from '../Skeleton';
import { DetailCard, ICON, InfoRow, MutedPill } from './parts';
import { SENTIMENT_COLOR, SentimentGauge, sentimentOf } from './SentimentGauge';

type Props = {
  symbol: string;
  market: CoinMarket | null | undefined;
  /** Share of bullish CoinGecko votes; undefined while the profile loads. */
  sentimentUp: number | null | undefined;
  pageUrl: string;
};

const MOOD_TEXT = { bullish: 'está otimista', bearish: 'está pessimista', neutral: 'está neutro' } as const;
const MOOD_ICON = {
  bullish: require('@/assets/icons/market/arrow-up.svg'),
  bearish: require('@/assets/icons/market/arrow-down.svg'),
  neutral: require('@/assets/icons/market/minus.svg'),
} as const;

/** Reference "Market" tab: sentiment + 24h volume cards, key stats, disclaimer. */
export function MarketTab({ symbol, market, sentimentUp, pageUrl }: Props) {
  return (
    <View style={styles.container}>
      <View style={styles.cards}>
        <SentimentCard symbol={symbol} upShare={sentimentUp} />
        <VolumeCard volume={market === undefined ? undefined : (market?.volume24h ?? null)} />
      </View>

      <DetailCard style={styles.stats}>
        {market === undefined ? (
          <View style={styles.statsSkeleton}>
            {Array.from({ length: 6 }, (_, i) => (
              <SkeletonBlock key={i} width="100%" height={scale(16)} />
            ))}
          </View>
        ) : (
          <Stats market={market} symbol={symbol} />
        )}
      </DetailCard>

      <Text variant="micro" color="textFaint" style={styles.disclaimer}>
        Dados de mercado fornecidos pela CoinGecko e atualizados a cada minuto. As informações têm
        caráter apenas informativo e não constituem recomendação de investimento. Criptoativos são
        voláteis e podem perder valor.{' '}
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

function SentimentCard({ symbol, upShare }: { symbol: string; upShare: number | null | undefined }) {
  const [gaugeWidth, setGaugeWidth] = useState(0);
  const mood = upShare != null ? sentimentOf(upShare) : null;

  return (
    <DetailCard style={styles.halfCard}>
      <View
        accessible
        accessibilityLabel={
          mood && upShare != null
            ? `Sentimento da comunidade: ${symbol} ${MOOD_TEXT[mood]}, ${formatPercent(upShare, 0)} de votos otimistas`
            : 'Sentimento da comunidade indisponível'
        }
      >
        <View style={styles.titleLine}>
          <Text variant="label" color="textStrong" numberOfLines={1} style={styles.shrink}>
            {symbol}
          </Text>
          {mood && <Image source={MOOD_ICON[mood]} tintColor={SENTIMENT_COLOR[mood]} style={styles.moodIcon} />}
        </View>
        <Text variant="label" color="textStrong">
          {mood ? MOOD_TEXT[mood] : 'Sentimento'}
        </Text>
      </View>

      <View style={styles.gaugeSlot} onLayout={(e) => setGaugeWidth(Math.min(e.nativeEvent.layout.width, scale(120)))}>
        {upShare === undefined ? (
          <SkeletonBlock width={scale(96)} height={scale(48)} />
        ) : upShare === null ? (
          <Text variant="caption" color="textRowSecondary">
            Sem votos suficientes
          </Text>
        ) : (
          gaugeWidth > 0 && <SentimentGauge upShare={upShare} width={gaugeWidth} />
        )}
      </View>
    </DetailCard>
  );
}

function VolumeCard({ volume }: { volume: number | null | undefined }) {
  return (
    <DetailCard style={[styles.halfCard, styles.volumeCard]}>
      <View style={styles.volumeTop}>
        <Text variant="label" color="textStrong" style={styles.shrink}>
          Volume de{'\n'}negociação
        </Text>
        <MutedPill label="24h" />
      </View>
      {volume === undefined ? (
        <SkeletonBlock width={scale(96)} height={scale(24)} />
      ) : (
        <Text variant="title2" color="textBalance" numberOfLines={1} adjustsFontSizeToFit>
          {formatCompactUsd(volume)}
        </Text>
      )}
    </DetailCard>
  );
}

function Stats({ market, symbol }: { market: CoinMarket | null; symbol: string }) {
  if (!market) {
    return (
      <Text variant="body" color="textTertiary" style={styles.center}>
        Sem dados de mercado para este token.
      </Text>
    );
  }
  const noData = <MutedPill label="Sem dados" />;
  const supply = (v: number | null) => (v === null ? noData : formatCompactNumber(v, symbol));

  return (
    <>
      <InfoRow
        icon={require('@/assets/icons/market/ranking.svg')}
        label="Ranking"
        value={market.rank !== null ? `#${market.rank}` : noData}
      />
      <InfoRow
        icon={require('@/assets/icons/market/chart-line-up.svg')}
        label="Capitalização de mercado"
        value={market.marketCap !== null ? formatCompactUsd(market.marketCap) : noData}
      />
      <InfoRow
        icon={require('@/assets/icons/market/chart-pie-slice.svg')}
        label="Valor totalmente diluído"
        value={market.fullyDilutedValuation !== null ? formatCompactUsd(market.fullyDilutedValuation) : noData}
      />
      <InfoRow
        icon={require('@/assets/icons/market/coins.svg')}
        label="Oferta circulante"
        value={supply(market.circulatingSupply)}
      />
      <InfoRow
        icon={require('@/assets/icons/market/stack.svg')}
        label="Oferta máxima"
        value={supply(market.maxSupply)}
      />
      <InfoRow
        icon={require('@/assets/icons/market/trophy.svg')}
        label="Máxima histórica"
        value={
          market.ath !== null ? (
            <View style={styles.athValue}>
              <Text variant="label" color="textStrong">
                {formatPrice(market.ath, true)}
              </Text>
              <Text variant="micro" color="textRowSecondary">
                {formatDate(market.athDate)}
              </Text>
            </View>
          ) : (
            noData
          )
        }
      />
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
  },
  cards: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  halfCard: {
    flex: 1,
    minHeight: scale(148),
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  shrink: {
    flexShrink: 1,
  },
  moodIcon: {
    width: ICON - scale(2),
    height: ICON - scale(2),
  },
  gaugeSlot: {
    alignItems: 'center',
    justifyContent: 'flex-end',
    minHeight: scale(60),
  },
  volumeCard: {
    justifyContent: 'space-between',
  },
  volumeTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.xs,
  },
  stats: {
    paddingVertical: spacing.xs,
  },
  statsSkeleton: {
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  athValue: {
    alignItems: 'flex-end',
  },
  disclaimer: {
    lineHeight: scale(15),
    marginTop: spacing.xs,
  },
  link: {
    textDecorationLine: 'underline',
  },
  center: {
    textAlign: 'center',
    paddingVertical: spacing.md,
  },
});

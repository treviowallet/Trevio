import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Platform, RefreshControl, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  BackButton,
  colors,
  FilterChips,
  radius,
  RollingText,
  scale,
  screenGutter,
  spacing,
  Text,
  type FilterChipOption,
} from '@/design-system';
import { SummaryRow } from '@/features/deposit/components/SummaryRow';
import { RefreshOrb } from '@/features/home/components/RefreshOrb';
import { usePullToRefresh } from '@/features/home/hooks/usePullToRefresh';

import type { ChartPeriod, CoinDetail, PricePoint } from '../api/market';
import {
  formatChartDate,
  formatCompactNumber,
  formatCompactUsd,
  formatDate,
  formatPrice,
  NO_VALUE,
  trendOf,
} from '../format';
import { marketKeys, useCoinDetail, usePriceChart } from '../queries';
import { ChangeIndicator } from './ChangeIndicator';
import { CoinAvatar } from './CoinAvatar';
import { MarketErrorState } from './MarketErrorState';
import { PriceChart } from './PriceChart';
import { SkeletonBlock } from './Skeleton';

const PERIODS: readonly FilterChipOption<ChartPeriod>[] = [
  { value: '1', label: '24h' },
  { value: '7', label: '7D' },
  { value: '30', label: '30D' },
  { value: '90', label: '90D' },
  { value: '365', label: '1Y' },
];

const PERIOD_SUFFIX: Record<ChartPeriod, string> = {
  '1': 'em 24h',
  '7': 'em 7 dias',
  '30': 'em 30 dias',
  '90': 'em 90 dias',
  '365': 'em 1 ano',
};

const CHART_HEIGHT = scale(200);
const AVATAR = scale(40);

type Props = {
  id: string;
  /** From the row that opened the screen, so the header shows instantly. */
  initial: { name?: string; symbol?: string; image?: string };
};

/**
 * One coin in depth: live price, chart by period (press and drag to read any
 * moment), performance across ranges and the main market statistics.
 */
export function CoinDetailView({ id, initial }: Props) {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [period, setPeriod] = useState<ChartPeriod>('1');
  const [scrub, setScrub] = useState<PricePoint | null>(null);

  const detail = useCoinDetail(id);
  const chart = usePriceChart(id, period);
  const coin = detail.data;

  const { scrollHandler, pull, refreshing, spacerStyle, start } = usePullToRefresh(() =>
    Promise.all([
      queryClient.refetchQueries({ queryKey: marketKeys.coin(id) }),
      queryClient.refetchQueries({ queryKey: marketKeys.chart(id, period) }),
    ]),
  );

  const name = coin?.name ?? initial.name ?? '';
  const symbol = coin?.symbol ?? initial.symbol ?? '';
  const image = coin?.image ?? (initial.image || null);

  const points = chart.data ?? [];
  const first = points[0]?.[1];
  const last = points.at(-1)?.[1];
  // 24h uses CoinGecko's own figure (matches the list); longer ranges come
  // from the chart's first and last points.
  const periodChange =
    period === '1' && coin?.change24h != null
      ? coin.change24h
      : first && last
        ? (last / first - 1) * 100
        : null;
  const scrubChange = scrub && first ? (scrub[1] / first - 1) * 100 : null;

  const livePrice = coin?.price ?? last ?? null;
  const trend = trendOf(scrub ? scrubChange : periodChange);
  const lineColor =
    trend === 'up' ? colors.positive : trend === 'down' ? colors.outgoing : colors.primary;

  const topPadding = insets.top + spacing.md;

  return (
    <View style={styles.container}>
      <View style={[styles.orbSlot, { top: topPadding + scale(36) }]} pointerEvents="none">
        <RefreshOrb pull={pull} refreshing={refreshing} />
      </View>

      <Animated.ScrollView
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingTop: topPadding, paddingBottom: insets.bottom + spacing.xl },
        ]}
        refreshControl={
          Platform.OS === 'android' ? (
            <RefreshControl refreshing={refreshing} onRefresh={start} colors={[colors.primary]} />
          ) : undefined
        }
      >
        <BackButton />
        <Animated.View style={spacerStyle} />

        {/* Identity */}
        <View style={styles.identity}>
          <CoinAvatar uri={image} symbol={symbol || '?'} size={AVATAR} />
          <View style={styles.identityTexts}>
            <Text variant="headline" color="textTitle" numberOfLines={1} accessibilityRole="header">
              {name}
            </Text>
            <Text variant="caption" color="textRowSecondary">
              {symbol}
            </Text>
          </View>
          {coin?.rank != null && (
            <View style={styles.rankPill}>
              <Text variant="caption" color="textAction">
                #{coin.rank}
              </Text>
            </View>
          )}
        </View>

        {/* Price + change for the period (or the moment under the finger) */}
        <View style={styles.priceBlock}>
          {scrub ? (
            <Text variant="balance" color="textBalance">
              {formatPrice(scrub[1], true)}
            </Text>
          ) : livePrice !== null ? (
            <RollingText
              value={formatPrice(livePrice, true)}
              variant="balance"
              color="textBalance"
              accessibilityLabel={`Preço atual: ${formatPrice(livePrice, true)}`}
            />
          ) : detail.isError ? (
            <Text variant="balance" color="textDisabled">
              {NO_VALUE}
            </Text>
          ) : (
            <SkeletonBlock width={scale(200)} height={scale(36)} />
          )}
          <View style={styles.changeLine}>
            {scrub ? (
              <ChangeIndicator value={scrubChange} variant="label" suffix={formatChartDate(scrub[0], period)} />
            ) : periodChange !== null ? (
              <ChangeIndicator value={periodChange} variant="label" suffix={PERIOD_SUFFIX[period]} />
            ) : (
              <SkeletonBlock width={scale(110)} height={scale(14)} />
            )}
          </View>
        </View>

        {/* Chart */}
        <View style={[styles.chart, chart.isPlaceholderData && styles.chartStale]}>
          {chart.isError && points.length === 0 ? (
            <View style={styles.chartFallback}>
              <MarketErrorState
                compact
                error={chart.error}
                retrying={chart.isFetching}
                onRetry={() => void chart.refetch()}
              />
            </View>
          ) : points.length > 1 ? (
            <PriceChart points={points} color={lineColor} height={CHART_HEIGHT} onScrub={setScrub} />
          ) : chart.isPending ? (
            <SkeletonBlock width="100%" height={CHART_HEIGHT} />
          ) : (
            <View style={styles.chartFallback}>
              <Text variant="body" color="textTertiary">
                Sem histórico para este período.
              </Text>
            </View>
          )}
        </View>

        <FilterChips
          options={PERIODS}
          value={period}
          onChange={(p) => {
            setScrub(null);
            setPeriod(p);
          }}
          accessibilityLabel="Período do gráfico"
        />

        {coin ? (
          <>
            <Performance coin={coin} />
            <Statistics coin={coin} />
          </>
        ) : detail.isError ? (
          <MarketErrorState
            compact
            error={detail.error}
            retrying={detail.isFetching}
            onRetry={() => void detail.refetch()}
          />
        ) : (
          <View style={styles.statsSkeleton}>
            <SkeletonBlock width="100%" height={scale(76)} />
            <SkeletonBlock width="100%" height={scale(280)} />
          </View>
        )}

        <Text variant="micro" color="textLegal" style={styles.attribution}>
          Dados de mercado fornecidos pela CoinGecko
        </Text>
      </Animated.ScrollView>
    </View>
  );
}

function Performance({ coin }: { coin: CoinDetail }) {
  const cells: [string, number | null][] = [
    ['1h', coin.change1h],
    ['24h', coin.change24h],
    ['7D', coin.change7d],
    ['30D', coin.change30d],
    ['1Y', coin.change1y],
  ];

  return (
    <View style={styles.section}>
      <Text variant="sectionTitle" accessibilityRole="header">
        Desempenho
      </Text>
      <View style={[styles.card, styles.performance]}>
        {cells.map(([label, value]) => (
          <View key={label} style={styles.performanceCell}>
            <Text variant="caption" color="textRowSecondary">
              {label}
            </Text>
            <ChangeIndicator value={value} />
          </View>
        ))}
      </View>
    </View>
  );
}

function Statistics({ coin }: { coin: CoinDetail }) {
  const supply = (value: number | null) => formatCompactNumber(value, coin.symbol);
  const ath =
    coin.ath !== null
      ? `${formatPrice(coin.ath, true)} · ${formatDate(coin.athDate)}`
      : NO_VALUE;
  const rows: [string, string][] = [
    ['Capitalização de mercado', formatCompactUsd(coin.marketCap)],
    ['Volume em 24h', formatCompactUsd(coin.volume24h)],
    ['Máxima em 24h', formatPrice(coin.high24h, true)],
    ['Mínima em 24h', formatPrice(coin.low24h, true)],
    ['Valor totalmente diluído', formatCompactUsd(coin.fullyDilutedValuation)],
    ['Oferta circulante', supply(coin.circulatingSupply)],
    ['Oferta máxima', coin.maxSupply !== null ? supply(coin.maxSupply) : 'Ilimitada'],
    ['Máxima histórica', ath],
  ];

  return (
    <View style={styles.section}>
      <Text variant="sectionTitle" accessibilityRole="header">
        Estatísticas
      </Text>
      <View style={styles.card}>
        {rows.map(([label, value], i) => (
          <SummaryRow key={label} label={label} value={value} last={i === rows.length - 1} />
        ))}
      </View>
      {coin.athChange !== null && (
        <View style={styles.athNote}>
          <Text variant="caption" color="textRowSecondary">
            Distância da máxima histórica
          </Text>
          <ChangeIndicator value={coin.athChange} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  orbSlot: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  content: {
    paddingHorizontal: screenGutter,
    gap: spacing.md,
  },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  identityTexts: {
    flex: 1,
    gap: spacing.xxs,
  },
  rankPill: {
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xxs,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.full,
  },
  priceBlock: {
    gap: spacing.xs,
  },
  changeLine: {
    minHeight: scale(17),
    justifyContent: 'center',
  },
  chart: {
    height: CHART_HEIGHT,
    justifyContent: 'center',
  },
  chartStale: {
    opacity: 0.5,
  },
  chartFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
  },
  performance: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  performanceCell: {
    alignItems: 'center',
    gap: spacing.xxs,
  },
  statsSkeleton: {
    gap: spacing.md,
    marginTop: spacing.xs,
  },
  athNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
  },
  attribution: {
    textAlign: 'center',
    marginTop: spacing.xs,
  },
});

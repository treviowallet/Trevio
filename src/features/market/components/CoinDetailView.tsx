import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Platform, RefreshControl, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  BackButton,
  colors,
  duration,
  easing,
  PressableScale,
  radius,
  RollingText,
  scale,
  screenGutter,
  sizes,
  spacing,
  Text,
} from '@/design-system';
import { RefreshOrb } from '@/features/home/components/RefreshOrb';
import { usePullToRefresh } from '@/features/home/hooks/usePullToRefresh';

import type { ChartPeriod, PricePoint } from '../api/market';
import { formatChartDate, formatPrice, NO_VALUE, trendOf } from '../format';
import {
  marketKeys,
  useAssetPlatforms,
  useCoinMarket,
  useCoinProfile,
  usePriceChart,
  useTokenSafety,
} from '../queries';
import { ChangeIndicator } from './ChangeIndicator';
import { CoinAvatar } from './CoinAvatar';
import { DetailTabs, type DetailTab } from './DetailTabs';
import { AboutTab } from './detail/AboutTab';
import { MarketTab } from './detail/MarketTab';
import { SafetyTab, scoreTone } from './detail/SafetyTab';
import { MarketErrorState } from './MarketErrorState';
import { PeriodSelector } from './PeriodSelector';
import { PriceChart } from './PriceChart';
import { SkeletonBlock } from './Skeleton';

const PERIOD_LABEL: Record<ChartPeriod, string> = {
  '1': 'Últimas 24 horas',
  '7': 'Últimos 7 dias',
  '30': 'Últimos 30 dias',
  '90': 'Últimos 3 meses',
  '365': 'Último ano',
  max: 'Desde o início',
};

const CHART_HEIGHT = scale(220);
const HEADER_AVATAR = scale(24);

type Props = {
  id: string;
  /** From the row that opened the screen, so the header shows instantly. */
  initial: { name?: string; symbol?: string; image?: string };
};

/**
 * Token detail (reference "PreStocks" layout in Trevio's design system):
 * identity bar, live price with the change for the chosen period, a clean
 * chart with high/low pills (press and drag to read any moment), period pills,
 * and Mercado / Sobre / Segurança tabs — all fed by CoinGecko.
 */
export function CoinDetailView({ id, initial }: Props) {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [period, setPeriod] = useState<ChartPeriod>('1');
  const [tab, setTab] = useState<DetailTab>('market');
  const [scrub, setScrub] = useState<PricePoint | null>(null);

  const market = useCoinMarket(id);
  const profile = useCoinProfile(id);
  const chart = usePriceChart(id, period);
  const platforms = useAssetPlatforms();
  const primaryContract = profile.data?.contracts[0];
  const safety = useTokenSafety(primaryContract);

  const coin = market.data;
  const name = coin?.name ?? profile.data?.name ?? initial.name ?? '';
  const symbol = coin?.symbol ?? profile.data?.symbol ?? initial.symbol ?? '';
  const image = coin?.image ?? profile.data?.image ?? (initial.image || null);
  const pageUrl = profile.data?.pageUrl ?? `https://www.coingecko.com/pt/moedas/${id}`;

  const { scrollHandler, pull, refreshing, spacerStyle, start } = usePullToRefresh(() =>
    Promise.all([
      queryClient.refetchQueries({ queryKey: marketKeys.coinMarket(id) }),
      queryClient.refetchQueries({ queryKey: marketKeys.chart(id, period) }),
      safety.isSuccess || safety.isError ? safety.refetch() : Promise.resolve(),
    ]),
  );

  // ---- Price and change for the period (or the moment under the finger) ----
  const points = chart.data ?? [];
  const first = points[0]?.[1];
  const last = points.at(-1)?.[1];
  const livePrice = coin?.price ?? last ?? null;

  let changePct: number | null = null;
  let changeAbs: number | null = null;
  if (scrub && first) {
    changePct = (scrub[1] / first - 1) * 100;
    changeAbs = scrub[1] - first;
  } else if (period === '1' && coin?.change24h != null) {
    // 24h matches the list: CoinGecko's own figures.
    changePct = coin.change24h;
    changeAbs = coin.priceChange24h;
  } else if (first && last) {
    changePct = (last / first - 1) * 100;
    changeAbs = (livePrice ?? last) - first;
  }
  const trend = trendOf(changePct);
  const lineColor =
    trend === 'up' ? colors.positive : trend === 'down' ? colors.outgoing : colors.primary;

  const safetyKind = !profile.data
    ? 'contract'
    : !primaryContract
      ? 'native'
      : primaryContract.onchainNetwork
        ? 'contract'
        : 'unsupported';
  const safetyTone = scoreTone(safety.data?.score ?? null);

  const topPadding = insets.top + spacing.md;

  return (
    <View style={styles.container}>
      <View style={[styles.orbSlot, { top: topPadding + sizes.minHitTarget }]} pointerEvents="none">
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
        {/* Identity bar */}
        <View style={styles.topBar}>
          <BackButton />
          <View style={styles.identity}>
            <CoinAvatar uri={image} symbol={symbol || '?'} size={HEADER_AVATAR} />
            <Text variant="label" color="textStrong" accessibilityRole="header">
              {symbol}
            </Text>
            <Text variant="caption" color="textRowSecondary" numberOfLines={1} style={styles.shrink}>
              {name}
            </Text>
            <PressableScale
              haptic={false}
              pressedScale={0.9}
              hitSlop={spacing.xs}
              onPress={() => void WebBrowser.openBrowserAsync(pageUrl)}
              accessibilityRole="link"
              accessibilityLabel={`Ver ${name} na CoinGecko`}
              style={styles.identityAction}
            >
              <Image
                source={require('@/assets/icons/transactions/arrow-up-right.svg')}
                tintColor={colors.textAction}
                style={styles.identityIcon}
              />
            </PressableScale>
          </View>
        </View>

        <Animated.View style={spacerStyle} />

        {/* Price + change */}
        <View style={styles.priceRow}>
          <View style={styles.price}>
            {scrub ? (
              <Text variant="balance" color="textBalance" numberOfLines={1} adjustsFontSizeToFit>
                {formatPrice(scrub[1], true)}
              </Text>
            ) : livePrice !== null ? (
              <RollingText
                value={formatPrice(livePrice, true)}
                variant="balance"
                color="textBalance"
                accessibilityLabel={`Preço atual: ${formatPrice(livePrice, true)}`}
              />
            ) : market.isError ? (
              <Text variant="balance" color="textDisabled">
                {NO_VALUE}
              </Text>
            ) : (
              <SkeletonBlock width={scale(160)} height={scale(36)} />
            )}
          </View>
          <View style={styles.change}>
            <Text variant="caption" color="textRowSecondary" numberOfLines={1}>
              {scrub ? formatChartDate(scrub[0], period) : PERIOD_LABEL[period]}
            </Text>
            {changePct !== null ? (
              <View style={styles.changeValues}>
                {changeAbs !== null && (
                  <ChangeIndicator value={changePct} label={formatPrice(Math.abs(changeAbs), true)} />
                )}
                <ChangeIndicator value={changePct} unsigned />
              </View>
            ) : (
              <SkeletonBlock width={scale(96)} height={scale(12)} />
            )}
          </View>
        </View>

        {/* Chart */}
        <View style={[styles.chart, chart.isPlaceholderData && styles.chartStale]}>
          {chart.isError && points.length === 0 ? (
            <MarketErrorState
              compact
              error={chart.error}
              retrying={chart.isFetching}
              onRetry={() => void chart.refetch()}
            />
          ) : points.length > 1 ? (
            <PriceChart points={points} color={lineColor} height={CHART_HEIGHT} onScrub={setScrub} />
          ) : chart.isPending ? (
            <SkeletonBlock width="100%" height={CHART_HEIGHT} />
          ) : (
            <View style={styles.chartEmpty}>
              <Text variant="body" color="textTertiary">
                Sem histórico para este período.
              </Text>
            </View>
          )}
        </View>

        <PeriodSelector
          value={period}
          onChange={(p) => {
            setScrub(null);
            setPeriod(p);
          }}
        />

        <View style={styles.tabs}>
          <DetailTabs value={tab} onChange={setTab} safetyDot={safetyTone?.text ?? null} />
        </View>

        <Animated.View key={tab} entering={FadeIn.duration(duration.base).easing(easing.out)}>
          {tab === 'market' &&
            (market.isError && !coin ? (
              <MarketErrorState
                compact
                error={market.error}
                retrying={market.isFetching}
                onRetry={() => void market.refetch()}
              />
            ) : (
              <MarketTab
                symbol={symbol}
                market={market.isPending ? undefined : (coin ?? null)}
                sentimentUp={profile.isPending ? undefined : (profile.data?.sentimentUp ?? null)}
                pageUrl={pageUrl}
              />
            ))}

          {tab === 'about' &&
            (profile.isError && !profile.data ? (
              <MarketErrorState
                compact
                error={profile.error}
                retrying={profile.isFetching}
                onRetry={() => void profile.refetch()}
              />
            ) : (
              <AboutTab profile={profile.data} platforms={platforms.data} />
            ))}

          {tab === 'safety' &&
            (profile.isError && !profile.data ? (
              <MarketErrorState
                compact
                error={profile.error}
                retrying={profile.isFetching}
                onRetry={() => void profile.refetch()}
              />
            ) : (
              <SafetyTab
                kind={safetyKind}
                networkName={
                  primaryContract
                    ? (platforms.data?.get(primaryContract.platformId)?.name ?? primaryContract.platformId)
                    : null
                }
                safety={safety.data}
                loading={profile.isPending || safety.isPending}
                error={safety.error}
                onRetry={() => void safety.refetch()}
                retrying={safety.isFetching}
                genesisDate={profile.data?.genesisDate ?? null}
              />
            ))}
        </Animated.View>
      </Animated.ScrollView>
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
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  identity: {
    flex: 1,
    height: sizes.minHitTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingLeft: spacing.sm,
    paddingRight: spacing.xs,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: radius.md,
    borderCurve: 'continuous',
  },
  shrink: {
    flex: 1,
  },
  identityAction: {
    width: scale(28),
    height: scale(28),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.full,
  },
  identityIcon: {
    width: scale(16),
    height: scale(16),
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  price: {
    flexShrink: 1,
  },
  change: {
    alignItems: 'flex-end',
    gap: spacing.xxs,
  },
  changeValues: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  chart: {
    height: CHART_HEIGHT,
    justifyContent: 'center',
  },
  chartStale: {
    opacity: 0.5,
  },
  chartEmpty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabs: {
    marginTop: spacing.xs,
  },
});

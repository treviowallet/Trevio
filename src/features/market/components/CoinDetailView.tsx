import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Platform, RefreshControl, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  BackButton,
  Button,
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
  toast,
} from '@/design-system';
import { RefreshOrb } from '@/features/home/components/RefreshOrb';
import { usePullToRefresh } from '@/features/home/hooks/usePullToRefresh';

import type { ChartPeriod, PricePoint } from '../api/market';
import { pixAssetFor, startPixPurchase } from '../buy';
import { formatChartDate, formatPrice, NO_VALUE, trendOf } from '../format';
import {
  marketKeys,
  useAssetPlatforms,
  useCoinMarket,
  useCoinProfile,
  usePriceChart,
  useTokenSafety,
} from '../queries';
import { useIsFavorite, useWatchlist } from '../watchlist';
import { ChangeIndicator } from './ChangeIndicator';
import { CoinAvatar } from './CoinAvatar';
import { DetailTabs, type DetailTab } from './DetailTabs';
import { AboutTab } from './detail/AboutTab';
import { BuySheet } from './detail/BuySheet';
import { MarketTab } from './detail/MarketTab';
import { PriceAlertSheet } from './detail/PriceAlertSheet';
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

/** Figma chart card: ~146pt line area between the price row and the periods. */
const CHART_HEIGHT = scale(146);
const ATTRIBUTION_LOGO_H = scale(14);
const HEADER_AVATAR = scale(24);
/** Figma header: 40pt identity pill and square actions. */
const HEADER_HEIGHT = scale(40);
const HEADER_ICON = scale(20);
/** Fixed Comprar bar: button + its vertical padding. */
const FOOTER_HEIGHT = sizes.control + spacing.sm * 2;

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
  const [alertOpen, setAlertOpen] = useState(false);
  const [buyOpen, setBuyOpen] = useState(false);
  const favorite = useIsFavorite(id);
  const toggleFavorite = useWatchlist((s) => s.toggleFavorite);
  const hasAlerts = useWatchlist((s) => s.alerts.some((a) => a.coin.id === id));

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
  const coinRef = { id, name, symbol, image };

  const onToggleFavorite = () => {
    const added = toggleFavorite(coinRef);
    toast.success(added ? ` salva nos favoritos` : ` removida dos favoritos`);
  };

  const onBuy = () => {
    const asset = pixAssetFor(id);
    if (asset) startPixPurchase(asset);
    else setBuyOpen(true);
  };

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
  if (scrub && first) {
    changePct = (scrub[1] / first - 1) * 100;
  } else if (period === '1' && coin?.change24h != null) {
    // 24h matches the list: CoinGecko's own figure.
    changePct = coin.change24h;
  } else if (first && last) {
    changePct = (last / first - 1) * 100;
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
          { paddingTop: topPadding, paddingBottom: insets.bottom + FOOTER_HEIGHT + spacing.lg },
        ]}
        refreshControl={
          Platform.OS === 'android' ? (
            <RefreshControl refreshing={refreshing} onRefresh={start} colors={[colors.primary]} />
          ) : undefined
        }
      >
        {/* Header + chart card sit 8pt apart (Figma); the pull spacer opens between them. */}
        <View>
          {/* Identity bar */}
          <View style={styles.topBar}>
            <BackButton />
            <View style={styles.identity}>
              <CoinAvatar id={id} uri={image} symbol={symbol || '?'} size={HEADER_AVATAR} />
              <Text
                variant="label"
                color="textStrong"
                numberOfLines={1}
                accessibilityRole="header"
                style={styles.shrink}
              >
                {name || symbol}
              </Text>
            </View>
            <PressableScale
              pressedScale={0.92}
              onPress={onToggleFavorite}
              accessibilityRole="button"
              accessibilityState={{ selected: favorite }}
              accessibilityLabel={favorite ? 'Remover dos favoritos' : 'Salvar nos favoritos'}
              style={styles.headerButton}
            >
              <Image
                source={
                  favorite
                    ? require('@/assets/icons/market/bookmark-simple-fill.svg')
                    : require('@/assets/icons/market/bookmark-simple.svg')
                }
                tintColor={favorite ? colors.primary : colors.textAction}
                style={styles.headerIcon}
              />
            </PressableScale>
            <PressableScale
              pressedScale={0.92}
              onPress={() => setAlertOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={hasAlerts ? 'Alertas de preço ativos' : 'Criar alerta de preço'}
              style={styles.headerButton}
            >
              <Image
                source={
                  hasAlerts
                    ? require('@/assets/icons/market/bell-fill.svg')
                    : require('@/assets/icons/market/bell.svg')
                }
                tintColor={hasAlerts ? colors.primary : colors.textAction}
                style={styles.headerIcon}
              />
            </PressableScale>
          </View>

          <Animated.View style={spacerStyle} />

          {/* Chart card (Figma): price + change, chart, period pills */}
          <View style={styles.chartCard}>
            <View style={styles.priceRow}>
              <View style={styles.price}>
                {scrub ? (
                  <Text variant="price" color="textStrong" numberOfLines={1} adjustsFontSizeToFit>
                    {formatPrice(scrub[1], true)}
                  </Text>
                ) : livePrice !== null ? (
                  <RollingText
                    value={formatPrice(livePrice, true)}
                    variant="price"
                    color="textStrong"
                    accessibilityLabel={`Preço atual: ${formatPrice(livePrice, true)}`}
                  />
                ) : market.isError ? (
                  <Text variant="price" color="textDisabled">
                    {NO_VALUE}
                  </Text>
                ) : (
                  <SkeletonBlock width={scale(140)} height={scale(26)} />
                )}
              </View>
              <View style={styles.change}>
                <Text variant="caption" color="textStrong" numberOfLines={1}>
                  {scrub ? formatChartDate(scrub[0], period) : PERIOD_LABEL[period]}
                </Text>
                {changePct !== null ? (
                  <ChangeIndicator value={changePct} unsigned />
                ) : (
                  <SkeletonBlock width={scale(48)} height={scale(12)} />
                )}
              </View>
            </View>

            {/* Chart */}
            <View>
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

              {/* CoinGecko attribution (brand guide: official lockup, linked to coingecko.com) */}
              <PressableScale
                haptic={false}
                pressedScale={0.96}
                hitSlop={spacing.xs}
                onPress={() => void WebBrowser.openBrowserAsync(pageUrl)}
                accessibilityRole="link"
                accessibilityLabel={`Dados fornecidos pela CoinGecko. Ver ${name} na CoinGecko`}
                style={styles.attribution}
              >
                <Text variant="micro" color="textRowSecondary">
                  Dados por
                </Text>
                <Image
                  source={require('@/assets/images/coingecko-lockup.svg')}
                  contentFit="contain"
                  style={styles.attributionLogo}
                />
              </PressableScale>
            </View>

            <PeriodSelector
              value={period}
              onChange={(p) => {
                setScrub(null);
                setPeriod(p);
              }}
            />
          </View>
        </View>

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
                market={market.isPending ? undefined : (coin ?? null)}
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

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]}>
        <Button title={symbol ? `Comprar ${symbol}` : 'Comprar'} onPress={onBuy} />
      </View>

      <PriceAlertSheet
        visible={alertOpen}
        onClose={() => setAlertOpen(false)}
        coin={coinRef}
        price={livePrice}
      />
      <BuySheet visible={buyOpen} onClose={() => setBuyOpen(false)} symbol={symbol} />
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
    marginBottom: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  identity: {
    flex: 1,
    height: HEADER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderCurve: 'continuous',
  },
  shrink: {
    flex: 1,
  },
  headerButton: {
    width: HEADER_HEIGHT,
    height: HEADER_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
  },
  headerIcon: {
    width: HEADER_ICON,
    height: HEADER_ICON,
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: spacing.sm,
    paddingHorizontal: screenGutter,
    backgroundColor: colors.canvas,
  },
  chartCard: {
    gap: spacing.md,
    paddingTop: scale(20),
    paddingBottom: spacing.md,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  price: {
    flexShrink: 1,
    minWidth: 0,
  },
  change: {
    flexShrink: 0,
    alignItems: 'flex-end',
    gap: spacing.xxs,
  },
  attribution: {
    position: 'absolute',
    top: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  // Official lockup is 1000×219; keep its proportions.
  attributionLogo: {
    width: ATTRIBUTION_LOGO_H * (1000 / 219),
    height: ATTRIBUTION_LOGO_H,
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
  // Figma: 32pt below the chart card, 24pt above the tab content.
  tabs: {
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
});

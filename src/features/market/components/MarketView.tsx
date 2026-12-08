import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useState, type ComponentType, type ReactElement } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  View,
  type FlatListProps,
} from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import {
  colors,
  duration,
  easing,
  FilterChips,
  scale,
  screenGutter,
  SearchField,
  spacing,
  Text,
} from '@/design-system';
import { RefreshOrb } from '@/features/home/components/RefreshOrb';
import { usePullToRefresh } from '@/features/home/hooks/usePullToRefresh';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';

import type { MarketCoin } from '../api/market';
import { formatTime } from '../format';
import {
  MARKET_SORTS,
  matchesCoin,
  mergeSearchResults,
  sortCoins,
  type MarketSort,
} from '../list';
import { openCoin } from '../navigation';
import {
  marketKeys,
  useCoinSearch,
  useGlobalMarket,
  useMarketList,
  useTrendingCoins,
} from '../queries';
import { CoinRow } from './CoinRow';
import { MarketErrorState } from './MarketErrorState';
import { MarketOverview } from './MarketOverview';
import { CoinRowSkeleton } from './Skeleton';
import { TrendingStrip } from './TrendingStrip';

const AnimatedFlatList = Animated.createAnimatedComponent(
  FlatList as ComponentType<FlatListProps<MarketCoin>>,
);

const SEARCH_DEBOUNCE_MS = 350;

type Props = {
  /** Space above the title (safe area + breathing room). */
  paddingTop: number;
  /** Space below the list (clears the floating tab bar). */
  paddingBottom: number;
};

/**
 * Figma "Mercado": search + coin rows, plus the whole-market overview, the
 * coins trending on CoinGecko and the top 100 by market cap, re-sortable.
 * Live CoinGecko data refreshes every minute while the tab is open; pull down
 * to refresh now (same orb, sound and haptics as the Home).
 */
export function MarketView({ paddingTop, paddingBottom }: Props) {
  const queryClient = useQueryClient();
  const list = useMarketList();
  const global = useGlobalMarket();
  const trending = useTrendingCoins();

  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<MarketSort>('rank');
  const searching = query.trim().length > 0;
  const debouncedQuery = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);
  const search = useCoinSearch(searching ? debouncedQuery : '');

  const { scrollHandler, pull, refreshing, spacerStyle, start } = usePullToRefresh(() =>
    Promise.all([
      queryClient.refetchQueries({ queryKey: marketKeys.list() }),
      queryClient.refetchQueries({ queryKey: marketKeys.global() }),
      queryClient.refetchQueries({ queryKey: marketKeys.trending() }),
    ]),
  );

  const coins = useMemo<MarketCoin[]>(() => {
    const all = list.data ?? [];
    if (!searching) return sortCoins(all, sort);
    const local = all.filter((c) => matchesCoin(c, query));
    // Remote results only belong to the query they were fetched for.
    const remote = debouncedQuery.trim() === query.trim() ? search.data : undefined;
    return mergeSearchResults(local, remote, query);
  }, [list.data, searching, sort, query, debouncedQuery, search.data]);

  const onPressCoin = useCallback((coin: MarketCoin) => openCoin(coin), []);

  const header = (
    <>
      <Animated.View style={spacerStyle} />
      <View style={styles.header}>
        <Text variant="title2Strong" accessibilityRole="header">
          Mercado
        </Text>
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Buscar criptomoedas..."
          accessibilityLabel="Buscar criptomoedas por nome ou ticker"
          autoCapitalize="none"
        />

        {!searching && (
          <>
            <MarketOverview data={global.data} failed={global.isError} />
            <TrendingStrip coins={trending.isError ? undefined : trending.data} onPress={openCoin} />
            <View style={styles.listHeader}>
              <View style={styles.listTitle}>
                <Text variant="sectionTitle" accessibilityRole="header">
                  Criptomoedas
                </Text>
                {list.data && (
                  <Text variant="caption" color="textRowSecondary">
                    {list.isError ? 'Sem atualização desde ' : 'Atualizado às '}
                    {formatTime(list.dataUpdatedAt)}
                  </Text>
                )}
              </View>
              <FilterChips
                options={MARKET_SORTS}
                value={sort}
                onChange={setSort}
                accessibilityLabel="Ordenar criptomoedas"
              />
            </View>
          </>
        )}
      </View>
    </>
  );

  const remoteSearching = searching && (search.isFetching || debouncedQuery !== query);

  let empty: ReactElement;
  if (list.isPending && !searching) {
    empty = (
      <View style={styles.skeletons}>
        {Array.from({ length: 8 }, (_, i) => (
          <CoinRowSkeleton key={i} />
        ))}
      </View>
    );
  } else if (list.isError && !list.data && !searching) {
    empty = (
      <MarketErrorState
        error={list.error}
        retrying={list.isFetching}
        onRetry={() => void list.refetch()}
      />
    );
  } else if (remoteSearching) {
    empty = (
      <View style={styles.empty}>
        <ActivityIndicator color={colors.textPlaceholder} />
      </View>
    );
  } else {
    const message = searching
      ? search.isError
        ? 'Não foi possível buscar agora. Tente novamente em instantes.'
        : `Nenhuma criptomoeda encontrada para “${query.trim()}”.`
      : 'Nenhuma criptomoeda disponível no momento.';
    empty = (
      <Animated.View
        key={message}
        entering={FadeIn.duration(duration.base).easing(easing.out)}
        style={styles.empty}
      >
        <Text variant="body" color="textTertiary" style={styles.center}>
          {message}
        </Text>
      </Animated.View>
    );
  }

  const footer =
    remoteSearching && coins.length > 0 ? (
      <View style={styles.footer}>
        <ActivityIndicator color={colors.textPlaceholder} />
      </View>
    ) : undefined;

  return (
    <View style={styles.container}>
      {/* Sits behind the list; revealed as the user pulls down. */}
      <View style={[styles.orbSlot, { top: paddingTop - spacing.xs }]} pointerEvents="none">
        <RefreshOrb pull={pull} refreshing={refreshing} />
      </View>

      <AnimatedFlatList
        data={coins}
        keyExtractor={(coin) => coin.id}
        renderItem={({ item }) => <CoinRow coin={item} onPress={onPressCoin} />}
        ItemSeparatorComponent={Separator}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={9}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingTop, paddingBottom }]}
        refreshControl={
          Platform.OS === 'android' ? (
            <RefreshControl refreshing={refreshing} onRefresh={start} colors={[colors.primary]} />
          ) : undefined
        }
      />
    </View>
  );
}

function Separator() {
  return <View style={styles.separator} />;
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
  },
  header: {
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  listHeader: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  listTitle: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  separator: {
    height: spacing.xs,
  },
  skeletons: {
    gap: spacing.xs,
  },
  empty: {
    paddingTop: scale(48),
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
  },
  footer: {
    paddingVertical: spacing.lg,
    alignItems: 'center',
  },
  center: {
    textAlign: 'center',
  },
});

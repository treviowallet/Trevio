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
  useCoinsByIds,
  useMarketList,
  useStockList,
  useTrendingCoins,
} from '../queries';
import { useWatchlist } from '../watchlist';
import { CoinRow } from './CoinRow';
import { MarketErrorState } from './MarketErrorState';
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
 * Stocks tab (Figma "Mercado"), titled "Explorar": search + rows, plus the coins trending on
 * CoinGecko, the crypto top 100 and the main world stocks (tokenized), re-sortable.
 * Live CoinGecko data refreshes every minute while the tab is open; pull down
 * to refresh now (same orb, sound and haptics as the Home).
 */
export function MarketView({ paddingTop, paddingBottom }: Props) {
  const queryClient = useQueryClient();
  const list = useMarketList();
  const stocks = useStockList();
  const trending = useTrendingCoins();

  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<MarketSort>('rank');
  const searching = query.trim().length > 0;
  const showStocks = sort === 'stocks' && !searching;
  const debouncedQuery = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);
  const search = useCoinSearch(searching ? debouncedQuery : '');

  // Crypto and stocks together: what search and the cross-asset sorts look at.
  const allAssets = useMemo(
    () => [...(list.data ?? []), ...(stocks.data ?? [])],
    [list.data, stocks.data],
  );

  // Favorites: rows come from the loaded lists when there, the rest by id.
  const favorites = useWatchlist((s) => s.favorites);
  const showFavorites = sort === 'favorites' && !searching;
  const missingFavoriteIds = useMemo(() => {
    const loaded = new Set(allAssets.map((c) => c.id));
    return favorites.map((f) => f.id).filter((id) => !loaded.has(id));
  }, [favorites, allAssets]);
  const favoriteCoins = useCoinsByIds(showFavorites && list.data ? missingFavoriteIds : []);

  const { scrollHandler, pull, refreshing, spacerStyle, start } = usePullToRefresh(() =>
    Promise.all([
      queryClient.refetchQueries({ queryKey: marketKeys.list() }),
      queryClient.refetchQueries({ queryKey: marketKeys.stocks() }),
      queryClient.refetchQueries({ queryKey: marketKeys.trending() }),
      queryClient.refetchQueries({ queryKey: [...marketKeys.all, 'coins'] }),
    ]),
  );

  const coins = useMemo<MarketCoin[]>(() => {
    if (showFavorites) {
      const byId = new Map([...allAssets, ...(favoriteCoins.data ?? [])].map((c) => [c.id, c]));
      return favorites.map((f) => byId.get(f.id)).filter((c): c is MarketCoin => !!c);
    }
    if (showStocks) return stocks.data ?? [];
    if (!searching) return sortCoins(sort === 'rank' ? (list.data ?? []) : allAssets, sort);
    const local = allAssets.filter((c) => matchesCoin(c, query));
    // Remote results only belong to the query they were fetched for.
    const remote = debouncedQuery.trim() === query.trim() ? search.data : undefined;
    return mergeSearchResults(local, remote, query);
  }, [list.data, stocks.data, allAssets, searching, sort, query, debouncedQuery, search.data, showFavorites, showStocks, favorites, favoriteCoins.data]);

  const onPressCoin = useCallback((coin: MarketCoin) => openCoin(coin), []);

  const header = (
    <>
      <Animated.View style={spacerStyle} />
      <View style={styles.header}>
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Buscar criptomoedas e ações..."
          accessibilityLabel="Buscar criptomoedas e ações por nome ou ticker"
          autoCapitalize="none"
        />

        {!searching && (
          <>
            <TrendingStrip coins={trending.isError ? undefined : trending.data} onPress={openCoin} />
            <View style={styles.listHeader}>
              <Text variant="sectionTitle" accessibilityRole="header">
                Explorar
              </Text>
              <FilterChips
                options={MARKET_SORTS}
                value={sort}
                onChange={setSort}
                accessibilityLabel="Filtrar e ordenar"
              />
            </View>
          </>
        )}
      </View>
    </>
  );

  const remoteSearching = searching && (search.isFetching || debouncedQuery !== query);

  const favoritesLoading =
    showFavorites && missingFavoriteIds.length > 0 && favoriteCoins.isPending && !favoriteCoins.isError;

  let empty: ReactElement;
  const stocksLoading = showStocks && stocks.isPending;

  if ((list.isPending && !searching && !showStocks) || favoritesLoading || stocksLoading) {
    empty = (
      <View style={styles.skeletons}>
        {Array.from({ length: 8 }, (_, i) => (
          <CoinRowSkeleton key={i} />
        ))}
      </View>
    );
  } else if (showStocks && stocks.isError && !stocks.data) {
    empty = (
      <MarketErrorState
        error={stocks.error}
        retrying={stocks.isFetching}
        onRetry={() => void stocks.refetch()}
      />
    );
  } else if (list.isError && !list.data && !searching && !showStocks) {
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
        : `Nada encontrado para “${query.trim()}”.`
      : showFavorites
        ? favorites.length === 0
          ? 'Você ainda não tem favoritos. Toque no marcador de uma criptomoeda ou ação para salvá-la aqui.'
          : 'Não foi possível carregar seus favoritos. Puxe para atualizar.'
        : showStocks
          ? 'Nenhuma ação disponível no momento.'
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

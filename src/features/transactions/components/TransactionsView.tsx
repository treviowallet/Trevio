import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type ComponentType } from 'react';
import {
  ActivityIndicator,
  Platform,
  RefreshControl,
  SectionList,
  StyleSheet,
  View,
  type SectionListProps,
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
import { chargeToTransaction, usePixCharges } from '@/features/deposit/charges';
import { RefreshOrb } from '@/features/home/components/RefreshOrb';
import { TransactionRow } from '@/features/home/components/TransactionRow';
import { usePullToRefresh } from '@/features/home/hooks/usePullToRefresh';
import type { Transaction } from '@/features/wallet/api';
import { usePreferences } from '@/stores/preferences';
import { useSession } from '@/stores/session';

import {
  groupByMonth,
  matchesFilter,
  matchesQuery,
  TRANSACTION_FILTERS,
  type TransactionFilter,
  type TransactionSection,
} from '../grouping';
import { useTransactionDetails } from '../details';
import { transactionKeys, useTransactions } from '../queries';

const AnimatedSectionList = Animated.createAnimatedComponent(
  SectionList as ComponentType<SectionListProps<Transaction, TransactionSection>>,
);

type Props = {
  /** Space above the title (safe area + breathing room). */
  paddingTop: number;
  /** Space below the list (clears the floating tab bar). */
  paddingBottom: number;
};

/**
 * Figma "Transações": title, search, type filters and the history grouped by
 * month (the current month without a header). Shown in the "Transações" tab
 * (the Home "Ver todas" jumps here). Pull down to refresh — same orb, sound
 * and haptics as the Home. Pending Pix purchases come first; tapping one
 * reopens its QR code.
 */
export function TransactionsView({ paddingTop, paddingBottom }: Props) {
  const queryClient = useQueryClient();
  const { data, isPending } = useTransactions();
  const pendingCharges = usePixCharges((s) => s.pending);
  const showCharge = usePixCharges((s) => s.show);
  const showDetails = useTransactionDetails((s) => s.show);
  const userName = useSession((s) => s.user?.name) || 'Você';
  const hideBalance = usePreferences((s) => s.hideBalance);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<TransactionFilter>('all');

  const { scrollHandler, pull, refreshing, spacerStyle, start } = usePullToRefresh(() =>
    queryClient.refetchQueries({ queryKey: transactionKeys.all }),
  );

  const chargesById = useMemo(
    () => new Map(pendingCharges.map((c) => [c.id, c])),
    [pendingCharges],
  );

  const sections = useMemo<TransactionSection[]>(() => {
    const pending = pendingCharges.map((c) => chargeToTransaction(c, userName));
    const all = [...pending, ...(data ?? [])].filter(
      (tx) => matchesFilter(tx, filter) && matchesQuery(tx, query),
    );
    return groupByMonth(all);
  }, [data, pendingCharges, userName, query, filter]);

  const header = (
    <>
      <Animated.View style={spacerStyle} />
      <View style={styles.header}>
        <Text variant="title2Strong" accessibilityRole="header">
          Transações
        </Text>
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Buscar transações"
          accessibilityLabel="Buscar transações"
        />
        <FilterChips
          options={TRANSACTION_FILTERS}
          value={filter}
          onChange={setFilter}
          accessibilityLabel="Filtrar por tipo"
        />
      </View>
    </>
  );

  const emptyMessage = query.trim()
    ? `Nenhuma transação encontrada para “${query.trim()}”.`
    : filter !== 'all'
      ? 'Nenhuma transação deste tipo ainda.'
      : 'Você ainda não tem transações.';

  const empty = isPending ? (
    <View style={styles.empty}>
      <ActivityIndicator color={colors.textPlaceholder} />
    </View>
  ) : (
    <Animated.View
      key={emptyMessage}
      entering={FadeIn.duration(duration.base).easing(easing.out)}
      style={styles.empty}
    >
      <Text variant="body" color="textTertiary" style={styles.center}>
        {emptyMessage}
      </Text>
    </Animated.View>
  );

  return (
    <View style={styles.container}>
      {/* Sits behind the list; revealed as the user pulls down. */}
      <View style={[styles.orbSlot, { top: paddingTop - spacing.xs }]} pointerEvents="none">
        <RefreshOrb pull={pull} refreshing={refreshing} />
      </View>

      <AnimatedSectionList
        sections={sections}
        keyExtractor={(tx) => tx.id}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        renderSectionHeader={({ section }) =>
          section.title ? (
            <Text variant="sectionTitle" accessibilityRole="header" style={styles.sectionTitle}>
              {section.title}
            </Text>
          ) : null
        }
        renderItem={({ item }) => {
          const charge = chargesById.get(item.id);
          return (
            <TransactionRow
              transaction={item}
              hidden={hideBalance}
              card
              onPress={() => (charge ? showCharge(charge) : showDetails(item))}
            />
          );
        }}
        ItemSeparatorComponent={Separator}
        renderSectionFooter={() => <SectionGap />}
        stickySectionHeadersEnabled={false}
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

/**
 * Space after each month group. A footer (not SectionSeparatorComponent, which
 * also lands between the month title and its first row) keeps the title 12pt
 * from its rows, as in Figma.
 */
function SectionGap() {
  return <View style={styles.sectionGap} />;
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
  sectionTitle: {
    marginBottom: spacing.sm,
  },
  separator: {
    height: spacing.xs,
  },
  sectionGap: {
    height: spacing.md,
  },
  empty: {
    paddingTop: scale(48),
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
  },
  center: {
    textAlign: 'center',
  },
});

import { StyleSheet, View } from 'react-native';

import { colors, radius, scale, spacing, Text } from '@/design-system';

import type { GlobalMarket } from '../api/market';
import { formatCompactUsd, formatPercent } from '../format';
import { ChangeIndicator } from './ChangeIndicator';
import { SkeletonBlock } from './Skeleton';

type Props = {
  data: GlobalMarket | undefined;
  /** No data and the request failed: the card hides rather than show dashes. */
  failed?: boolean;
};

/** Whole-market indicators: total cap (+24h), 24h volume and BTC dominance. */
export function MarketOverview({ data, failed }: Props) {
  if (!data && failed) return null;

  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <Text variant="caption" color="textRowSecondary">
          Capitalização total
        </Text>
        {data ? (
          <View style={styles.headline} accessible accessibilityLabel={`Capitalização total do mercado: ${formatCompactUsd(data.totalMarketCap)}`}>
            <Text variant="title3" color="textBalance">
              {formatCompactUsd(data.totalMarketCap)}
            </Text>
            <ChangeIndicator value={data.marketCapChange24h} suffix="em 24h" />
          </View>
        ) : (
          <SkeletonBlock width={scale(160)} height={scale(22)} />
        )}
      </View>

      <View style={styles.divider} />

      <View style={styles.stats}>
        <Stat label="Volume 24h" value={data ? formatCompactUsd(data.totalVolume24h) : null} />
        <Stat label="Dominância BTC" value={data ? formatPercent(data.btcDominance) : null} />
      </View>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string | null }) {
  return (
    <View style={styles.stat} accessible accessibilityLabel={value ? `${label}: ${value}` : label}>
      <Text variant="caption" color="textRowSecondary">
        {label}
      </Text>
      {value ? (
        <Text variant="label" color="textStrong">
          {value}
        </Text>
      ) : (
        <SkeletonBlock width={scale(80)} height={scale(14)} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
  },
  top: {
    gap: spacing.xs,
  },
  headline: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    columnGap: spacing.xs,
    rowGap: spacing.xxs,
  },
  divider: {
    height: StyleSheet.hairlineWidth * 2,
    backgroundColor: colors.divider,
  },
  stats: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  stat: {
    flex: 1,
    gap: spacing.xxs,
  },
});

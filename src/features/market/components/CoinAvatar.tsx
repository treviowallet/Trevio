import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors, Text } from '@/design-system';

import { stockLogo } from '../stockLogos';

type Props = {
  uri: string | null;
  symbol: string;
  size: number;
  /** CoinGecko id: stocks use the bundled official logo instead of `uri`. */
  id?: string;
};

/**
 * Asset logo, round. Stocks show the company's official mark on its tile;
 * coins use the CoinGecko logo and fall back to the ticker's first letter.
 */
export function CoinAvatar({ uri, symbol, size, id }: Props) {
  const [failed, setFailed] = useState(false);
  const shape = { width: size, height: size, borderRadius: size / 2 };
  const logo = stockLogo(id);

  if (logo) {
    const mark = size * (1 - logo.inset * 2);
    return (
      <View style={[styles.tile, shape, { backgroundColor: logo.background }]}>
        <Image
          source={logo.source}
          style={{ width: mark, height: mark }}
          contentFit={logo.inset === 0 ? 'cover' : 'contain'}
          tintColor={logo.tint}
          accessibilityIgnoresInvertColors
        />
      </View>
    );
  }

  if (!uri || failed) {
    return (
      <View style={[styles.fallback, shape]}>
        <Text variant="label" color="textRowSecondary">
          {symbol.slice(0, 1)}
        </Text>
      </View>
    );
  }

  return (
    <Image
      source={{ uri }}
      style={shape}
      contentFit="cover"
      cachePolicy="memory-disk"
      transition={120}
      onError={() => setFailed(true)}
      accessibilityIgnoresInvertColors
    />
  );
}

const styles = StyleSheet.create({
  tile: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.divider,
  },
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceIcon,
  },
});

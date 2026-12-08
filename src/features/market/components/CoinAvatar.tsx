import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors, Text } from '@/design-system';

type Props = { uri: string | null; symbol: string; size: number };

/** Coin logo from CoinGecko, round; falls back to the ticker's first letter. */
export function CoinAvatar({ uri, symbol, size }: Props) {
  const [failed, setFailed] = useState(false);
  const shape = { width: size, height: size, borderRadius: size / 2 };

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
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceIcon,
  },
});

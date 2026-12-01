import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { colors, duration, easing, radius, scale, spacing, Text } from '@/design-system';

type Props = {
  words: string[];
  revealed: boolean;
  onReveal: () => void;
};


/**
 * 12-word grid (2 columns). While hidden, the words sit under a blur with a
 * warning card; revealing cross-fades the cover away.
 */
export function RecoveryPhraseGrid({ words, revealed, onReveal }: Props) {
  const reducedMotion = useReducedMotion();
  const reveal = useSharedValue(revealed ? 1 : 0);

  useEffect(() => {
    reveal.set(
      withTiming(revealed ? 1 : 0, {
        duration: reducedMotion ? 0 : duration.slow,
        easing: easing.out,
      }),
    );
  }, [revealed, reveal, reducedMotion]);

  // Figma: container is #F5F5F5 while hidden and #F8F9FA once shown.
  const containerStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(reveal.get(), [0, 1], [colors.surfaceMuted, colors.surface]),
  }));
  const coverStyle = useAnimatedStyle(() => ({ opacity: 1 - reveal.get() }));

  const rows = Array.from({ length: Math.ceil(words.length / 2) }, (_, r) =>
    words.slice(r * 2, r * 2 + 2),
  );

  return (
    <Animated.View style={[styles.container, containerStyle]}>
      <View
        style={styles.rows}
        // Hidden words must not be read out by VoiceOver.
        accessibilityElementsHidden={!revealed}
        importantForAccessibility={revealed ? 'auto' : 'no-hide-descendants'}
      >
        {rows.map((pair, r) => (
          <View key={r} style={styles.row}>
            {pair.map((word, c) => {
              const n = r * 2 + c + 1;
              return (
                <View key={n} style={styles.word} accessibilityLabel={`${n}. ${word}`}>
                  <View style={styles.index}>
                    <Text variant="caption" color="textPlaceholder">
                      {n}
                    </Text>
                  </View>
                  <Text variant="label" color="textInput" numberOfLines={1}>
                    {word}
                  </Text>
                </View>
              );
            })}
          </View>
        ))}
      </View>

      <Animated.View
        style={[StyleSheet.absoluteFill, coverStyle]}
        pointerEvents={revealed ? 'none' : 'auto'}
      >
        <BlurView intensity={24} tint="light" style={StyleSheet.absoluteFill} />
        <Pressable
          style={styles.cover}
          onPress={onReveal}
          accessibilityRole="button"
          accessibilityLabel="Toque para revelar suas palavras"
        >
          <View style={styles.coverIcon}>
            <Image
              source={require('@/assets/icons/eye-slash-large.svg')}
              style={styles.coverIconImage}
            />
          </View>
          <View style={styles.coverText}>
            <Text variant="headline" style={styles.center}>
              Toque para revelar suas palavras
            </Text>
            <Text variant="footnote" color="textTertiary" style={styles.center}>
              Guarde em um lugar seguro, de preferência no papel. Nunca compartilhe sua frase, quem
              tiver acesso a essas palavras poderá acessar sua carteira e transferir seus ativos. O
              Trevio nunca vai pedir sua frase.
            </Text>
          </View>
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: spacing.sm,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  rows: {
    gap: spacing.md,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  word: {
    flex: 1,
    height: scale(44),
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.background,
    borderRadius: radius.md,
    borderCurve: 'continuous',
  },
  index: {
    width: scale(24),
    height: scale(24),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceMuted,
    borderRadius: scale(8),
  },
  cover: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: scale(9),
    paddingHorizontal: scale(36),
    backgroundColor: 'rgba(245,245,245,0.7)',
  },
  coverIcon: {
    width: scale(40),
    height: scale(40),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceIcon,
    borderRadius: scale(8),
  },
  coverIconImage: {
    width: scale(24),
    height: scale(24),
  },
  coverText: {
    gap: spacing.xs,
    alignItems: 'center',
  },
  center: {
    textAlign: 'center',
  },
});

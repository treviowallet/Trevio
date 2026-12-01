import { Asset } from 'expo-asset';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { WebView } from 'react-native-webview';

import { duration, easing } from '../tokens';

/** SVG text per module, read once per session. */
const cache = new Map<number, string>();

async function loadSvg(source: number): Promise<string> {
  const hit = cache.get(source);
  if (hit) return hit;
  const asset = Asset.fromModule(source);
  await asset.downloadAsync();
  const svg = await (await fetch(asset.localUri ?? asset.uri)).text();
  cache.set(source, svg);
  return svg;
}

function buildHtml(svg: string) {
  return `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent}
svg{display:block;width:100%;height:100%}</style>
</head><body>${svg}</body></html>`;
}

export type AnimatedSvgProps = {
  /** `require('…svg')` of an SVG animated with CSS @keyframes or SMIL. */
  source: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * Plays an SVG's own CSS/SMIL animation. react-native-svg can't run those, so
 * on device it renders in a transparent, non-interactive WebView with
 * JavaScript disabled, no network and no navigation. The SVG's first frame
 * (static, via expo-image) shows until it's ready — and stays as-is when the
 * user prefers reduced motion. On web, the browser plays it natively.
 */
export function AnimatedSvg({ source, style }: AnimatedSvgProps) {
  const reducedMotion = useReducedMotion();
  const [svg, setSvg] = useState<string | null>(() => cache.get(source) ?? null);
  const ready = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion || Platform.OS === 'web' || svg) return;
    let cancelled = false;
    loadSvg(source)
      .then((s) => !cancelled && setSvg(s))
      .catch(() => {}); // keep the static frame
    return () => {
      cancelled = true;
    };
  }, [reducedMotion, source, svg]);

  const staticStyle = useAnimatedStyle(() => ({ opacity: 1 - ready.get() }));
  const liveStyle = useAnimatedStyle(() => ({ opacity: ready.get() }));

  if (Platform.OS === 'web' || reducedMotion) {
    return (
      <View style={style} pointerEvents="none">
        <Image source={source} style={StyleSheet.absoluteFill} contentFit="contain" />
      </View>
    );
  }

  return (
    <View style={style} pointerEvents="none">
      {svg && (
        <Animated.View style={[StyleSheet.absoluteFill, liveStyle]}>
          <WebView
            source={{ html: buildHtml(svg) }}
            originWhitelist={['about:blank']}
            onShouldStartLoadWithRequest={(req) => req.url === 'about:blank'}
            javaScriptEnabled={false}
            scrollEnabled={false}
            bounces={false}
            overScrollMode="never"
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
            setSupportMultipleWindows={false}
            allowsLinkPreview={false}
            style={styles.web}
            onLoadEnd={() =>
              ready.set(withTiming(1, { duration: duration.base, easing: easing.out }))
            }
          />
        </Animated.View>
      )}
      <Animated.View style={[StyleSheet.absoluteFill, staticStyle]}>
        <Image source={source} style={StyleSheet.absoluteFill} contentFit="contain" />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  web: {
    flex: 1,
    backgroundColor: 'transparent',
  },
});

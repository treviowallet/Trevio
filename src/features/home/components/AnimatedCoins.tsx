import { Asset } from 'expo-asset';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { WebView } from 'react-native-webview';

import { duration, easing } from '@/design-system';

const SVG_MODULE = require('@/assets/animations/coins-animated.svg');
const STATIC_PNG = require('@/assets/images/home/coins.png');

/**
 * Tap "spin": the carousel's own SMIL clock is driven faster for a moment.
 * Speed starts at SPIN_PEAK× and decays smoothly ((1-p)² curve) back to 1×,
 * so it hands over to the normal loop with no jump in speed.
 */
const SPIN_PEAK = 7;
const SPIN_SECONDS = 1.1;

/** In-page version of `spinSvg` (Hermes can't stringify functions in release). */
const SPIN_SCRIPT = `(function(){
var svg=document.querySelector('svg'),raf=null;
window.__spin=function(){
  if(!svg||!svg.setCurrentTime)return;
  if(raf)cancelAnimationFrame(raf);
  var base=svg.getCurrentTime(),t0=null,D=${SPIN_SECONDS * 1000},X=${SPIN_PEAK - 1};
  svg.pauseAnimations();
  function step(ts){
    if(t0===null)t0=ts;
    var el=ts-t0,p=Math.min(el/D,1);
    svg.setCurrentTime(base+el/1000+X*(D/1000)*(1-Math.pow(1-p,3))/3);
    if(p<1){raf=requestAnimationFrame(step);}else{raf=null;svg.unpauseAnimations();}
  }
  raf=requestAnimationFrame(step);
};})();`;

/** Same math as SPIN_SCRIPT, for the browser preview where the SVG is inline. */
function createSpinner(svg: SVGSVGElement) {
  let raf: number | null = null;
  return () => {
    if (raf) cancelAnimationFrame(raf);
    const base = svg.getCurrentTime();
    const D = SPIN_SECONDS * 1000;
    const X = SPIN_PEAK - 1;
    let t0: number | null = null;
    svg.pauseAnimations();
    const step = (ts: number) => {
      t0 ??= ts;
      const el = ts - t0;
      const p = Math.min(el / D, 1);
      svg.setCurrentTime(base + el / 1000 + (X * (D / 1000) * (1 - (1 - p) ** 3)) / 3);
      if (p < 1) raf = requestAnimationFrame(step);
      else {
        raf = null;
        svg.unpauseAnimations();
      }
    };
    raf = requestAnimationFrame(step);
  };
}

/** Read once per app session; reopening the sheet is instant afterwards. */
let cachedSvg: string | null = null;

async function loadSvg(): Promise<string> {
  if (cachedSvg) return cachedSvg;
  const asset = Asset.fromModule(SVG_MODULE);
  await asset.downloadAsync();
  cachedSvg = await (await fetch(asset.localUri ?? asset.uri)).text();
  return cachedSvg;
}

function buildHtml(svg: string) {
  return `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent}
svg{display:block;width:100%;height:100%;transform:translateZ(0);will-change:transform}</style>
</head><body>${svg}<script>${SPIN_SCRIPT}</script></body></html>`;
}

type Props = { style: StyleProp<ViewStyle> };

/**
 * The "Adicionar dinheiro" coin carousel: an SMIL-animated SVG (9s loop).
 * react-native-svg can't play SMIL, so on device it renders in a transparent,
 * sandboxed WebView (no network, no navigation; only our inline script). The
 * static PNG shows until it's ready and when the user prefers reduced motion.
 * Tapping gives the carousel a smooth spin boost.
 */
export function AnimatedCoins({ style }: Props) {
  const reducedMotion = useReducedMotion();
  const [svg, setSvg] = useState<string | null>(cachedSvg);
  const ready = useSharedValue(0);
  const press = useSharedValue(1);
  const webViewRef = useRef<ComponentRef<typeof WebView>>(null);
  const webSpin = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (reducedMotion || svg) return;
    let cancelled = false;
    loadSvg()
      .then((s) => !cancelled && setSvg(s))
      .catch(() => {}); // Keep the static image on failure.
    return () => {
      cancelled = true;
    };
  }, [reducedMotion, svg]);

  const placeholderStyle = useAnimatedStyle(() => ({ opacity: 1 - ready.get() }));
  const liveStyle = useAnimatedStyle(() => ({ opacity: ready.get() }));
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: press.get() }] }));

  const showReady = () => ready.set(withTiming(1, { duration: duration.base, easing: easing.out }));

  const spin = () => {
    if (reducedMotion || !svg) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft);
    if (Platform.OS === 'web') webSpin.current?.();
    else webViewRef.current?.injectJavaScript('window.__spin&&window.__spin();true;');
  };

  return (
    <Pressable
      onPress={spin}
      onPressIn={() => press.set(withTiming(0.97, { duration: duration.fast, easing: easing.inOut }))}
      onPressOut={() => press.set(withTiming(1, { duration: duration.base, easing: easing.out }))}
      accessible={false}
      style={style}
    >
      <Animated.View style={[StyleSheet.absoluteFill, pressStyle]} pointerEvents="none">
        {svg && !reducedMotion && (
          <Animated.View style={[StyleSheet.absoluteFill, liveStyle]}>
            {Platform.OS === 'web' ? (
              <InlineSvg
                svg={svg}
                onSpinner={(fn) => {
                  webSpin.current = fn;
                  showReady();
                }}
              />
            ) : (
              <WebView
                ref={webViewRef}
                source={{ html: buildHtml(svg) }}
                originWhitelist={['about:blank']}
                onShouldStartLoadWithRequest={(req) => req.url === 'about:blank'}
                scrollEnabled={false}
                bounces={false}
                overScrollMode="never"
                showsHorizontalScrollIndicator={false}
                showsVerticalScrollIndicator={false}
                setSupportMultipleWindows={false}
                allowsLinkPreview={false}
                style={styles.web}
                onLoadEnd={showReady}
              />
            )}
          </Animated.View>
        )}

        <Animated.View style={[StyleSheet.absoluteFill, placeholderStyle]}>
          <Image source={STATIC_PNG} style={StyleSheet.absoluteFill} contentFit="contain" />
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

/** Browser preview only: inline SVG so the same spin can drive its SMIL clock. */
function InlineSvg({ svg, onSpinner }: { svg: string; onSpinner: (spin: () => void) => void }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = host.current?.querySelector('svg');
    if (!node) return;
    node.setAttribute('width', '100%');
    node.setAttribute('height', '100%');
    onSpinner(createSpinner(node));
    // Run once per SVG source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [svg]);

  return <div ref={host} style={{ width: '100%', height: '100%' }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

const styles = StyleSheet.create({
  web: {
    flex: 1,
    backgroundColor: 'transparent',
  },
});
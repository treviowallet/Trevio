import { CameraView, scanFromURLAsync, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import {
  Button,
  colors,
  duration,
  easing,
  PressableScale,
  scale,
  spacing,
  Text,
  toast,
  ToastHost,
} from '@/design-system';

import { classifyScan, type ScanTarget } from '../scan';
import { ScanHelpSheet } from './ScanHelpSheet';
import { ScanMenu } from './ScanMenu';
import { DarkGlass } from './DarkGlass';

export type ScanOrigin = { x: number; y: number };

type Props = {
  visible: boolean;
  /** Where the user tapped "Pagar": the card grows out of (and back into) it. */
  origin: ScanOrigin | null;
  onClose: () => void;
  /** A payable QR code was read (the card closes right after). */
  onScanned: (target: Exclude<ScanTarget, { kind: 'unsupported' }>) => void;
};

/** Gap between the card and the screen edges (reference: ~8pt). */
const MARGIN = scale(8);
/** Matches the iPhone's display corner radius, inset by the margin. */
const RADIUS = scale(44);
/** The card starts this far down the screen; the Home stays visible above. */
const TOP_RATIO = 0.42;
const SEED = scale(44);
const RETRY_AFTER_MS = 2500;

/**
 * "Pagar": a camera card that grows out of the tapped button into a large
 * rounded card at the bottom of the screen (reference video), with back,
 * "type the code" and a "⋯" menu (help, scan from photo, flashlight). Reads
 * Pix QR codes and wallet addresses. Ease-out timing only — no springs.
 */
export function ScanCard({ visible, origin, onClose, onScanned }: Props) {
  const { width, height } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const [permission, requestPermission] = useCameraPermissions();
  const [mounted, setMounted] = useState(visible);
  const [torchOn, setTorchOn] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const locked = useRef(false);
  const progress = useSharedValue(0);

  if (visible && !mounted) setMounted(true);

  // Open: grow from the touch point. Close: shrink back, then unmount.
  useEffect(() => {
    if (visible) {
      locked.current = false;
      progress.set(
        withTiming(1, { duration: reducedMotion ? 0 : duration.slow, easing: easing.out }),
      );
    } else {
      progress.set(
        withTiming(
          0,
          { duration: reducedMotion ? 0 : duration.base + 60, easing: easing.inOut },
          (finished) => {
            if (finished) runOnJS(setMounted)(false);
          },
        ),
      );
    }
  }, [visible, progress, reducedMotion]);

  // Ask for the camera right away the first time (the system prompt).
  useEffect(() => {
    if (visible && permission && !permission.granted && permission.canAskAgain) {
      void requestPermission();
    }
  }, [visible, permission, requestPermission]);

  const target = {
    left: MARGIN,
    top: height * TOP_RATIO,
    width: width - MARGIN * 2,
    height: height * (1 - TOP_RATIO) - MARGIN,
  };
  const seed = {
    left: (origin?.x ?? width / 2) - SEED / 2,
    top: (origin?.y ?? height / 2) - SEED / 2,
  };

  const cardStyle = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      left: interpolate(p, [0, 1], [seed.left, target.left]),
      top: interpolate(p, [0, 1], [seed.top, target.top]),
      width: interpolate(p, [0, 1], [SEED, target.width]),
      height: interpolate(p, [0, 1], [SEED, target.height]),
      borderRadius: interpolate(p, [0, 1], [SEED / 2, RADIUS]),
      opacity: interpolate(p, [0, 0.15], [0, 1], 'clamp'),
    };
  });
  // Camera and controls appear once the card has mostly grown.
  const contentStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0.45, 1], [0, 1], 'clamp'),
  }));

  const handleData = (data: string) => {
    if (locked.current) return;
    locked.current = true;
    const result = classifyScan(data);
    if (result.kind === 'unsupported') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.error('Esse QR Code não é de pagamento');
      setTimeout(() => (locked.current = false), RETRY_AFTER_MS);
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setTorchOn(false);
    onScanned(result);
  };

  const scanPhoto = async () => {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 1,
    });
    const uri = picked.assets?.[0]?.uri;
    if (picked.canceled || !uri) return;
    try {
      const [code] = await scanFromURLAsync(uri, ['qr']);
      if (code) handleData(code.data);
      else toast.error('Nenhum QR Code encontrado na foto');
    } catch {
      toast.error('Não foi possível ler a foto');
    }
  };

  const enterManually = () =>
    Alert.alert('Em breve', 'Digitar o código manualmente estará disponível em breve.');

  const close = () => {
    setTorchOn(false);
    onClose();
  };

  if (!mounted) return null;

  const granted = !!permission?.granted;

  return (
    <Modal transparent visible statusBarTranslucent animationType="none" onRequestClose={close}>
      {/* The Home stays visible; tapping it closes the card. */}
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={close}
        accessibilityRole="button"
        accessibilityLabel="Fechar câmera"
      />

      <Animated.View style={[styles.card, cardStyle]} accessibilityViewIsModal>
        <Animated.View style={[StyleSheet.absoluteFill, contentStyle]}>
          {granted ? (
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              active={visible}
              enableTorch={torchOn}
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={visible ? ({ data }) => handleData(data) : undefined}
            />
          ) : (
            <PermissionState
              loading={!permission}
              canAsk={!!permission?.canAskAgain}
              onAsk={() => void requestPermission()}
            />
          )}

          <LinearGradient
            colors={['transparent', 'rgba(0,0,0,0.5)']}
            style={styles.shade}
            pointerEvents="none"
          />

          <View style={styles.controls}>
            <PressableScale accessibilityLabel="Voltar" pressedScale={0.92} onPress={close}>
              <DarkGlass>
                <Image
                  source={require('@/assets/icons/pay/caret-right-white.svg')}
                  style={styles.backIcon}
                />
              </DarkGlass>
            </PressableScale>

            <Pressable
              onPress={enterManually}
              accessibilityRole="button"
              accessibilityLabel="Digitar o código manualmente"
              style={styles.caption}
            >
              <Text variant="label" color="onPrimary" style={styles.center}>
                Escaneie o QR Code
              </Text>
              <Text variant="caption" style={[styles.center, styles.captionSub]}>
                ou digite o código manualmente ›
              </Text>
            </Pressable>

            <ScanMenu
              torchOn={torchOn}
              onHelp={() => setHelpOpen(true)}
              onScanPhoto={() => void scanPhoto()}
              onToggleTorch={() => setTorchOn((on) => !on)}
            />
          </View>
        </Animated.View>
      </Animated.View>

      <ScanHelpSheet visible={helpOpen} onClose={() => setHelpOpen(false)} />
      <ToastHost />
    </Modal>
  );
}

function PermissionState({
  loading,
  canAsk,
  onAsk,
}: {
  loading: boolean;
  canAsk: boolean;
  onAsk: () => void;
}) {
  if (loading) return <View style={styles.permission} />;
  return (
    <View style={styles.permission}>
      <Text variant="headline" color="onPrimary" style={styles.center}>
        Permita o acesso à câmera
      </Text>
      <Text variant="footnote" style={[styles.center, styles.captionSub]}>
        Para escanear QR Codes de pagamento, a Trevio precisa usar a câmera.
      </Text>
      <Button
        title={canAsk ? 'Permitir câmera' : 'Abrir Ajustes'}
        onPress={canAsk ? onAsk : () => void Linking.openSettings()}
        style={styles.permissionButton}
      />
      {Platform.OS === 'web' && (
        <Text variant="caption" style={[styles.center, styles.captionSub]}>
          No navegador a câmera pode não estar disponível.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    overflow: 'hidden',
    borderCurve: 'continuous',
    backgroundColor: colors.textStrong,
  },
  shade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: scale(160),
  },
  controls: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  backIcon: {
    width: scale(16),
    height: scale(16),
    transform: [{ rotate: '180deg' }],
  },
  caption: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  captionSub: {
    color: 'rgba(255,255,255,0.75)',
  },
  center: {
    textAlign: 'center',
  },
  permission: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
    paddingBottom: scale(72),
    backgroundColor: colors.textStrong,
  },
  permissionButton: {
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    marginTop: spacing.xs,
  },
});

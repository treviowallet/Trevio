import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import {
  Button,
  colors,
  duration,
  easing,
  PressableScale,
  radius,
  scale,
  SearchField,
  spacing,
  StepLayout,
  Text,
  toast,
} from '@/design-system';
import { ScanCard, type ScanOrigin } from '@/features/pay/components/ScanCard';
import type { ScanTarget } from '@/features/pay/scan';
import { getRecentRecipients, resolveRecipient, type Recipient } from '@/features/send/api';
import { detectKey, formatKeyInput, KEY_LABEL, pixKeyFromPayload } from '@/features/send/keys';
import { useSendDraft } from '@/features/send/store';

/**
 * Figma "2. Para quem deseja enviar" (+ "filled"): a Pix key or a stablecoin
 * wallet, recognised as you type ("✓ Número de telefone"), or a recent
 * recipient. The scan button reads a Pix QR Code or a wallet QR.
 */
export default function SendRecipientScreen() {
  const setRecipient = useSendDraft((s) => s.setRecipient);
  const [input, setInput] = useState('');
  const [resolving, setResolving] = useState(false);
  const [scanOrigin, setScanOrigin] = useState<ScanOrigin | null>(null);
  const { data: recents } = useQuery({ queryKey: ['send', 'recents'], queryFn: getRecentRecipients });

  const keyType = detectKey(input);

  const goToReview = (recipient: Recipient) => {
    setRecipient(recipient);
    router.push('/send/review-recipient');
  };

  const confirm = async () => {
    if (!keyType || resolving) return;
    setResolving(true);
    try {
      goToReview(await resolveRecipient(input.trim(), keyType));
    } catch {
      toast.error('Não foi possível encontrar essa chave');
    } finally {
      setResolving(false);
    }
  };

  const openScanner = (e: GestureResponderEvent) =>
    setScanOrigin({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });

  const handleScanned = (target: Exclude<ScanTarget, { kind: 'unsupported' }>) => {
    setScanOrigin(null);
    const key = target.kind === 'crypto' ? target.address : pixKeyFromPayload(target.payload);
    if (!key) {
      toast.error('Esse QR Code é de cobrança. O pagamento chega em breve.');
      return;
    }
    setInput(formatKeyInput(key));
  };

  return (
    <>
      <StepLayout
        title="Para quem deseja enviar?"
        footer={
          <Button
            title="Continuar"
            onPress={() => void confirm()}
            disabled={!keyType}
            loading={resolving}
          />
        }
      >
        <View style={styles.body}>
          <View style={styles.field}>
            <SearchField
              value={input}
              onChangeText={(text) => setInput(formatKeyInput(text))}
              placeholder="Digite a chave Pix ou carteira"
              accessibilityLabel="Chave Pix ou carteira"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              returnKeyType="next"
              onSubmitEditing={() => void confirm()}
              trailing={
                <PressableScale
                  accessibilityLabel="Escanear QR Code"
                  pressedScale={0.92}
                  onPress={openScanner}
                  style={styles.scan}
                >
                  <Image source={require('@/assets/icons/send/scan.svg')} style={styles.scanIcon} />
                </PressableScale>
              }
            />
            {keyType && (
              <Animated.View
                entering={FadeIn.duration(duration.base).easing(easing.out)}
                exiting={FadeOut.duration(duration.fast)}
                style={styles.detected}
              >
                <Image
                  source={require('@/assets/icons/send/check-circle.svg')}
                  style={styles.checkIcon}
                />
                <Text variant="footnote" color="incoming">
                  {KEY_LABEL[keyType]}
                </Text>
              </Animated.View>
            )}
          </View>

          {!!recents?.length && (
            <View style={styles.recents}>
              <Text variant="label" color="textPrimary" accessibilityRole="header">
                Destinatários recentes
              </Text>
              {recents.map((recipient) => (
                <PressableScale
                  key={recipient.key}
                  pressedScale={0.98}
                  accessibilityLabel={`${recipient.name}, ${recipient.document ?? recipient.key}`}
                  onPress={() => goToReview(recipient)}
                  style={styles.recent}
                >
                  <View style={styles.recentLeft}>
                    <View style={styles.avatar}>
                      <Image source={require('@/assets/icons/send/user.svg')} style={styles.userIcon} />
                    </View>
                    <View style={styles.recentTexts}>
                      <Text variant="label" color="textStrong">
                        {recipient.name}
                      </Text>
                      <Text variant="caption" color="textRowSecondary">
                        {recipient.document ? `CPF ${recipient.document}` : recipient.key}
                      </Text>
                    </View>
                  </View>
                  <Image
                    source={require('@/assets/icons/deposit/caret-right.svg')}
                    style={styles.caret}
                  />
                </PressableScale>
              ))}
            </View>
          )}
        </View>
      </StepLayout>

      <ScanCard
        visible={scanOrigin !== null}
        origin={scanOrigin}
        onClose={() => setScanOrigin(null)}
        onScanned={handleScanned}
      />
    </>
  );
}

const SCAN = scale(32);
const AVATAR = scale(32);

const styles = StyleSheet.create({
  body: {
    gap: spacing.lg,
  },
  field: {
    gap: spacing.xs,
  },
  scan: {
    width: SCAN,
    height: SCAN,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    borderCurve: 'continuous',
    backgroundColor: colors.surfaceSecondary,
  },
  scanIcon: {
    width: scale(22),
    height: scale(22),
  },
  detected: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  checkIcon: {
    width: scale(16),
    height: scale(16),
  },
  recents: {
    gap: spacing.md,
  },
  recent: {
    height: scale(48),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderCurve: 'continuous',
  },
  recentLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  avatar: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceIcon,
  },
  userIcon: {
    width: scale(16),
    height: scale(16),
  },
  recentTexts: {
    gap: 2,
  },
  caret: {
    width: scale(14),
    height: scale(14),
  },
});

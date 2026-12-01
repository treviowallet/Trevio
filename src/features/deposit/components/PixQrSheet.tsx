import { Image } from 'expo-image';
import * as MediaLibrary from 'expo-media-library/legacy';
import { useRef, useState, type ComponentRef } from 'react';
import { Alert, Linking, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { captureRef } from 'react-native-view-shot';

import {
  colors,
  CopyIcon,
  PillButton,
  radius,
  scale,
  screenGutter,
  Sheet,
  spacing,
  Text,
  toast,
} from '@/design-system';

import { useCopyFeedback } from '@/hooks/useCopyFeedback';

import type { PixCharge } from '../api';
import { BRL_FLAG, getDepositAsset } from '../assets';
import { formatPay, formatReceive } from '../format';
import { SummaryRow } from './SummaryRow';

type Props = {
  charge: PixCharge | null;
  onClose: () => void;
};

const SHEET_PADDING = scale(20);
const BOX_PADDING = spacing.sm;
const QR_INSET = scale(16);

/** Figma "Seu QR Code Pix está pronto" sheet, shown over the Home. */
export function PixQrSheet({ charge, onClose }: Props) {
  const { width } = useWindowDimensions();
  const qrView = useRef<ComponentRef<typeof View>>(null);
  const [saving, setSaving] = useState(false);

  // Keep the last charge while the sheet animates out.
  const [current, setCurrent] = useState(charge);
  if (charge && charge !== current) setCurrent(charge);

  const asset = getDepositAsset(current?.asset);
  const boxSize = width - screenGutter * 2 - SHEET_PADDING * 2 - BOX_PADDING * 2;
  const qrSize = boxSize - QR_INSET * 2;

  const { copy: copyText, isCopied } = useCopyFeedback();
  const copy = () => current && copyText(current.brCode);

  const download = async () => {
    if (!current || saving) return;
    if (Platform.OS === 'web') {
      toast.error('Disponível apenas no app');
      return;
    }
    setSaving(true);
    try {
      const permission = await MediaLibrary.requestPermissionsAsync(true);
      if (!permission.granted) {
        // Actionable: needs a decision, so it's an alert — not a toast.
        Alert.alert(
          'Permita o acesso às fotos',
          'Para salvar o QR Code, autorize o Trevio a adicionar imagens à sua galeria.',
          [
            { text: 'Agora não', style: 'cancel' },
            { text: 'Abrir Ajustes', onPress: () => void Linking.openSettings() },
          ],
        );
        return;
      }
      const uri = await captureRef(qrView, { format: 'png', quality: 1 });
      await MediaLibrary.saveToLibraryAsync(uri);
      toast.success('Salvo na sua galeria');
    } catch {
      toast.error('Não foi possível salvar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet visible={!!charge} onClose={onClose} showClose={false} showHandle>
      <View style={styles.header}>
        <Text variant="title3" accessibilityRole="header" style={styles.center}>
          Seu QR Code Pix está pronto
        </Text>
        <Text variant="footnote" color="textTertiary" style={styles.center}>
          Escaneie o QR Code ou compartilhe com quem vai realizar o pagamento
        </Text>
      </View>

      <View style={styles.box}>
        <View
          ref={qrView}
          collapsable={false}
          style={[styles.qrCard, { width: boxSize, height: boxSize }]}
          accessible
          accessibilityRole="image"
          accessibilityLabel="QR Code do Pix"
        >
          {current && (
            <QRCode
              value={current.brCode}
              size={qrSize}
              ecl="M"
              color={colors.textPrimary}
              backgroundColor={colors.background}
            />
          )}
        </View>

        <View style={styles.actions}>
          <PillButton
            label="Copiar"
            icon={
              <CopyIcon
                copied={isCopied()}
                size={scale(18)}
                source={require('@/assets/icons/copy.svg')}
              />
            }
            success={isCopied()}
            successLabel="Copiado"
            onPress={copy}
            accessibilityHint="Copia o código Pix copia e cola"
            restColor={colors.background}
          />
          <PillButton
            label="Baixar"
            disabled={saving}
            icon={
              <Image source={require('@/assets/icons/deposit/download.svg')} style={styles.icon} />
            }
            onPress={download}
            accessibilityHint="Salva a imagem do QR Code nas suas fotos"
            restColor={colors.background}
          />
        </View>
      </View>

      {current && (
        <View style={styles.summary}>
          <SummaryRow
            flag={BRL_FLAG}
            label="Você paga"
            value={formatPay(current.payCents)}
            flushTop
          />
          <SummaryRow
            flag={asset.flag}
            label="Você recebe"
            value={formatReceive(current.receiveCents, asset.ticker)}
            last
          />
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    gap: spacing.xs,
  },
  center: {
    textAlign: 'center',
  },
  box: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: spacing.sm,
    padding: BOX_PADDING,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
  },
  qrCard: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    borderRadius: scale(8),
  },
  actions: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    gap: spacing.xs,
  },
  icon: {
    width: scale(18),
    height: scale(18),
  },
  summary: {
    alignSelf: 'stretch',
  },
});

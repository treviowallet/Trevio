import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  BackButton,
  Button,
  colors,
  scale,
  screenGutter,
  spacing,
  Text,
} from '@/design-system';
import { BRL_FLAG, getDepositAsset, isSameCurrency } from '@/features/deposit/assets';
import { usePixCharges } from '@/features/deposit/charges';
import { SummaryRow } from '@/features/deposit/components/SummaryRow';
import { formatPay, formatRate, formatReceive } from '@/features/deposit/format';
import { useCreatePixCharge } from '@/features/deposit/queries';
import { usePurchaseDraft } from '@/features/deposit/store';
import { formatBRL } from '@/lib/money/format';

/** Figma: "6. Review transfer" ("Revise sua compra"). */
export default function ReviewScreen() {
  const insets = useSafeAreaInsets();
  const draft = usePurchaseDraft();
  const asset = getDepositAsset(draft.asset);
  const createCharge = useCreatePixCharge();
  const addCharge = usePixCharges((s) => s.add);
  const showCharge = usePixCharges((s) => s.show);
  const resetDraft = usePurchaseDraft((s) => s.reset);

  const quote = draft.quote;

  const generate = () => {
    if (!quote || createCharge.isPending) return;
    createCharge.mutate(
      {
        asset: draft.asset,
        payCents: draft.payCents,
        receiveCents: draft.receiveCents,
        rate: quote.rate,
      },
      {
        onSuccess: (charge) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          addCharge(charge);
          showCharge(charge);
          resetDraft();
          // Back to the Home, where the QR code sheet opens (Figma flow).
          router.dismissTo('/');
        },
        onError: () =>
          Alert.alert('Não foi possível gerar o QR Code', 'Tente novamente em instantes.'),
      },
    );
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + scale(36) }]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <BackButton />

        <View style={styles.section}>
          <Text variant="title2" accessibilityRole="header">
            Revise sua compra
          </Text>

          <View>
            <View style={styles.rows}>
              <SummaryRow
                flag={BRL_FLAG}
                label="Você paga"
                value={formatPay(draft.payCents)}
                onEdit={() => router.back()}
              />
              <SummaryRow
                flag={asset.flag}
                label="Você recebe"
                value={formatReceive(draft.receiveCents, asset.ticker)}
                onEdit={() => router.back()}
              />
              {/* Reais into the BRL account have no conversion to show. */}
              {!isSameCurrency(asset.id) && (
                <SummaryRow
                  label="Cotação aplicada"
                  value={quote ? `1 ${asset.ticker} = ${formatRate(quote.rate)}` : '—'}
                />
              )}
              <SummaryRow label="Taxa de serviço" value={formatBRL(quote?.fee ?? '0')} />
              <SummaryRow label="Método de pagamento" value="PIX" />
              <SummaryRow label="Carteira de destino" value="Minha carteira" />
            </View>

            <View style={styles.note}>
              <Image
                source={require('@/assets/icons/deposit/check-circle.svg')}
                style={styles.noteIcon}
              />
              <Text variant="footnote" color="textRowSecondary" style={styles.noteText}>
                Confira os valores antes de confirmar sua compra
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
        <Button
          title="Gerar QR Code Pix"
          onPress={generate}
          loading={createCharge.isPending}
          disabled={!quote}
        />
        <Text variant="micro" color="textLegal" style={styles.center}>
          Ao confirmar, você concorda com os termos da transação
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    gap: spacing.lg,
    paddingHorizontal: screenGutter,
    paddingBottom: spacing.lg,
  },
  section: {
    gap: spacing.md,
  },
  rows: {
    paddingBottom: spacing.md,
  },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  noteIcon: {
    width: scale(16),
    height: scale(16),
  },
  noteText: {
    flex: 1,
  },
  footer: {
    gap: spacing.xs,
    paddingTop: spacing.md,
    paddingHorizontal: screenGutter,
  },
  center: {
    textAlign: 'center',
  },
});

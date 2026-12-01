import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StyleSheet, Switch, View } from 'react-native';

import { Button, colors, scale, spacing, StepLayout, Text } from '@/design-system';
import { InstitutionLogo, ReviewRow } from '@/features/send/components/ReviewRow';
import { documentLabel, isWalletKey, KEY_SHORT_LABEL, networkForKey } from '@/features/send/keys';
import { useSendDraft } from '@/features/send/store';
import { NETWORKS } from '@/lib/crypto/networks';

/** Figma "3. Usuário revisa as informações do destinatário". */
export default function ReviewRecipientScreen() {
  const recipient = useSendDraft((s) => s.recipient);
  const saveRecipient = useSendDraft((s) => s.saveRecipient);
  const setSaveRecipient = useSendDraft((s) => s.setSaveRecipient);

  if (!recipient) return null;
  const wallet = isWalletKey(recipient.keyType);
  const network = wallet ? NETWORKS[networkForKey(recipient.keyType)!] : null;
  const institution = wallet ? network!.label : recipient.institution;

  // Editing the name or the key both mean "pick another key".
  const edit = () => router.back();

  return (
    <StepLayout
      title="Revisar destinatário"
      scrollable
      footer={<Button title="Continuar" onPress={() => router.push('/send/amount')} />}
    >
      <View>
        <View style={styles.rows}>
          <ReviewRow
            label={wallet ? 'Carteira' : 'Destinatário'}
            value={wallet ? recipient.key : recipient.name}
            onEdit={edit}
          />
          {/* Pix only: the masked document the bank returns, so the sender can
              confirm it's the right person before paying. */}
          {!wallet && recipient.document && (
            <ReviewRow label={documentLabel(recipient.document)} value={recipient.document} />
          )}
          <ReviewRow
            label={wallet ? 'Rede' : 'Instituição financeira'}
            value={institution}
            trailing={<InstitutionLogo name={institution} logo={recipient.institutionLogo} />}
          />
          <ReviewRow
            label={wallet ? 'Tipo de destino' : 'Tipo de chave Pix'}
            value={KEY_SHORT_LABEL[recipient.keyType]}
            onEdit={edit}
          />
          <View style={styles.switchRow}>
            <Text variant="label" color="textPrimary">
              Salvar destinatário?
            </Text>
            <Switch
              value={saveRecipient}
              onValueChange={setSaveRecipient}
              trackColor={{ true: colors.primary, false: colors.switchOff }}
              accessibilityLabel="Salvar destinatário"
            />
          </View>
        </View>

        <View style={styles.note}>
          <Image source={require('@/assets/icons/send/check-circle.svg')} style={styles.noteIcon} />
          <Text variant="footnote" color="textRowSecondary" style={styles.noteText}>
            Verifique os dados do destinatário antes de prosseguir
          </Text>
        </View>
      </View>
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  rows: {
    paddingBottom: spacing.md,
    gap: spacing.xs,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth * 2,
    borderBottomColor: colors.divider,
  },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  noteIcon: {
    width: scale(16),
    height: scale(16),
  },
  noteText: {
    flex: 1,
  },
});

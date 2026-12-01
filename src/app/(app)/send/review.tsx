import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Button, scale, spacing, StepLayout, Text } from '@/design-system';
import { InstitutionLogo, ReviewRow } from '@/features/send/components/ReviewRow';
import {
  flagOfAccount,
  flagOfToken,
  formatSendAmount,
  pairFor,
} from '@/features/send/conversion';
import { documentLabel, isWalletKey, KEY_SHORT_LABEL, networkForKey } from '@/features/send/keys';
import { useSendDraft } from '@/features/send/store';
import { NETWORKS } from '@/lib/crypto/networks';
import { formatBRL } from '@/lib/money/format';

/** Figma "6. Review transfer". */
export default function ReviewTransferScreen() {
  const source = useSendDraft((s) => s.source);
  const recipient = useSendDraft((s) => s.recipient);
  const amountCents = useSendDraft((s) => s.amountCents);
  const receiveCents = useSendDraft((s) => s.receiveCents);
  const rate = useSendDraft((s) => s.rate);

  if (!source || !recipient) return null;
  const wallet = isWalletKey(recipient.keyType);
  const network = wallet ? NETWORKS[networkForKey(recipient.keyType)!] : null;
  const pair = pairFor(source, wallet);
  const institution = wallet ? network!.label : recipient.institution;
  const rateAsset = pair.from === 'BRL' ? pair.to : pair.from;

  // The amounts were typed on the previous screen.
  const editAmount = () => router.back();

  return (
    <StepLayout
      title="Revisar transferência"
      scrollable
      footer={
        <View style={styles.footer}>
          <Button title="Enviar" onPress={() => router.push('/send/pin')} />
          <Text variant="micro" color="textLegal" style={styles.center}>
            Ao confirmar, você concorda com os termos da transação
          </Text>
        </View>
      }
    >
      <View>
        <View style={styles.rows}>
          <ReviewRow
            label="Você envia"
            value={formatSendAmount(amountCents, pair.from)}
            icon={flagOfAccount(source)}
            onEdit={editAmount}
          />
          <ReviewRow
            label="Destinatário recebe"
            value={formatSendAmount(receiveCents, pair.to)}
            icon={flagOfToken(pair.to)}
            onEdit={editAmount}
          />
          {rate && (
            <ReviewRow
              label="Cotação"
              value={`1 ${rateAsset} = ${formatBRL(Number(rate).toFixed(2))}`}
            />
          )}
          {wallet ? (
            <ReviewRow label="Carteira" value={recipient.key} />
          ) : (
            <>
              <ReviewRow label="Destinatário" value={recipient.name} />
              {recipient.document && (
                <ReviewRow label={documentLabel(recipient.document)} value={recipient.document} />
              )}
              <ReviewRow
                label="Tipo de chave Pix"
                value={`${KEY_SHORT_LABEL[recipient.keyType]} · ${recipient.key}`}
              />
            </>
          )}
          <ReviewRow
            label={wallet ? 'Rede' : 'Instituição financeira'}
            value={institution}
            trailing={<InstitutionLogo name={institution} logo={recipient.institutionLogo} />}
          />
          <ReviewRow label="Data do envio" value="Agora · Transferência única" />
        </View>

        <View style={styles.note}>
          <Image source={require('@/assets/icons/send/check-circle.svg')} style={styles.noteIcon} />
          <Text variant="footnote" color="textRowSecondary" style={styles.noteText}>
            Verifique os dados antes de enviar.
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
  },
  center: {
    textAlign: 'center',
  },
});

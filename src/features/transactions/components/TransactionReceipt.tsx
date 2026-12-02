import { Image, type ImageSource } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import type { ComponentRef, Ref } from 'react';
import { Text as RNText, StyleSheet, View } from 'react-native';

import { colors, fontFamily, gradients, Text } from '@/design-system';
import type { Transaction } from '@/features/wallet/api';
import { NETWORKS } from '@/lib/crypto/networks';
import { formatBRL, formatToken } from '@/lib/money/format';

/**
 * Shareable receipt (rendered off-screen and captured as an image). Ticket
 * layout — tab with the brand orb, scalloped bottom edge — in Trevio's light
 * palette with brand-blue accents. Fixed size, not scaled: it's an image.
 */

const WIDTH = 360;
const PADDING = 28;
const TAB = 56;
const SCALLOP = 14;
const BACKDROP = colors.primarySurface;

type Party = { name: string; rows: { label: string; value: string }[] };

type ReceiptModel = {
  title: string;
  method: { label: string; icon?: ImageSource };
  amount: string;
  from: Party;
  to: Party;
  values: { label: string; value: string }[];
  id?: { label: string; value: string };
};

const TREVIO = 'Trevio';

function receiptDate(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `${date} · ${time}`;
}

/** Undefined for reais in the BRL account: nothing was converted. */
function rate(tx: Transaction): string | undefined {
  if (tx.token === 'BRL') return undefined;
  return `1 ${tx.token} = ${formatBRL((Number(tx.fiatAmount) / Number(tx.amount)).toFixed(2))}`;
}

function fee(tx: Transaction): string {
  const value = Number(tx.feeBRL ?? 0);
  return value > 0 ? formatBRL(String(value)) : 'Grátis';
}

function rowsOf(...rows: ({ label: string; value?: string } | false | undefined)[]) {
  return rows.filter((r): r is { label: string; value: string } => !!r && !!r.value);
}

export function buildReceipt(tx: Transaction, userName: string): ReceiptModel {
  const incoming = tx.direction === 'in';
  const token = formatToken(tx.amount, tx.token);
  const you: Party = { name: userName, rows: [{ label: 'Instituição', value: TREVIO }] };
  const pixMethod = { label: 'Pix', icon: require('@/assets/icons/transactions/pix-brand.svg') };

  if (tx.kind === 'deposit') {
    return {
      title: 'Comprovante de depósito',
      method: pixMethod,
      amount: token,
      from: {
        name: tx.title,
        rows: rowsOf(
          { label: 'Documento', value: tx.pix?.document },
          { label: 'Banco', value: tx.pix?.institution },
        ),
      },
      to: you,
      values: rowsOf(
        { label: 'Pago via Pix', value: formatBRL(tx.fiatAmount) },
        { label: 'Recebido', value: token },
        { label: 'Cotação', value: rate(tx) },
        { label: 'Tarifa', value: fee(tx) },
      ),
      id: tx.pix && { label: 'ID/Transação', value: tx.pix.endToEndId },
    };
  }

  if (tx.crypto) {
    const network = NETWORKS[tx.crypto.network];
    const wallet: Party = { name: tx.title, rows: [{ label: 'Rede', value: network.label }] };
    const own: Party = { name: userName, rows: [{ label: 'Carteira', value: TREVIO }] };
    return {
      title: incoming ? 'Comprovante de recebimento' : 'Comprovante de envio',
      method: { label: network.label },
      amount: token,
      from: incoming ? wallet : own,
      to: incoming ? own : wallet,
      values: rowsOf(
        { label: incoming ? 'Recebido' : 'Enviado', value: token },
        tx.crypto.networkFee !== undefined && {
          label: 'Taxa de rede',
          value: formatToken(tx.crypto.networkFee, tx.token),
        },
      ),
      id: { label: 'Hash', value: tx.crypto.hash },
    };
  }

  // Pix to / from a person.
  const other: Party = {
    name: tx.title,
    rows: rowsOf(
      { label: 'Documento', value: tx.pix?.document },
      { label: 'Banco', value: tx.pix?.institution },
      !incoming && { label: 'Chave Pix', value: tx.pix?.key },
    ),
  };
  return {
    title: incoming ? 'Comprovante de Pix recebido' : 'Comprovante de pagamento',
    method: pixMethod,
    amount: formatBRL(tx.fiatAmount),
    from: incoming ? other : you,
    to: incoming ? you : other,
    values: rowsOf(
      { label: incoming ? 'Creditado' : 'Debitado', value: token },
      { label: 'Cotação', value: rate(tx) },
      { label: 'Tarifa', value: fee(tx) },
    ),
    id: tx.pix && { label: 'ID/Transação', value: tx.pix.endToEndId },
  };
}

type Props = {
  transaction: Transaction;
  userName: string;
  ref?: Ref<ComponentRef<typeof View>>;
};

export function TransactionReceipt({ transaction: tx, userName, ref }: Props) {
  const model = buildReceipt(tx, userName);
  const pending = tx.status === 'pending';

  return (
    <View ref={ref} collapsable={false} style={styles.backdrop}>
      <View style={styles.ticket}>
        {/* Tab on the top edge with the brand orb. */}
        <View style={styles.tab}>
          <LinearGradient
            colors={gradients.brand}
            start={{ x: 0.15, y: 0.1 }}
            end={{ x: 0.95, y: 0.9 }}
            style={styles.orb}
          />
        </View>

        <View style={styles.body}>
          <Text style={styles.wordmark}>trevio</Text>

          <View style={styles.titleBlock}>
            <Text style={styles.title}>{model.title}</Text>
            <Text style={styles.date}>{receiptDate(tx.createdAt)}</Text>
          </View>

          <View style={styles.hero}>
            <Text style={styles.amountLabel}>Valor</Text>
            <Text style={styles.amount}>{model.amount}</Text>
            <View style={styles.chips}>
              <View style={styles.chip}>
                {model.method.icon && (
                  <Image source={model.method.icon} style={styles.chipIcon} />
                )}
                <Text style={styles.chipText}>{model.method.label}</Text>
              </View>
              <View style={[styles.chip, pending ? styles.chipPending : styles.chipDone]}>
                <Image
                  source={
                    pending
                      ? require('@/assets/icons/home/timer.svg')
                      : require('@/assets/icons/transactions/check.svg')
                  }
                  style={styles.chipIcon}
                />
                <Text style={[styles.chipText, pending ? styles.textPending : styles.textDone]}>
                  {pending ? 'Pendente' : 'Concluída'}
                </Text>
              </View>
            </View>
          </View>

          <PartyBlock label="De" party={model.from} />
          <PartyBlock label="Para" party={model.to} />

          <View style={styles.block}>
            <Text style={styles.eyebrow}>Valores</Text>
            <View style={styles.accentGroup}>
              <View style={styles.accent} />
              <View style={styles.accentRows}>
                {model.values.map((row) => (
                  <InfoRow key={row.label} {...row} />
                ))}
              </View>
            </View>
          </View>

          <View style={styles.dashed} />

          <Text style={styles.footer}>
            Guarde, envie e receba dólares digitais com a{' '}
            <RNText style={styles.footerBrand}>Trevio</RNText>.
          </Text>

          {model.id && (
            <Text style={styles.id}>
              <RNText style={styles.idLabel}>{`${model.id.label.toUpperCase()}: `}</RNText>
              {model.id.value}
            </Text>
          )}
        </View>

        {/* Scalloped bottom edge: backdrop-colored circles bite into the ticket. */}
        <View style={styles.scallops}>
          {Array.from({ length: Math.ceil(WIDTH / (SCALLOP * 1.6)) + 1 }, (_, i) => (
            <View key={i} style={styles.scallop} />
          ))}
        </View>
      </View>
    </View>
  );
}

function PartyBlock({ label, party }: { label: string; party: Party }) {
  return (
    <View style={styles.block}>
      <Text style={styles.eyebrow}>{label}</Text>
      <Text style={styles.partyName}>{party.name}</Text>
      {party.rows.length > 0 && (
        <View style={styles.accentGroup}>
          <View style={styles.accent} />
          <View style={styles.accentRows}>
            {party.rows.map((row) => (
              <InfoRow key={row.label} {...row} />
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    width: WIDTH + 48,
    paddingHorizontal: 24,
    paddingTop: 24 + TAB / 2,
    paddingBottom: 24,
    backgroundColor: BACKDROP,
  },
  ticket: {
    width: WIDTH,
    backgroundColor: colors.background,
    borderRadius: 24,
    borderCurve: 'continuous',
  },
  tab: {
    position: 'absolute',
    top: -TAB / 2,
    left: (WIDTH - TAB) / 2,
    width: TAB,
    height: TAB,
    borderRadius: TAB / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  orb: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  body: {
    paddingHorizontal: PADDING,
    paddingTop: PADDING + 8,
    paddingBottom: PADDING + SCALLOP,
    gap: 24,
  },
  wordmark: {
    fontFamily: fontFamily.bold,
    fontSize: 22,
    letterSpacing: -0.6,
    color: colors.primary,
  },
  titleBlock: {
    gap: 6,
  },
  title: {
    fontFamily: fontFamily.semibold,
    fontSize: 22,
    lineHeight: 26,
    color: colors.textStrong,
  },
  date: {
    fontFamily: fontFamily.medium,
    fontSize: 13,
    color: colors.textRowSecondary,
  },
  hero: {
    gap: 8,
    padding: 20,
    borderRadius: 20,
    borderCurve: 'continuous',
    backgroundColor: colors.surface,
  },
  amountLabel: {
    fontFamily: fontFamily.medium,
    fontSize: 12,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textRowSecondary,
  },
  amount: {
    fontFamily: fontFamily.semibold,
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -0.8,
    color: colors.textStrong,
  },
  chips: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  chip: {
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: colors.primarySurface,
  },
  chipDone: {
    backgroundColor: colors.positiveSurface,
  },
  chipPending: {
    backgroundColor: colors.pendingSurface,
  },
  chipIcon: {
    width: 16,
    height: 16,
    borderRadius: 8,
  },
  chipText: {
    fontFamily: fontFamily.medium,
    fontSize: 13,
    color: colors.primary,
  },
  textDone: {
    color: colors.positive,
  },
  textPending: {
    color: colors.pending,
  },
  block: {
    gap: 8,
  },
  eyebrow: {
    fontFamily: fontFamily.medium,
    fontSize: 12,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textRowSecondary,
  },
  partyName: {
    fontFamily: fontFamily.medium,
    fontSize: 17,
    lineHeight: 22,
    color: colors.textStrong,
  },
  accentGroup: {
    flexDirection: 'row',
    gap: 14,
    marginTop: 4,
  },
  accent: {
    width: 3,
    borderRadius: 2,
    backgroundColor: colors.primary,
  },
  accentRows: {
    flex: 1,
    gap: 10,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 16,
  },
  infoLabel: {
    fontFamily: fontFamily.medium,
    fontSize: 14,
    color: colors.textRowSecondary,
  },
  infoValue: {
    flexShrink: 1,
    fontFamily: fontFamily.medium,
    fontSize: 14,
    textAlign: 'right',
    color: colors.textStrong,
  },
  dashed: {
    borderTopWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.divider,
  },
  footer: {
    fontFamily: fontFamily.medium,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    color: colors.textRowSecondary,
  },
  footerBrand: {
    fontFamily: fontFamily.semibold,
    fontSize: 13,
    color: colors.primary,
  },
  id: {
    fontFamily: fontFamily.medium,
    fontSize: 10,
    lineHeight: 15,
    color: colors.textRowSecondary,
  },
  idLabel: {
    fontFamily: fontFamily.semibold,
    fontSize: 10,
    letterSpacing: 0.4,
  },
  scallops: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: -SCALLOP / 2,
    height: SCALLOP,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: SCALLOP * 0.6,
    overflow: 'hidden',
  },
  scallop: {
    width: SCALLOP,
    height: SCALLOP,
    borderRadius: SCALLOP / 2,
    backgroundColor: BACKDROP,
  },
});

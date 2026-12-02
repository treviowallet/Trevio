import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { Fragment, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Alert,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';

import {
  Button,
  colors,
  CopyIcon,
  duration,
  easing,
  PressableScale,
  radius,
  scale,
  Sheet,
  sizes,
  spacing,
  Text,
  toast,
} from '@/design-system';
import { getDepositAsset } from '@/features/deposit/assets';
import { useCopyFeedback } from '@/hooks/useCopyFeedback';
import type { Transaction } from '@/features/wallet/api';
import { NETWORKS, shortHash } from '@/lib/crypto/networks';
import { formatMediumDateTime } from '@/lib/date/format';
import { formatCounterparty } from '@/lib/format/counterparty';
import { formatBRL, formatToken, HIDDEN_AMOUNT } from '@/lib/money/format';
import { usePreferences } from '@/stores/preferences';
import { useSession } from '@/stores/session';

import { TransactionIcon } from './TransactionIcon';
import { TransactionReceipt } from './TransactionReceipt';

type Props = {
  transaction: Transaction | null;
  onClose: () => void;
};

const ICON = scale(48);
const ARROW = scale(28);
const SHEET_PADDING = scale(20);
/** Sheet parts outside the receipt: grabber area, gaps, two buttons, bottom padding. */
const SHEET_CHROME =
  spacing.md + 4 + spacing.md + spacing.md + sizes.control * 2 + spacing.sm + spacing.lg;

type Row = {
  label: string;
  value?: string;
  /** Full value copied by the copy button (e.g. the whole address / hash). */
  copyValue?: string;
  /** Show the token icon after the value (amounts in stablecoin). */
  tokenIcon?: boolean;
  status?: boolean;
};

type Section = { title?: string; rows: Row[] };

/** Headline under the icon, e.g. "Pix enviado". */
function describe(tx: Transaction): string {
  const incoming = tx.direction === 'in';
  switch (tx.kind) {
    case 'deposit':
      return 'Depósito via Pix';
    case 'purchase':
      return 'Compra no cartão';
    case 'transfer':
      if (tx.pix) return incoming ? 'Pix recebido' : 'Pix enviado';
      return incoming ? `${tx.token} recebido` : `${tx.token} enviado`;
  }
}

/**
 * What actually moved. Trevio holds stablecoins: deposits and on-chain
 * transfers move the token (real is only a reference); Pix and card payments
 * settle in reais.
 */
function settlesInToken(tx: Transaction): boolean {
  return tx.kind === 'deposit' || !!tx.crypto;
}

function rateText(tx: Transaction): string {
  const rate = Number(tx.fiatAmount) / Number(tx.amount);
  return `1 ${tx.token} = ${formatBRL(rate.toFixed(2))}`;
}

function feeText(tx: Transaction): string {
  const fee = Number(tx.feeBRL ?? 0);
  return fee > 0 ? formatBRL(String(fee)) : 'Grátis';
}

/** "E0041696...2d8e15" — keeps the row on one line; copy gets the full ID. */
function shortId(id: string): string {
  return id.length > 18 ? `${id.slice(0, 8)}...${id.slice(-6)}` : id;
}

/**
 * Two blocks, like a wallet's activity details: the general facts (date,
 * status, network) and a titled block with what moved and between whom.
 */
function buildSections(tx: Transaction, mask: (v: string) => string): Section[] {
  const incoming = tx.direction === 'in';
  const token = (amount: string) => mask(formatToken(amount, tx.token));
  const brl = (amount: string) => mask(formatBRL(amount));

  const general: Row[] = [
    { label: 'Data', value: formatMediumDateTime(tx.createdAt) },
    { label: 'Status', status: true },
  ];
  if (tx.crypto) general.push({ label: 'Rede', value: NETWORKS[tx.crypto.network].label });

  const conversion: Row[] = [
    // Reais in the BRL account were never converted: no rate to show.
    ...(tx.token === 'BRL' ? [] : [{ label: 'Cotação', value: rateText(tx) }]),
    { label: 'Tarifa', value: feeText(tx) },
  ];
  const endToEnd: Row[] = tx.pix
    ? [{ label: 'ID EndToEnd', value: shortId(tx.pix.endToEndId), copyValue: tx.pix.endToEndId }]
    : [];

  if (tx.kind === 'deposit') {
    return [
      { rows: general },
      {
        title: 'Detalhes do depósito',
        rows: [
          { label: 'Pago via Pix', value: brl(tx.fiatAmount) },
          { label: 'Recebido', value: token(tx.amount), tokenIcon: true },
          ...conversion,
          ...(tx.pix?.institution ? [{ label: 'Banco de origem', value: tx.pix.institution }] : []),
          ...endToEnd,
        ],
      },
    ];
  }

  if (tx.kind === 'purchase') {
    return [
      { rows: general },
      {
        title: 'Detalhes da compra',
        rows: [
          { label: 'Estabelecimento', value: tx.title },
          ...(tx.card ? [{ label: 'Cartão', value: `•••• ${tx.card.last4}` }] : []),
          { label: 'Debitado', value: token(tx.amount), tokenIcon: true },
          ...conversion,
        ],
      },
    ];
  }

  if (tx.crypto) {
    return [
      { rows: general },
      {
        title: 'Detalhes da transferência',
        rows: [
          { label: incoming ? 'Recebido' : 'Enviado', value: token(tx.amount), tokenIcon: true },
          {
            label: incoming ? 'De' : 'Para',
            value: formatCounterparty(tx.title),
            copyValue: tx.title,
          },
          ...(tx.crypto.networkFee
            ? [{ label: 'Taxa de rede', value: token(tx.crypto.networkFee) }]
            : []),
          { label: 'Hash', value: shortHash(tx.crypto.hash), copyValue: tx.crypto.hash },
        ],
      },
    ];
  }

  // Pix (or another fiat transfer) to / from a person.
  return [
    { rows: general },
    {
      title: 'Detalhes do Pix',
      rows: [
        { label: incoming ? 'De' : 'Para', value: tx.title },
        ...(tx.pix?.document ? [{ label: 'CPF', value: tx.pix.document }] : []),
        ...(tx.pix?.institution ? [{ label: 'Instituição', value: tx.pix.institution }] : []),
        // The key matters on what you sent; on what you received it's your own key.
        ...(tx.pix?.key && !incoming ? [{ label: 'Chave Pix', value: tx.pix.key }] : []),
        {
          label: incoming ? 'Creditado' : 'Debitado',
          value: token(tx.amount),
          tokenIcon: true,
        },
        ...conversion,
        ...endToEnd,
      ],
    },
  ];
}

/** Give the off-screen receipt a moment to lay out and load its images. */
const waitForReceipt = () =>
  new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 250)));

/**
 * Figma "Detalhes da transação - Envio PIX": floating sheet with the amount and
 * the details that apply to each rail (Pix, deposit, card, on-chain), plus
 * "share receipt" (as an image on iOS) and "support". Respects the Home's
 * hidden-balance toggle.
 */
export function TransactionDetailsSheet({ transaction, onClose }: Props) {
  const hideBalance = usePreferences((s) => s.hideBalance);
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Room left for the receipt once the grabber, buttons and margins are placed;
  // past that (small iPhones) it scrolls and the buttons stay visible.
  const maxContentHeight =
    height - insets.top - spacing.xs - spacing.md - SHEET_CHROME + spacing.sm * 2;
  const receiptRef = useRef<ComponentRef<typeof View>>(null);
  const [sharing, setSharing] = useState(false);
  const userName = useSession((s) => s.user?.name) || 'Você';

  // Keep the last transaction while the sheet animates out.
  const [current, setCurrent] = useState(transaction);
  if (transaction && transaction !== current) setCurrent(transaction);

  const tx = current;
  const mask = (value: string) => (hideBalance ? value.replace(/\d[\d.,]*/, HIDDEN_AMOUNT) : value);

  const { copy, isCopied } = useCopyFeedback();

  const shareText = async (t: Transaction) => {
    const lines = [`Comprovante Trevio — ${describe(t)}`];
    for (const section of buildSections(t, (v) => v)) {
      for (const row of section.rows) {
        if (row.status) lines.push(`Status: ${t.status === 'pending' ? 'Pendente' : 'Concluída'}`);
        else lines.push(`${row.label}: ${row.copyValue ?? row.value}`);
      }
    }
    await Share.share({ message: lines.join('\n') });
  };

  const share = async () => {
    if (!tx || sharing) return;
    try {
      if (Platform.OS !== 'ios') {
        // Android's share sheet can't take a local image URL; send text instead.
        await shareText(tx);
        return;
      }
      setSharing(true);
      await waitForReceipt();
      const uri = await captureRef(receiptRef, { format: 'png', quality: 1, result: 'tmpfile' });
      setSharing(false);
      await Share.share({ url: uri });
    } catch {
      setSharing(false);
      toast.error('Não foi possível compartilhar');
    }
  };

  const support = () =>
    Alert.alert('Em breve', 'O atendimento pelo app estará disponível em breve.');

  const incoming = tx?.direction === 'in';
  const sign = incoming ? '+' : '-';
  const headline = tx
    ? settlesInToken(tx)
      ? `${sign} ${mask(formatToken(tx.amount, tx.token))}`
      : `${sign} ${mask(formatBRL(tx.fiatAmount))}`
    : '';
  const network = tx?.crypto ? NETWORKS[tx.crypto.network] : null;

  return (
    <Sheet visible={!!transaction} onClose={onClose} showClose={false} showHandle>
      {tx && (
        <>
          <ScrollView
            style={[styles.scroller, { maxHeight: maxContentHeight }]}
            bounces={false}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.receipt}>
              <Text variant="title3" accessibilityRole="header" style={styles.center}>
                Detalhes da transação
              </Text>

              <View style={styles.summary}>
                <TransactionIcon transaction={tx} size={ICON} iconSize={ARROW} />
                <View style={styles.summaryTexts}>
                  <Text variant="caption" color="textRowSecondary">
                    {describe(tx)}
                  </Text>
                  <Text variant="sectionTitle" color="textStrong">
                    {headline}
                  </Text>
                </View>
              </View>

              {buildSections(tx, mask).map((section, index) => (
                <Fragment key={section.title ?? 'general'}>
                  {index > 0 && <View style={styles.divider} />}
                  <View style={styles.section}>
                    {section.title && (
                      <Text variant="headline" color="textStrong" style={styles.sectionTitle}>
                        {section.title}
                      </Text>
                    )}
                    {section.rows.map((row) => (
                      <DetailRow
                        key={row.label}
                        row={row}
                        token={tx.token}
                        pending={tx.status === 'pending'}
                        onCopy={row.copyValue ? () => copy(row.copyValue!, row.label) : undefined}
                        copied={isCopied(row.label)}
                      />
                    ))}
                  </View>
                </Fragment>
              ))}

              {network && tx.crypto && (
                <PressableScale
                  haptic={false}
                  hitSlop={8}
                  style={styles.explorer}
                  accessibilityRole="link"
                  onPress={() =>
                    void WebBrowser.openBrowserAsync(network.explorerUrl(tx.crypto!.hash))
                  }
                >
                  <Text variant="label" color="textPrimary">
                    {`Ver no ${network.explorerName} ↗`}
                  </Text>
                </PressableScale>
              )}
            </View>
          </ScrollView>

          <View style={styles.actions}>
            {/* Card purchases: the merchant already issues the receipt. */}
            {tx.kind !== 'purchase' && (
              <Button
                title="Compartilhar comprovante"
                onPress={share}
                loading={sharing}
                icon={
                  <Image
                    source={require('@/assets/icons/transactions/arrow-up-right.svg')}
                    style={styles.buttonIcon}
                  />
                }
              />
            )}
            <Button
              title="Falar com o suporte"
              variant="secondary"
              onPress={support}
              icon={
                <Image
                  source={require('@/assets/icons/transactions/headset.svg')}
                  style={styles.buttonIcon}
                />
              }
            />
          </View>

          {/* Invisible, mounted only while sharing: the image we capture. */}
          {sharing && (
            <View style={styles.receiptStage} pointerEvents="none">
              <TransactionReceipt ref={receiptRef} transaction={tx} userName={userName} />
            </View>
          )}
        </>
      )}
    </Sheet>
  );
}

type DetailRowProps = {
  row: Row;
  token: string;
  pending: boolean;
  onCopy?: () => void;
  /** Just copied: the copy chip turns green with a check for a moment. */
  copied?: boolean;
};

/** "Label ........ value" — one fact per line. */
function DetailRow({ row, token, pending, onCopy, copied = false }: DetailRowProps) {
  return (
    <View style={styles.row}>
      <Text variant="label" color="textRowSecondary" numberOfLines={1} style={styles.rowLabel}>
        {row.label}
      </Text>
      <View style={styles.rowValue}>
        {row.status ? (
          <StatusChip pending={pending} />
        ) : (
          <Text
            variant="label"
            color="textPrimary"
            numberOfLines={1}
            selectable
            style={styles.valueText}
          >
            {row.value}
          </Text>
        )}
        {row.tokenIcon && (
          <Image
            source={getDepositAsset(token).flag}
            style={styles.tokenIcon}
            accessibilityIgnoresInvertColors
          />
        )}
        {onCopy && (
          <PressableScale
            onPress={onCopy}
            hitSlop={10}
            accessibilityLabel={`Copiar ${row.label}`}
            style={styles.copy}
          >
            <CopyChipFill copied={copied} />
            <CopyIcon
              copied={copied}
              size={scale(14)}
              source={require('@/assets/icons/transactions/copy-small.svg')}
            />
          </PressableScale>
        )}
      </View>
    </View>
  );
}

/** Gray behind the copy icon, easing to the success green while copied. */
function CopyChipFill({ copied }: { copied: boolean }) {
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(copied ? 1 : 0);
  useEffect(() => {
    const to = copied ? 1 : 0;
    progress.set(reducedMotion ? to : withTiming(to, { duration: duration.base, easing: easing.out }));
  }, [copied, progress, reducedMotion]);
  const fill = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      progress.get(),
      [0, 1],
      [colors.surfaceMuted, colors.successSurface],
    ),
  }));
  return <Animated.View style={[StyleSheet.absoluteFill, styles.copyFill, fill]} />;
}

function StatusChip({ pending }: { pending: boolean }) {
  return (
    <View style={[styles.chip, pending && styles.chipPending]}>
      {pending ? (
        <Image source={require('@/assets/icons/home/timer.svg')} style={styles.chipIcon} />
      ) : (
        <Image source={require('@/assets/icons/transactions/check.svg')} style={styles.chipIcon} />
      )}
      <Text variant="caption" color={pending ? 'pending' : 'positive'}>
        {pending ? 'Pendente' : 'Concluída'}
      </Text>
    </View>
  );
}

const ROW_HEIGHT = scale(36);

const styles = StyleSheet.create({
  scroller: {
    alignSelf: 'stretch',
    flexGrow: 0,
    marginHorizontal: -SHEET_PADDING,
    marginVertical: -spacing.sm,
  },
  /**
   * Bleeds into the sheet padding (visually identical) so the shared receipt
   * image has breathing room around its edges.
   */
  receipt: {
    gap: spacing.md,
    paddingHorizontal: SHEET_PADDING,
    paddingVertical: spacing.sm,
    backgroundColor: colors.canvas,
  },
  center: {
    textAlign: 'center',
  },
  summary: {
    alignItems: 'center',
    gap: spacing.xs,
  },
  summaryTexts: {
    alignItems: 'center',
    gap: spacing.xs,
  },
  divider: {
    height: StyleSheet.hairlineWidth * 2,
    backgroundColor: colors.divider,
  },
  section: {
    gap: spacing.xxs,
  },
  sectionTitle: {
    marginBottom: spacing.xxs,
  },
  row: {
    minHeight: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  rowLabel: {
    flexShrink: 0,
  },
  rowValue: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  valueText: {
    flexShrink: 1,
    textAlign: 'right',
  },
  tokenIcon: {
    width: scale(18),
    height: scale(18),
    borderRadius: scale(9),
  },
  copy: {
    padding: scale(6),
    borderRadius: scale(8),
    overflow: 'hidden',
  },
  copyFill: {
    borderRadius: scale(8),
  },
  chip: {
    height: scale(24),
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
    paddingHorizontal: scale(6),
    borderRadius: radius.full,
    backgroundColor: colors.positiveSurface,
  },
  chipPending: {
    backgroundColor: colors.pendingSurface,
  },
  chipIcon: {
    width: scale(16),
    height: scale(16),
  },
  /**
   * Opacity 0 on the wrapper only: the snapshot starts at the receipt itself,
   * so the image comes out fully opaque while nothing shows on screen.
   */
  receiptStage: {
    position: 'absolute',
    top: 0,
    left: 0,
    opacity: 0,
  },
  explorer: {
    alignSelf: 'center',
    paddingVertical: spacing.xs,
  },
  actions: {
    alignSelf: 'stretch',
    gap: spacing.sm,
  },
  buttonIcon: {
    width: scale(16),
    height: scale(16),
  },
});

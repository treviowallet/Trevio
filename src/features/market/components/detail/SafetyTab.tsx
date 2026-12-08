import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  Button,
  colors,
  PressableScale,
  radius,
  scale,
  Sheet,
  spacing,
  Text,
  type ColorToken,
} from '@/design-system';

import type { TokenSafety } from '../../api/market';
import { formatCompactNumber, formatDate, formatPercent } from '../../format';
import { MarketErrorState } from '../MarketErrorState';
import { SkeletonBlock } from '../Skeleton';
import { DetailCard, ICON } from './parts';

type Status = 'ok' | 'warn' | 'bad' | 'unknown' | 'none';

type Signal = { key: string; label: string; value: string; status: Status; info: string };

type Props = {
  /** No contract at all (native coin) vs. contract without on-chain data. */
  kind: 'native' | 'unsupported' | 'contract';
  networkName: string | null;
  safety: TokenSafety | undefined;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  retrying: boolean;
  genesisDate: string | null;
};

/** GeckoTerminal score → Trevio feedback colors (badge + tab dot). */
export function scoreTone(score: number | null): { text: ColorToken; surface: ColorToken } | null {
  if (score === null) return null;
  if (score >= 70) return { text: 'success', surface: 'successSurface' };
  if (score >= 40) return { text: 'pending', surface: 'pendingSurface' };
  return { text: 'danger', surface: 'dangerSurface' };
}

const STATUS_ICON: Record<Exclude<Status, 'none'>, { source: number; tint: string }> = {
  ok: { source: require('@/assets/icons/market/check-circle-fill.svg'), tint: colors.success },
  warn: { source: require('@/assets/icons/market/warning-circle-fill.svg'), tint: colors.pending },
  bad: { source: require('@/assets/icons/market/x-circle-fill.svg'), tint: colors.danger },
  unknown: { source: require('@/assets/icons/market/question-fill.svg'), tint: colors.textInactive },
};

const SCORE_INFO =
  'Nota de 0 a 100 calculada pela GeckoTerminal a partir da liquidez das pools, do volume de transações, da idade do token, das informações do projeto e da distribuição entre holders.';

function signalsOf(s: TokenSafety, genesisDate: string | null): Signal[] {
  const list: Signal[] = [];
  list.push({
    key: 'honeypot',
    label: 'Honeypot',
    value: s.honeypot === null ? 'Desconhecido' : s.honeypot ? 'Sim' : 'Não',
    status: s.honeypot === null ? 'unknown' : s.honeypot ? 'bad' : 'ok',
    info: 'Um honeypot é um token que pode ser comprado, mas não vendido. “Não” significa que nenhum bloqueio de venda foi detectado.',
  });
  if (s.mintAuthority !== null) {
    list.push({
      key: 'mint',
      label: 'Autoridade de emissão',
      value: s.mintAuthority ? 'Ativa' : 'Revogada',
      status: s.mintAuthority ? 'warn' : 'ok',
      info: 'Indica se alguém ainda pode criar novos tokens. Quando revogada, a oferta não pode ser inflada.',
    });
  }
  if (s.freezeAuthority !== null) {
    list.push({
      key: 'freeze',
      label: 'Autoridade de congelamento',
      value: s.freezeAuthority ? 'Ativa' : 'Revogada',
      status: s.freezeAuthority ? 'warn' : 'ok',
      info: 'Indica se alguém pode congelar tokens nas carteiras dos usuários. O ideal é que esteja revogada.',
    });
  }
  if (s.verified !== null) {
    list.push({
      key: 'verified',
      label: 'Token verificado',
      value: s.verified ? 'Sim' : 'Não',
      status: s.verified ? 'ok' : 'warn',
      info: 'As informações do projeto (site, redes, logo) foram verificadas pela equipe da GeckoTerminal.',
    });
  }
  if (s.top10Share !== null) {
    list.push({
      key: 'top10',
      label: 'Concentração nos 10 maiores',
      value: formatPercent(s.top10Share),
      status: s.top10Share > 80 ? 'bad' : s.top10Share > 50 ? 'warn' : 'ok',
      info: 'Parcela da oferta guardada nas 10 maiores carteiras. Concentração alta aumenta o risco de grandes vendas repentinas.',
    });
  }
  if (s.developerShare !== null) {
    list.push({
      key: 'dev',
      label: 'Participação do criador',
      value: formatPercent(s.developerShare),
      status: s.developerShare >= 20 ? 'bad' : s.developerShare >= 5 ? 'warn' : 'ok',
      info: 'Parcela da oferta mantida pela carteira de quem criou o token.',
    });
  }
  if (s.holders !== null) {
    list.push({
      key: 'holders',
      label: 'Holders',
      value: formatCompactNumber(s.holders),
      status: 'none',
      info: 'Número de carteiras que possuem este token.',
    });
  }
  if (genesisDate) {
    list.push({
      key: 'created',
      label: 'Data de criação',
      value: formatDate(genesisDate),
      status: 'none',
      info: 'Data de lançamento informada pelo projeto à CoinGecko.',
    });
  }
  return list;
}

/** Reference "Safety" tab, fed by GeckoTerminal's contract analysis. */
export function SafetyTab(props: Props) {
  const [explained, setExplained] = useState<{ title: string; info: string } | null>(null);
  const { kind, networkName, safety, loading, error, onRetry, retrying, genesisDate } = props;

  let body;
  if (kind !== 'contract') {
    body = (
      <Text variant="footnote" color="textRowSecondary">
        {kind === 'native'
          ? 'Moeda nativa da própria blockchain: não há contrato de token para analisar.'
          : 'A análise de segurança ainda não está disponível para esta rede.'}
      </Text>
    );
  } else if (loading) {
    body = (
      <View style={styles.rows}>
        {Array.from({ length: 5 }, (_, i) => (
          <SkeletonBlock key={i} width="100%" height={scale(16)} />
        ))}
      </View>
    );
  } else if (!safety) {
    body = <MarketErrorState compact error={error} onRetry={onRetry} retrying={retrying} />;
  } else {
    const signals = signalsOf(safety, genesisDate);
    body =
      signals.length === 0 ? (
        <Text variant="footnote" color="textRowSecondary">
          Sem dados de segurança para este token.
        </Text>
      ) : (
        <View>
          {signals.map((s) => (
            <SignalRow key={s.key} signal={s} onInfo={() => setExplained({ title: s.label, info: s.info })} />
          ))}
        </View>
      );
  }

  const tone = scoreTone(safety?.score ?? null);

  return (
    <DetailCard style={styles.card}>
      <View style={styles.header}>
        <View style={styles.headerTexts}>
          <Text variant="label" color="textStrong" accessibilityRole="header">
            Segurança
          </Text>
          {kind === 'contract' && networkName && (
            <Text variant="caption" color="textRowSecondary">
              Contrato na rede {networkName}
            </Text>
          )}
        </View>
        {tone && safety?.score != null && (
          <PressableScale
            haptic={false}
            pressedScale={0.96}
            onPress={() => setExplained({ title: 'Pontuação de segurança', info: SCORE_INFO })}
            accessibilityLabel={`Pontuação de segurança ${Math.round(safety.score)} de 100. Saiba mais`}
            style={[styles.badge, { backgroundColor: colors[tone.surface] }]}
          >
            <Text variant="caption" color={tone.text}>
              {Math.round(safety.score)}/100
            </Text>
          </PressableScale>
        )}
      </View>

      {body}

      <Sheet visible={!!explained} onClose={() => setExplained(null)} showClose={false} showHandle>
        <View style={styles.sheetTexts}>
          <Text variant="title3" accessibilityRole="header" style={styles.center}>
            {explained?.title}
          </Text>
          <Text variant="footnote" color="textTertiary" style={styles.center}>
            {explained?.info}
          </Text>
        </View>
        <Button title="Entendi" variant="secondary" onPress={() => setExplained(null)} />
      </Sheet>
    </DetailCard>
  );
}

function SignalRow({ signal, onInfo }: { signal: Signal; onInfo: () => void }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={`${signal.label}: ${signal.value}`}>
      <PressableScale
        haptic={false}
        pressedScale={0.97}
        hitSlop={spacing.xs}
        onPress={onInfo}
        accessibilityLabel={`O que é ${signal.label}?`}
        style={styles.rowLeft}
      >
        <Text variant="label" color="textAction" numberOfLines={1} style={styles.shrink}>
          {signal.label}
        </Text>
        <Image source={require('@/assets/icons/market/info.svg')} tintColor={colors.textInactive} style={styles.info} />
      </PressableScale>
      <View style={styles.rowRight}>
        <Text variant="label" color="textStrong">
          {signal.value}
        </Text>
        {signal.status !== 'none' && (
          <Image
            source={STATUS_ICON[signal.status].source}
            tintColor={STATUS_ICON[signal.status].tint}
            style={styles.status}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headerTexts: {
    gap: 2,
    flexShrink: 1,
  },
  badge: {
    height: scale(24),
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderRadius: radius.full,
  },
  rows: {
    gap: spacing.md,
    paddingVertical: spacing.xs,
  },
  row: {
    minHeight: scale(36),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
    flexShrink: 1,
  },
  shrink: {
    flexShrink: 1,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  info: {
    width: scale(14),
    height: scale(14),
  },
  status: {
    width: ICON,
    height: ICON,
  },
  sheetTexts: {
    alignSelf: 'stretch',
    gap: spacing.xs,
  },
  center: {
    textAlign: 'center',
  },
});

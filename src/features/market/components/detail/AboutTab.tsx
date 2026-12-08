import { Image, type ImageSource } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors, CopyIcon, PressableScale, radius, scale, spacing, Text } from '@/design-system';
import { useCopyFeedback } from '@/hooks/useCopyFeedback';

import type { AssetPlatform, CoinLinks, CoinProfile, ContractRef } from '../../api/market';
import { shortAddress } from '../../format';
import { SkeletonBlock } from '../Skeleton';
import { DetailCard, ICON } from './parts';

type Props = {
  profile: CoinProfile | undefined;
  platforms: Map<string, AssetPlatform> | undefined;
};

const DESCRIPTION_LINES = 4;
const CONTRACTS_COLLAPSED = 1;

/** Reference "About" tab: description, contract address(es) and links. */
export function AboutTab({ profile, platforms }: Props) {
  if (!profile) {
    return (
      <View style={styles.container}>
        <SkeletonBlock width="100%" height={scale(120)} />
        <SkeletonBlock width="100%" height={scale(84)} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Description name={profile.name} text={profile.description} />
      <Contracts contracts={profile.contracts} platforms={platforms} />
      <Links links={profile.links} />
    </View>
  );
}

function Description({ name, text }: { name: string; text: string | null }) {
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(false);

  return (
    <DetailCard style={styles.cardGap}>
      <View style={styles.titleBlock}>
        <Text variant="label" color="textStrong" accessibilityRole="header">
          Descrição
        </Text>
        <Text variant="caption" color="textRowSecondary">
          {name}
        </Text>
      </View>
      {text ? (
        <>
          <Text
            variant="footnote"
            color="textAction"
            numberOfLines={expanded ? undefined : DESCRIPTION_LINES}
            onTextLayout={(e) => {
              if (!expanded) setClamped(e.nativeEvent.lines.length >= DESCRIPTION_LINES);
            }}
          >
            {text}
          </Text>
          {(clamped || expanded) && (
            <PressableScale
              haptic={false}
              pressedScale={0.97}
              hitSlop={spacing.xs}
              onPress={() => setExpanded((v) => !v)}
              accessibilityLabel={expanded ? 'Ler menos' : 'Ler mais'}
              style={styles.readMore}
            >
              <Text variant="caption" color="textStrong">
                {expanded ? 'Ler menos' : 'Ler mais'}
              </Text>
            </PressableScale>
          )}
        </>
      ) : (
        <Text variant="footnote" color="textRowSecondary">
          Sem descrição disponível para este token.
        </Text>
      )}
    </DetailCard>
  );
}

function Contracts({
  contracts,
  platforms,
}: {
  contracts: ContractRef[];
  platforms: Map<string, AssetPlatform> | undefined;
}) {
  const [showAll, setShowAll] = useState(false);
  const { copy, isCopied } = useCopyFeedback();
  const visible = showAll ? contracts : contracts.slice(0, CONTRACTS_COLLAPSED);
  const hidden = contracts.length - CONTRACTS_COLLAPSED;

  return (
    <DetailCard style={styles.cardGap}>
      <Text variant="label" color="textStrong" accessibilityRole="header">
        {contracts.length > 1 ? 'Endereços do contrato' : 'Endereço do contrato'}
      </Text>

      {contracts.length === 0 ? (
        <Text variant="footnote" color="textRowSecondary">
          Moeda nativa da própria blockchain — não tem endereço de contrato.
        </Text>
      ) : (
        <View style={styles.contracts}>
          {visible.map((c) => {
            const platform = platforms?.get(c.platformId);
            const network = platform?.name ?? c.platformId;
            return (
              <View key={c.platformId} style={styles.contractRow}>
                <View style={styles.network}>
                  <NetworkLogo uri={platform?.image ?? null} name={network} />
                  <Text variant="caption" color="textAction" numberOfLines={1} style={styles.shrink}>
                    {network}
                  </Text>
                </View>
                <PressableScale
                  haptic={false}
                  pressedScale={0.96}
                  hitSlop={spacing.xs}
                  onPress={() => void copy(c.address, c.platformId)}
                  accessibilityLabel={`Copiar endereço do contrato na rede ${network}`}
                  style={styles.address}
                >
                  <Text variant="caption" color="textRowSecondary">
                    {shortAddress(c.address)}
                  </Text>
                  <CopyIcon
                    copied={isCopied(c.platformId)}
                    size={ICON}
                    source={require('@/assets/icons/copy.svg')}
                  />
                </PressableScale>
              </View>
            );
          })}
          {hidden > 0 && (
            <PressableScale
              haptic={false}
              pressedScale={0.97}
              hitSlop={spacing.xs}
              onPress={() => setShowAll((v) => !v)}
              accessibilityLabel={showAll ? 'Mostrar menos redes' : `Mostrar mais ${hidden} redes`}
              style={styles.readMore}
            >
              <Text variant="caption" color="textStrong">
                {showAll ? 'Mostrar menos' : `+${hidden} ${hidden === 1 ? 'rede' : 'redes'}`}
              </Text>
            </PressableScale>
          )}
        </View>
      )}
    </DetailCard>
  );
}

const LOGO = scale(16);

function NetworkLogo({ uri, name }: { uri: string | null; name: string }) {
  if (!uri) {
    return (
      <View style={[styles.logo, styles.logoFallback]}>
        <Text variant="micro" color="textRowSecondary">
          {name.slice(0, 1).toUpperCase()}
        </Text>
      </View>
    );
  }
  return <Image source={{ uri }} style={styles.logo} cachePolicy="memory-disk" />;
}

const LINKS: { key: keyof CoinLinks; label: string; icon: ImageSource | number }[] = [
  { key: 'website', label: 'Site', icon: require('@/assets/icons/market/globe.svg') },
  { key: 'whitepaper', label: 'Whitepaper', icon: require('@/assets/icons/market/file-text.svg') },
  { key: 'twitter', label: 'X', icon: require('@/assets/icons/market/x-logo.svg') },
  { key: 'discord', label: 'Discord', icon: require('@/assets/icons/market/discord-logo.svg') },
  { key: 'telegram', label: 'Telegram', icon: require('@/assets/icons/market/telegram-logo.svg') },
  { key: 'explorer', label: 'Explorador', icon: require('@/assets/icons/market/cube.svg') },
];

function Links({ links }: { links: CoinLinks }) {
  const available = LINKS.filter((l) => !!links[l.key]);
  if (available.length === 0) return null;

  return (
    <View style={styles.links}>
      <Text variant="label" color="textStrong" accessibilityRole="header">
        Links
      </Text>
      <View style={styles.chips}>
        {available.map((l) => (
          <PressableScale
            key={l.key}
            haptic={false}
            pressedScale={0.96}
            onPress={() => void WebBrowser.openBrowserAsync(links[l.key]!)}
            accessibilityRole="link"
            accessibilityLabel={`Abrir ${l.label}`}
            style={styles.chip}
          >
            <Image source={l.icon} tintColor={colors.textAction} style={styles.chipIcon} />
            <Text variant="caption" color="textStrong">
              {l.label}
            </Text>
          </PressableScale>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
  },
  cardGap: {
    gap: spacing.sm,
  },
  titleBlock: {
    gap: 2,
  },
  readMore: {
    alignSelf: 'flex-start',
  },
  contracts: {
    gap: spacing.sm,
  },
  contractRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  network: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 1,
  },
  shrink: {
    flexShrink: 1,
  },
  address: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  logo: {
    width: LOGO,
    height: LOGO,
    borderRadius: LOGO / 2,
  },
  logoFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceIcon,
  },
  links: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chip: {
    height: scale(32),
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: radius.full,
    borderCurve: 'continuous',
  },
  chipIcon: {
    width: ICON,
    height: ICON,
  },
});

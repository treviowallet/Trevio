import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import {
  colors,
  PressableScale,
  radius,
  scale,
  sizes,
  spacing,
  StepLayout,
  Text,
} from '@/design-system';
import { DEPOSIT_ASSETS, type DepositAsset } from '@/features/deposit/assets';
import { usePurchaseDraft } from '@/features/deposit/store';

/** Figma: "2. O que você quer comprar". */
export default function ChooseAssetScreen() {
  const setAsset = usePurchaseDraft((s) => s.setAsset);

  const choose = (asset: DepositAsset) => {
    setAsset(asset.id);
    router.push({ pathname: '/deposit/amount', params: { asset: asset.id } });
  };

  return (
    <StepLayout
      title="O que você quer comprar?"
      subtitle="Selecione a moeda que deseja comprar usando Pix"
    >
      <View style={styles.list}>
        {DEPOSIT_ASSETS.map((asset) => (
          <PressableScale
            key={asset.id}
            pressedScale={0.98}
            accessibilityLabel={asset.label}
            onPress={() => choose(asset)}
            style={styles.row}
          >
            <View style={styles.rowLeft}>
              <Image source={asset.flag} style={styles.flag} />
              <Text variant="label" color="textTitle">
                {asset.label}
              </Text>
            </View>
            <Image
              source={require('@/assets/icons/deposit/caret-right.svg')}
              style={styles.caret}
            />
          </PressableScale>
        ))}
      </View>
    </StepLayout>
  );
}

const FLAG = scale(24);

const styles = StyleSheet.create({
  list: {
    gap: spacing.sm,
  },
  row: {
    height: sizes.control,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderCurve: 'continuous',
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  flag: {
    width: FLAG,
    height: FLAG,
    borderRadius: FLAG / 2,
  },
  caret: {
    width: scale(14),
    height: scale(14),
  },
});

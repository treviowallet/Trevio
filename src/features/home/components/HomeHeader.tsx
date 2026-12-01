import { Image } from 'expo-image';
import { Text as RNText, StyleSheet, View } from 'react-native';

import { colors, IconButton, PressableScale, scale, spacing, Text } from '@/design-system';
import { CurrencyPill } from '@/features/accounts/components/CurrencyPill';
import type { AccountCurrency } from '@/features/accounts/currencies';

type Props = {
  firstName: string;
  hideBalance: boolean;
  onToggleBalance: () => void;
  onPressProfile: () => void;
  /** Selected currency account (flag pill). */
  currency: AccountCurrency;
  onPressCurrency: () => void;
};

const AVATAR = scale(40);

/** Figma "Greeting Header": avatar + greeting, eye toggle and currency pill. */
export function HomeHeader({
  firstName,
  hideBalance,
  onToggleBalance,
  onPressProfile,
  currency,
  onPressCurrency,
}: Props) {
  return (
    <View style={styles.row}>
      <PressableScale
        accessibilityLabel="Perfil"
        haptic={false}
        pressedScale={0.96}
        onPress={onPressProfile}
        style={styles.profile}
      >
        <View style={styles.avatar}>
          <RNText style={styles.avatarEmoji} allowFontScaling={false}>
            🔮
          </RNText>
        </View>
        <Text variant="label" style={styles.greeting} numberOfLines={1}>
          {firstName ? `Olá, ${firstName}` : 'Olá'}
        </Text>
      </PressableScale>

      <View style={styles.actions}>
        <IconButton
          accessibilityLabel={hideBalance ? 'Mostrar saldo' : 'Ocultar saldo'}
          onPress={onToggleBalance}
        >
          <Image
            source={
              hideBalance
                ? require('@/assets/icons/eye-slash.svg')
                : require('@/assets/icons/home/eye.svg')
            }
            style={styles.eye}
          />
        </IconButton>

        <CurrencyPill currency={currency} onPress={onPressCurrency} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  profile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 1,
  },
  avatar: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceMuted,
  },
  avatarEmoji: {
    fontSize: scale(22),
  },
  greeting: {
    lineHeight: scale(19.2),
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  eye: {
    width: scale(18),
    height: scale(18),
  },
});

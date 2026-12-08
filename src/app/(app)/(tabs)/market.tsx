import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { spacing } from '@/design-system';
import { MarketView } from '@/features/market/components/MarketView';
import { useTabBarHeight } from '@/features/navigation/TabBar';

/** "Mercado" tab: live crypto market data from CoinGecko. */
export default function MarketScreen() {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useTabBarHeight();

  return (
    <MarketView paddingTop={insets.top + spacing.md} paddingBottom={tabBarHeight + spacing.lg} />
  );
}

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { spacing } from '@/design-system';
import { useTabBarHeight } from '@/features/navigation/TabBar';
import { TransactionsView } from '@/features/transactions/components/TransactionsView';

/** "Transações" tab — also where the Home "Ver todas" leads. */
export default function TransactionsScreen() {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useTabBarHeight();

  return (
    <TransactionsView
      paddingTop={insets.top + spacing.md}
      paddingBottom={tabBarHeight + spacing.lg}
    />
  );
}

import { Tabs } from 'expo-router';
import { Easing } from 'react-native';

import { colors } from '@/design-system';
import { TabBar } from '@/features/navigation/TabBar';

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.canvas },
        // Screens cross-fade in step with the tab bar (timing, no spring).
        animation: 'fade',
        transitionSpec: {
          animation: 'timing',
          config: { duration: 240, easing: Easing.out(Easing.cubic) },
        },
      }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="cards" />
      <Tabs.Screen name="transactions" />
      <Tabs.Screen name="spending" />
    </Tabs>
  );
}

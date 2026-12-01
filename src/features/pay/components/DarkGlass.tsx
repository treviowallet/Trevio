import { BlurView } from 'expo-blur';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { SCAN_BUTTON } from './ScanMenu.types';

/** Dark translucent circle for controls over the camera (back, "⋯"). */
export function DarkGlass({ children }: { children: ReactNode }) {
  return (
    <View style={styles.glass}>
      <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  glass: {
    width: SCAN_BUTTON,
    height: SCAN_BUTTON,
    borderRadius: SCAN_BUTTON / 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
});

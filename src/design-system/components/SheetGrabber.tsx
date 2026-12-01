import { StyleSheet, View } from 'react-native';

import { colors, scale } from '../tokens';

/** The small gray bar at the top of a sheet (36×4) — shared by every sheet. */
export function SheetGrabber() {
  return <View style={styles.grabber} />;
}

const styles = StyleSheet.create({
  grabber: {
    width: scale(36),
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.grabber,
  },
});

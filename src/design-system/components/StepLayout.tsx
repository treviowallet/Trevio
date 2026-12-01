import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, scale, screenGutter, sizes, spacing } from '../tokens';
import { BackButton } from './BackButton';
import { PressableScale } from './PressableScale';
import { ProgressBar } from './ProgressBar';
import { Text } from './Text';

/** Figma: content starts at 72pt on a 44pt-inset device. */
const TOP_OFFSET = scale(28);
const MIN_BOTTOM = scale(32);
/** Gap between the footer button and the top of the keyboard. */
const KEYBOARD_GAP = spacing.md;

export type StepLayoutProps = {
  title: string;
  subtitle?: ReactNode;
  /** 0 … 1; omit to hide the progress bar. */
  progress?: number;
  /** Optional text action on the right of the header (e.g. "Pular"). */
  headerAction?: { label: string; onPress: () => void };
  children: ReactNode;
  /** Pinned to the bottom; rises with the keyboard. */
  footer?: ReactNode;
  /**
   * Footer spans the full screen width and handles its own bottom inset
   * (e.g. the in-app number pad). It does not follow the system keyboard.
   */
  fullBleedFooter?: boolean;
  /** Overrides the back button (default: router.back()). */
  onBack?: () => void;
  /**
   * Long content (review screens): the title and content scroll when they
   * don't fit, while the back button and the footer stay put.
   */
  scrollable?: boolean;
};

/**
 * Shared scaffold for every sign-up step: back button, optional progress,
 * title + subtitle, content and a bottom action that sits above the keyboard.
 *
 * The footer uses KeyboardStickyView, which follows the keyboard frame by
 * frame and reads its current height on mount — so when a new step opens with
 * the keyboard already up, the button starts in place instead of jumping.
 */
export function StepLayout({
  title,
  subtitle,
  progress,
  headerAction,
  children,
  footer,
  fullBleedFooter,
  onBack,
  scrollable,
}: StepLayoutProps) {
  const insets = useSafeAreaInsets();
  const bottomPadding = fullBleedFooter ? 0 : Math.max(insets.bottom, MIN_BOTTOM);

  const section = (
    <>
      <View style={styles.intro}>
        <Text variant="title2" accessibilityRole="header">
          {title}
        </Text>
        {typeof subtitle === 'string' ? (
          <Text variant="body" color="textTertiary">
            {subtitle}
          </Text>
        ) : (
          subtitle
        )}
      </View>
      {children}
    </>
  );

  return (
    <View
      style={[
        styles.screen,
        { paddingTop: insets.top + TOP_OFFSET, paddingBottom: bottomPadding },
      ]}
    >
      <View style={[styles.content, scrollable && styles.contentFill]}>
        <View style={styles.header}>
          <BackButton onPress={onBack} />
          {headerAction && (
            <PressableScale
              haptic={false}
              accessibilityLabel={headerAction.label}
              hitSlop={(sizes.minHitTarget - sizes.icon) / 2}
              onPress={headerAction.onPress}
            >
              <Text variant="body" color="textTertiary">
                {headerAction.label}
              </Text>
            </PressableScale>
          )}
        </View>

        {progress !== undefined && (
          <ProgressBar progress={progress} accessibilityLabel="Progresso do cadastro" />
        )}

        {scrollable ? (
          <ScrollView
            style={styles.scroller}
            contentContainerStyle={[styles.section, styles.scrollContent]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {section}
          </ScrollView>
        ) : (
          <View style={styles.section}>{section}</View>
        )}
      </View>

      {footer &&
        (fullBleedFooter ? (
          <View style={styles.fullBleed}>{footer}</View>
        ) : (
          // Open: lift the footer by the keyboard height, minus the bottom
          // padding it already has, plus a small gap above the keyboard.
          <KeyboardStickyView offset={{ opened: bottomPadding - KEYBOARD_GAP }}>
            {footer}
          </KeyboardStickyView>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'space-between',
    paddingHorizontal: screenGutter,
  },
  content: {
    gap: spacing.lg,
  },
  /** Scrollable: the content takes the space above the footer. */
  contentFill: {
    flex: 1,
    marginBottom: spacing.md,
  },
  scroller: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  section: {
    gap: spacing.xl,
  },
  intro: {
    gap: spacing.xs,
  },
  fullBleed: {
    marginHorizontal: -screenGutter,
  },
});

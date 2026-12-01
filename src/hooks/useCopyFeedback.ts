import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';

import { toast } from '@/design-system';

/** How long the button stays green with the check before going back. */
export const COPIED_MS = 1600;

/**
 * Copies text and remembers which item was just copied, for a moment, so the
 * button that did it can turn green with a check. `key` tells apart several
 * copy buttons on one screen (e.g. EndToEnd ID and hash).
 */
export function useCopyFeedback() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async (value: string, key = 'default') => {
    await Clipboard.setStringAsync(value);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    toast.success('Copiado');
    setCopiedKey(key);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopiedKey(null), COPIED_MS);
  };

  return {
    copy,
    /** True while the item with this key shows its "copied" state. */
    isCopied: (key = 'default') => copiedKey === key,
  };
}

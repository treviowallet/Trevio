import { scale } from '@/design-system';

export type ScanMenuProps = {
  torchOn: boolean;
  onHelp: () => void;
  onScanPhoto: () => void;
  onToggleTorch: () => void;
};

/** Round controls on the camera card (back, "⋯"). */
export const SCAN_BUTTON = scale(44);

import { Button, Host, Image, Menu } from '@expo/ui/swift-ui';
import { frame } from '@expo/ui/swift-ui/modifiers';

import { DarkGlass } from './DarkGlass';
import type { ScanMenuProps } from './ScanMenu.types';
import { SCAN_BUTTON } from './ScanMenu.types';

/**
 * "⋯" on the camera card: the native iOS menu (system glass, haptics and
 * positioning), like the reference.
 */
export function ScanMenu({ torchOn, onHelp, onScanPhoto, onToggleTorch }: ScanMenuProps) {
  return (
    <DarkGlass>
      <Host style={{ width: SCAN_BUTTON, height: SCAN_BUTTON }}>
        <Menu
          label={
            <Image
              systemName="ellipsis"
              size={17}
              color="white"
              modifiers={[frame({ width: SCAN_BUTTON, height: SCAN_BUTTON })]}
            />
          }
        >
          <Button label="O que posso escanear?" systemImage="info.circle.fill" onPress={onHelp} />
          <Button label="Escanear de uma foto" systemImage="photo" onPress={onScanPhoto} />
          <Button
            label={torchOn ? 'Desligar lanterna' : 'Lanterna'}
            systemImage={torchOn ? 'flashlight.off.fill' : 'flashlight.on.fill'}
            onPress={onToggleTorch}
          />
        </Menu>
      </Host>
    </DarkGlass>
  );
}

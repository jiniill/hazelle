import { MoreHorizontal, type LucideIcon } from 'lucide-react';
import { useContext, useEffect, type ReactNode, type RefObject } from 'react';
import { IconButton } from '../controls/IconButton';
import { MenuSlot } from './menuSlot';
import { Menu, useMenuHandle, type MenuHandle } from './Menu';

// Use whole-item actions here. dot marks pending attention; handle supports a second opener;
// place chooses the roomier story side for message tools. sign: its button's, ⋯ unless the menu leads what it is of.
export function MoreMenu({ ref, of, dot, handle, kind, size, sign = MoreHorizontal, place = 'below-end', children }: { ref?: RefObject<HTMLButtonElement | null>; of: string; dot?: boolean; handle?: MenuHandle; kind?: 'menu' | 'dialog'; size?: 'md' | 'form'; sign?: LucideIcon; place?: 'below-end' | 'end' | 'above-end' | 'above-start'; children: ReactNode }) {
  const own = useMenuHandle();
  const menu = handle ?? own;
  const slot = useContext(MenuSlot);
  useEffect(() => {
    if (!slot) return;
    slot.current = menu;
    return () => {
      slot.current = null;
    };
  }, [slot, menu]);
  const label = `${of} 메뉴`;
  return (
    <Menu
      kind={kind}
      size={size}
      place={place}
      label={label}
      handle={menu}
      trigger={(opener) => {
        const buttonRef = (button: HTMLButtonElement | null) => {
          opener.ref.current = button;
          if (ref) ref.current = button;
        };
        return <IconButton icon={sign} label={label} size="sm" dot={dot} {...opener} ref={buttonRef} />;
      }}
    >
      {children}
    </Menu>
  );
}

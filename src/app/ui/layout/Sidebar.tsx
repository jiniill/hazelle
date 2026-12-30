import { PanelLeft, X } from 'lucide-react';
import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { IconButton } from '../controls/IconButton';
import { Brand } from '../foundation/Brand';
import { classNames } from '../foundation/classNames';
import { Divider } from '../foundation/Divider';
import { Press } from '../foundation/Press';
import { usePart, useShape, type Shapes } from '../foundation/theme';
import styles from './Sidebar.module.css';

type Props = {
  page?: boolean;
  actions: ReactNode;
  children: ReactNode;
  // Beside the brand, so only a page shows it.
  corner?: ReactNode;
};

// As a page it is the page, in the page's colours; beside the rail it is the frame's side (a theme's part).
export function Sidebar({ page = false, actions, children, corner }: Props) {
  const side = usePart('side');
  return (
    <aside {...(page ? undefined : side)} className={page ? `${styles.sidebar} ${styles.page}` : styles.sidebar} aria-label="캐릭터 목록">
      {/* Beside the rail, whose mark is the brand, the panel starts with its own rows. */}
      {page && (
        <div className={styles.head}>
          <Brand />
          {corner}
        </div>
      )}
      <div className={styles.actions}>{actions}</div>
      <div className={styles.list}>{children}</div>
    </aside>
  );
}

// seek: changes with the current row, which then comes into view: on opening, on going back, when a search gives way to the list.
export function LayerSidebar({ title, onClose, search, seek, children }: { title: string; onClose: () => void; search?: ReactNode; seek?: string; children: ReactNode }) {
  const list = useRef<HTMLElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [seek]);
  return (
    <aside className={styles.sidebar} aria-label={title}>
      <div className={styles.head}>
        <h2 className={styles.title}>{title}</h2>
        <IconButton icon={X} label={`${title} 닫기`} size="sm" onClick={onClose} />
      </div>
      {search}
      <nav ref={list} className={styles.list} aria-label={title}>
        {children}
      </nav>
    </aside>
  );
}

type RailProps = {
  // Only while there is a panel beside the rail to fold.
  fold?: { open: boolean; dot?: string; onToggle: () => void };
  // What acts on the library, above the faces; places: the ways to other parts of the app, pinned under them.
  actions: ReactNode;
  places: ReactNode;
  children: ReactNode;
};

const RAIL_SHAPE: Record<Shapes['rail'], string | undefined> = { icons: undefined, servers: styles.servers, labels: styles.labels };

// Keep fold last so actions never move; split bottom places into two groups (user, 2026-10-20).
// Brand mark is not home navigation: use the rail's action button (user, 2026-10-12).
// icons: the actions over the faces. servers: the faces lead, round, the open one marked at the rail's edge, and the
// actions stand under them, over the places. labels: icons' order on a slimmer rail, each action and place with its
// name under its icon (IconButton rail), the faces as they are.
export function Rail({ fold, actions, places, children }: RailProps) {
  const shape = useShape('rail');
  const side = usePart('side');
  const acts = (
    <>
      {actions}
      {fold && <IconButton icon={PanelLeft} dot={fold.dot} label={fold.open ? '접기' : '펼치기'} rail onClick={fold.onToggle} />}
    </>
  );
  const faces = <div className={styles.railList}>{children}</div>;
  return (
    <aside {...side} className={classNames(styles.rail, RAIL_SHAPE[shape])} aria-label="캐릭터 바로가기">
      <div className={styles.mark}>
        <Brand variant="mark" />
      </div>
      {shape === 'servers' ? (
        <>
          <Divider variant="rail" />
          {faces}
          <Divider variant="rail" />
          {acts}
        </>
      ) : (
        <>
          {acts}
          <Divider variant="rail" />
          {faces}
          <Divider variant="rail" />
        </>
      )}
      <div className={styles.railPlaces}>{places}</div>
    </aside>
  );
}

// href: where the face goes, which makes it a link (Press).
type FaceButtonProps = { label: string; current?: boolean; unread?: boolean; activity?: string; href?: string; onClick: (event: MouseEvent<HTMLElement>) => void; children: ReactNode };

export function FaceButton({ label, current = false, unread, activity, href, onClick, children }: FaceButtonProps) {
  const status = unread ? '새 응답' : activity;
  const name = status ? `${label}, ${status}` : label;
  return (
    <Press href={href} className={current ? `${styles.faceButton} ${styles.current}` : styles.faceButton} aria-label={name} title={name} aria-current={current || undefined} onClick={onClick}>
      {children}
      {status && <span className={classNames(styles.dot, !unread && styles.busy)} />}
    </Press>
  );
}

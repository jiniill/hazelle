import { TriangleAlert, X, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { LiveMark } from '../feedback/LiveMark';
import { Divider } from '../foundation/Divider';
import { Icon } from '../foundation/Icon';
import { Button } from './Button';
import { IconButton } from './IconButton';
import styles from './PlayerCapsule.module.css';

type Act = { label: string; onClick: () => void };
type IconAct = Act & { icon: LucideIcon };

// face, words: what is read, which go brings into view; the words give way on a narrow composer, as does the making
// note before its time. rate: the speed's chip and what it opens. No length is drawn: it is unknown until the last
// stretch is made.
type Sounding = { face: ReactNode; words: string; go: Act; stop: IconAct; rate: ReactNode } & (
  | { state: 'making'; note: string; time: string }
  | { state: 'playing' | 'paused'; time: string; toggle: IconAct }
);
type Failed = { state: 'failed'; words: string; retry: Act; close: Act };

// A reading's player, as a composer tool: what is read, how far it has come and its controls; failed, why in short
// words and what to do about it.
export function PlayerCapsule(props: Sounding | Failed) {
  if (props.state === 'failed') {
    return (
      <div className={styles.slot}>
        <div className={`${styles.capsule} ${styles.failed}`} role="alert">
          <span className={styles.warn}>
            <Icon icon={TriangleAlert} size="sm" />
          </span>
          <span className={styles.said}>{props.words}</span>
          <Button variant="link" size="xs" onClick={props.retry.onClick}>
            {props.retry.label}
          </Button>
          <IconButton icon={X} size="xs" label={props.close.label} onClick={props.close.onClick} />
        </div>
      </div>
    );
  }
  const { face, words, go, stop, rate } = props;
  return (
    <div className={styles.slot}>
      <div className={styles.capsule}>
        <button type="button" className={styles.who} title={go.label} aria-label={`${go.label}: ${words}`} onClick={go.onClick}>
          {face}
          <span className={styles.words}>{words}</span>
        </button>
        <Divider variant="tools" />
        <span className={props.state === 'making' ? `${styles.state} ${styles.waiting}` : styles.state}>
          {props.state === 'making' ? <span className={styles.spinner} aria-hidden /> : <LiveMark still={props.state === 'paused'} />}
          {props.state === 'making' && <span className={styles.lead}>{`${props.note} · `}</span>}
          {props.time}
        </span>
        {props.state !== 'making' && <IconButton icon={props.toggle.icon} size="xs" label={props.toggle.label} onClick={props.toggle.onClick} />}
        <IconButton icon={stop.icon} size="xs" label={stop.label} onClick={stop.onClick} />
        {rate}
      </div>
    </div>
  );
}

import { TriangleAlert, X } from 'lucide-react';
import { createContext, useContext, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { Button } from '../controls/Button';
import { IconButton } from '../controls/IconButton';
import { Avatar } from '../foundation/Avatar';
import { Icon } from '../foundation/Icon';
import { formatKeys, type Chord } from '../foundation/keys';
import styles from './Toast.module.css';
import { classNames } from '../foundation/classNames';

export type ToastAction = { label: string; onClick: () => void; keys?: readonly Chord[] };
// Words and how many times they were said in a row.
export type ToastWord = { message: string; times: number };
type From = { name: string; face: string | null };

// Whether the notice stands where a second line would cover what is pressed there, over the chat's composer
// (ToastStack): one there keeps to a line until it is opened.
export const Tight = createContext(false);

// The earlier words a speaker's notice shows over its line while a mouse rests on it; the ones before those are counted.
const PEEKED = 2;

type Props = {
  message: string;
  detail?: string;
  tone: 'plain' | 'warn';
  // One that holds until it is closed: on the tinted surface, so it is told from the ones time takes away.
  must?: boolean;
  action?: ToastAction;
  // How many times it was said while it was up.
  times?: number;
  // Someone's words, and the ones they said before these while the notice was up, oldest first: one line of the newest
  // with their count, the two before it shown while a mouse rests on the notice, all of them in order once opened.
  from?: From;
  before?: ToastWord[];
  // What 펼치기 opened stays: onKeep tells that its time must not take it away.
  onKeep?: () => void;
  // The × that puts it away: on the notice's corner while a pointer is on it, so the notice keeps its size, and in the
  // head of one opened to stay. On a phone the others are slid away (ToastStack).
  onClose?: () => void;
  // How long it stays, in ms, 0 for one no time takes away: a notice with an action draws it as a shrinking line, which
  // stops while paused.
  life: number;
  paused: boolean;
};

export function Toast({ message, detail, tone, must = false, action, times = 1, from, before = [], onKeep, onClose, life, paused }: Props) {
  const tight = useContext(Tight);
  const [open, setOpen] = useState(false);
  const close = onClose && <IconButton icon={X} size="sm" label="닫기" onClick={onClose} />;
  const mark = tone === 'warn' && (
    <span className={styles.mark}>
      <Icon icon={TriangleAlert} size="sm" />
    </span>
  );
  const act = action && (
    <Button variant="ghost" size="sm" label={action.keys && `${action.label} · ${formatKeys(action.keys)}`} onClick={action.onClick}>
      {action.label}
    </Button>
  );
  const see = (
    <Button variant="ghost" size="sm" expanded={false} onClick={() => (setOpen(true), onKeep?.())}>
      펼치기
    </Button>
  );
  const words = { message, times, mark, action: act };
  return (
    <div
      className={classNames(styles.toast, paused && styles.paused, open && styles.kept, must && styles.must)}
      role={tone === 'warn' ? 'alert' : 'status'}
      style={{ '--life': `${life}ms` } as CSSProperties}
    >
      <div className={styles.card}>
        {!from ? (
          <Told {...words} detail={detail} folded={tight && !open} see={see} close={open && close} />
        ) : open ? (
          <Opened {...words} from={from} before={before} close={close} />
        ) : (
          <Said {...words} from={from} before={before} see={see} />
        )}
        {action && life > 0 && <div className={styles.time} />}
      </div>
      {close && !open && <span className={styles.corner}>{close}</span>}
    </div>
  );
}

type Words = { message: string; times: number; mark: ReactNode; action: ReactNode };

const again = (times: number) => times > 1 && <span className={styles.times}>×{times}</span>;

// Whether one line cut the text short. Measured as the text is set: a speaker's notice takes new words while it is up.
function useCut(text: string): [RefObject<HTMLSpanElement | null>, boolean] {
  const ref = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => setCut(text.includes('\n') || ref.current!.scrollWidth > ref.current!.clientWidth), [text]);
  return [ref, cut];
}

// The app's own words. folded: its detail under the line, and a message past one line, show only while a mouse rests on
// the notice, and 펼치기 opens them to stay.
function Told({ message, times, mark, action, detail, folded, see, close }: Words & { detail?: string; folded: boolean; see: ReactNode; close: ReactNode }) {
  const [ref, cut] = useCut(message);
  const more = folded && (detail !== undefined || cut);
  const under = detail && <div className={styles.detail}>{detail}</div>;
  return (
    <div className={styles.row}>
      {mark}
      <div className={styles.text}>
        <div className={styles.told}>
          <span ref={ref} className={classNames(folded && styles.cut)}>
            {message}
          </span>
          {again(times)}
        </div>
        {folded ? under && <Fold>{under}</Fold> : under}
      </div>
      {(more || action) && (
        <span className={styles.action}>
          {more && see}
          {action}
        </span>
      )}
      {close}
    </div>
  );
}

// Someone's words on one line, cut where they run past it, over it the ones said just before: 펼치기 opens them all.
function Said({ from, message, times, mark, action, before, see }: Words & { from: From; before: ToastWord[]; see: ReactNode }) {
  const [ref, cut] = useCut(message);
  const earlier = before.slice(-PEEKED);
  const more = cut || before.length > 0;
  return (
    <>
      {before.length > 0 && (
        <Fold>
          <div className={styles.peek}>
            {before.length > earlier.length && <div className={styles.more}>{`이전 알림이 ${before.length - earlier.length}개 더 있어요`}</div>}
            {earlier.map((word, index) => (
              <div key={index} className={styles.earlier}>
                {word.message}
                {again(word.times)}
              </div>
            ))}
          </div>
        </Fold>
      )}
      <div className={styles.row}>
        <Avatar face={from.name} image={from.face} size="sm" />
        <span className={styles.line}>
          <span className={styles.name}>{from.name}</span>
          {before.length > 0 && <span className={styles.count}>{before.length + 1}</span>}
          {mark}
          {again(times)}
          <span ref={ref} className={styles.words}>
            {message}
          </span>
        </span>
        {(more || action) && (
          <span className={styles.action}>
            {more && see}
            {action}
          </span>
        )}
      </div>
    </>
  );
}

// Someone's words opened to stay: all of them in the order said, the newest last and in sight.
function Opened({ from, message, times, mark, action, before, close }: Words & { from: From; before: ToastWord[]; close: ReactNode }) {
  const whole = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = whole.current!;
    box.scrollTop = (box.lastElementChild as HTMLElement).offsetTop - box.offsetTop;
  }, [before.length]);
  return (
    <>
      <div className={styles.row}>
        <Avatar face={from.name} image={from.face} size="sm" />
        <span className={styles.name}>{from.name}</span>
        {before.length > 0 && <span className={styles.count}>{before.length + 1}</span>}
        {mark}
        {action}
        {close}
      </div>
      <div ref={whole} className={styles.whole}>
        {[...before, { message, times }].map((word, index) => (
          <div key={index} className={styles.word}>
            {word.message}
            {again(word.times)}
          </div>
        ))}
      </div>
    </>
  );
}

function Fold({ children }: { children: ReactNode }) {
  return (
    <div className={styles.fold}>
      <div className={styles.foldBody}>{children}</div>
    </div>
  );
}

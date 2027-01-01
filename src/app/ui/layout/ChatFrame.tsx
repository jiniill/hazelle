import { ChevronDown, ChevronLeft, ChevronRight, Hash } from 'lucide-react';
import { createContext, Fragment, useContext, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref, type RefObject } from 'react';
import { IconButton } from '../controls/IconButton';
import { faceStyle, FONTS } from '../foundation/fonts';
import { Icon } from '../foundation/Icon';
import { schemeAttributes, type Scheme } from '../foundation/scheme';
import { ThemeContext, usePart, useShape, type Reading, type Shapes, type Spacing, type Width } from '../foundation/theme';
import { usePanelsBeside, useShortWide } from '../foundation/media';
import type { MenuOpener } from '../overlays/Menu';
import { useReadingRail } from '../story/readingRail';
import styles from './ChatFrame.module.css';
import { tokenPx } from '../foundation/tokenPx';

const LEADING: Record<Spacing, string> = { narrow: styles.leadingNarrow, normal: styles.leadingNormal, wide: styles.leadingWide, widest: styles.leadingWidest };
const WIDTH: Record<Width, string> = { narrow: styles.widthNarrow, normal: styles.widthNormal, wide: styles.widthWide, widest: styles.widthWidest, full: styles.widthFull };

// The reading settings on the element a story sits in: the chat's column, or an exported log (LogExport).
export const readingScope = ({ font, size, leading, width }: Reading) => ({ className: `${styles[FONTS[font].kind]} ${LEADING[leading]} ${WIDTH[width]}`, style: { ...faceStyle(font), '--reading-size': `${size}px` } as CSSProperties });

// Which side of the story the stage stands on.
export type StageSide = 'right' | 'left';

// Inline illustrations move onto the stage only when it is at least half text width; portrait-only stages do not qualify.
const MarginRoom = createContext<StageSide | false>(false);
export const useMarginRoom = () => useContext(MarginRoom);

// The composer's settled height, read by the pictures in the story alone (StoryPicture): set on the column, each line
// the composer grows would restyle every element of every story.
export const FooterSpace = createContext(0);

// A header with no room for its choices, whose names the title says and opens instead (ChatTitle's setup).
const NarrowHeader = createContext(false);
export const useNarrowHeader = () => useContext(NarrowHeader);

type Props = {
  back?: { label: string; dot?: string; onClick: () => void };
  title: ReactNode;
  search?: ReactNode;
  choices?: ReactNode;
  actions: ReactNode;
  children: ReactNode;
  above: ReactNode;
  footer: ReactNode;
  // The composer with its cards, which the toasts stand above.
  dockRef: Ref<HTMLDivElement>;
  panel?: ReactNode;
  // A second panel kept open right of panel, drawn only where both stand beside the page: covering it, each would
  // close the other.
  beside?: ReactNode;
  peek?: ReactNode;
  // Lies under the whole column, the header, story and composer over it: a bot's background (StoryBackdrop).
  backdrop?: ReactNode;
  // Stands in the story's right gutter, from under the header down to the composer, at the gutter's foot.
  edge?: ReactNode;
  // Stays at the story's top while it scrolls, under the header while that shows: a 상태창 pinned there.
  pinned?: ReactNode;
  reading: Reading;
  // A look of the column's own, header, story, composer and backdrop, over the document's; the panels keep the page's.
  scheme?: Scheme;
  hideHeader: boolean;
  // A long message shows how far it is read on a rail before its words (readingRail.ts).
  readingRail: boolean;
  // Reserve stage space before the first illustration lands, not after it shifts the text.
  stage: boolean;
  side: StageSide;
  // The character's picture, standing on the stage where no 삽화 do.
  portrait?: string;
  // A character's own look for the lines that are only a picture, over the defaults in tokens.css.
  // wideFill false holds a picture wider than tall to widest too.
  pictures?: { fold?: false; peek?: number; widest?: number; wideFill?: boolean };
  compact: boolean;
  scrollRef: RefObject<HTMLDivElement | null>;
  onScroll: () => void;
};

export function ChatFrame({ back, title, search, choices, actions, children, above, footer, dockRef, panel, beside, peek, backdrop, edge, pinned, reading, scheme, hideHeader, readingRail, stage, side, portrait, pictures, compact, scrollRef, onScroll }: Props) {
  const scope = readingScope(reading);
  const theme = useContext(ThemeContext);
  // A theme's colours for a chat's column go over the scheme the chat is drawn in, a character's look or the app's.
  const own = usePart('room', scheme);
  const pairs = usePanelsBeside();
  // A phone on its side leaves the story too little height to keep the header over it.
  const hides = useShortWide() || hideHeader;
  const [shown, setShown] = useState(true);
  const lastTop = useRef(0);
  const columnRef = useRef<HTMLElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef<HTMLDivElement>(null);
  const pins = !!pinned;
  // Reserve the fully expanded composer height so folding cannot shift the story/scroll position.
  // Skip transitions only, not animations such as spinners.
  const [space, setSpace] = useState(0);
  const [scrollbar, setScrollbar] = useState(0);
  const contentRef = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ stage: 0, lead: 0, text: 0, page: 0, story: 0, narrow: false });
  const staged = (stage || !!portrait) && room.stage >= room.text / 2;
  // lead is the gap on the stage's far side, so a stage on the left stands in the story's lead.
  const storyLead = side === 'right' ? room.lead : room.page - room.story - room.lead;
  const widest = pictures?.widest && `${pictures.widest}%`;
  useReadingRail(scrollRef, footerRef, readingRail);

  useLayoutEffect(() => {
    const element = footerRef.current!;
    const measure = () => {
      // Follow the fold's measured height before paint, outside React, without rendering every animation frame.
      columnRef.current!.style.setProperty('--footer-height', `${element.offsetHeight}px`);
      if (element.classList.contains(styles.compact)) return;
      if (element.getAnimations({ subtree: true }).some((animation) => animation instanceof CSSTransition)) return;
      setSpace(element.offsetHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener('transitionend', measure);
    element.addEventListener('transitioncancel', measure);
    return () => {
      observer.disconnect();
      element.removeEventListener('transitionend', measure);
      element.removeEventListener('transitioncancel', measure);
    };
  }, []);

  // What is pinned stands in the story's flow at its top, so the story is moved by as much as it grew or shrank: what
  // is being read stays where it is, and the header takes it for no move of the reader's. Its height is also what a
  // message sought stops under.
  useLayoutEffect(() => {
    const column = columnRef.current!;
    const scroll = scrollRef.current!;
    const element = pinnedRef.current;
    if (!element) return;
    let height = 0;
    const move = (by: number) => {
      if (!by) return;
      scroll.scrollTop += by;
      lastTop.current = scroll.scrollTop;
    };
    const measure = () => {
      const next = element.offsetHeight;
      move(next - height);
      height = next;
      column.style.setProperty('--pinned-height', `${next}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      move(-height);
      column.style.removeProperty('--pinned-height');
    };
  }, [pins, scrollRef]);

  useLayoutEffect(() => {
    const element = scrollRef.current!;
    const content = contentRef.current!;
    const measure = () => {
      setScrollbar(element.offsetWidth - element.clientWidth);
      // Center story + stage when space allows; otherwise preserve the minimum lead and room for the gap/SidePeek tab.
      // Cap stage width at story width and keep left/right layouts symmetric.
      const style = getComputedStyle(content);
      const least = tokenPx('--read-stage-least', content);
      const stage = Math.max(0, Math.min(content.offsetWidth, element.clientWidth - content.offsetWidth - least - tokenPx('--space-16', content) - tokenPx('--peek-tab-width', content)));
      const lead = Math.max(least, (element.clientWidth - content.offsetWidth - stage) / 2);
      setRoom({ stage, lead, text: content.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), page: element.clientWidth, story: content.offsetWidth, narrow: element.offsetWidth < tokenPx('--chat-header-inline-min', content) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(content);
    return () => observer.disconnect();
  }, [scrollRef]);

  // A move that ends at the story's end is the view following it (the story shrank as its font loaded, a reply
  // grew), not the reader going up.
  // A null ref: React has let go of the frame, and a scroll queued before that still lands.
  function scrolled() {
    const element = scrollRef.current;
    if (!element) return;
    const top = element.scrollTop;
    const end = element.scrollHeight - top - element.clientHeight < 1;
    if (top !== lastTop.current) setShown(top === 0 || (top < lastTop.current && !end));
    lastTop.current = top;
    onScroll();
  }

  return (
    <div className={styles.frame}>
      <main
        ref={columnRef}
        {...(own ?? (scheme && schemeAttributes(scheme, theme)))}
        className={`${styles.column} ${scope.className} ${staged ? styles.staged : ''} ${backdrop ? styles.backdropped : ''}`}
        style={
          {
            ...scope.style,
            '--footer-space': `${space}px`,
            '--story-scrollbar': `${scrollbar}px`,
            '--story-margin': `${room.stage}px`,
            '--story-stage-lead': `${storyLead}px`,
            '--story-stage-at': `${side === 'right' ? storyLead + room.story : storyLead - room.stage}px`,
            '--story-picture-peek': pictures?.fold === false ? 'none' : pictures?.peek && `${pictures.peek}vh`,
            '--story-picture-widest': widest,
            '--story-picture-wide': pictures?.wideFill === false ? widest : undefined,
          } as CSSProperties
        }
      >
        {backdrop && <div className={styles.backdrop}>{backdrop}</div>}
        <div className={`${styles.top} ${shown || !hides ? styles.shown : ''}`}>
          <ChatBar narrow={room.narrow} back={back} title={title} choices={choices} search={search} actions={actions} />
        </div>
        <div className={styles.scroll} ref={scrollRef} onScroll={scrolled}>
          <div ref={contentRef} className={styles.content}>
            {pins && (
              <div ref={pinnedRef} className={styles.pinned}>
                {pinned}
              </div>
            )}
            <FooterSpace.Provider value={space}>
              <MarginRoom.Provider value={staged && stage && side}>{children}</MarginRoom.Provider>
            </FooterSpace.Provider>
          </div>
        </div>
        {staged && !stage && (
          <div className={styles.portrait}>
            <img src={portrait} alt="" />
          </div>
        )}
        {peek}
        <div className={styles.edge}>
          <div className={styles.gutter}>{edge}</div>
        </div>
        <div ref={footerRef} className={`${styles.footer} ${compact ? styles.compact : ''}`}>
          <div className={styles.above}>{above}</div>
          <div ref={dockRef} className={styles.dock}>{footer}</div>
        </div>
      </main>
      {panel}
      {pairs && beside}
    </div>
  );
}

export function ChatBar({ narrow, back, title, choices, actions, search }: Pick<Props, 'back' | 'title' | 'choices' | 'actions' | 'search'> & { narrow: boolean }) {
  const alone = narrow && !!search;
  return (
    <header className={styles.header}>
      <NarrowHeader value={narrow}>
        {!alone && back && <IconButton icon={ChevronLeft} label={back.label} dot={back.dot} onClick={back.onClick} />}
        <div className={styles.title}>{search || title}</div>
        {/* Mounted while narrow too: the title and a failed reply open the model menu by its handle. */}
        {choices && <div className={narrow ? styles.hiddenChoices : styles.choices}>{choices}</div>}
        {!alone && <div className={styles.actions}>{actions}</div>}
      </NarrowHeader>
    </header>
  );
}

type TitleProps = {
  name: string;
  description?: string;
  // What the chat talks with, said on the quiet line and opened by a press on the words while the header is narrow,
  // where its choices do not stand. The face opens the character there.
  setup?: { names: string[]; opener: MenuOpener };
  face?: ReactNode;
  expanded?: boolean;
  onClick?: () => void;
  onRename?: () => void;
};

const titlePart = (className: string, content: ReactNode, onPress: (() => void) | undefined, expanded?: boolean) =>
  onPress ? (
    <button type="button" className={`${className} ${styles.press}`} aria-expanded={expanded} onClick={onPress}>
      {content}
    </button>
  ) : (
    <span className={className}>{content}</span>
  );

const chevronOf = (onClick: TitleProps['onClick']) => onClick && <ChevronRight className={styles.chevron} size={16} aria-hidden />;

// With no chat name, topic and bare have nothing to lead with.
const TITLES: Record<Shapes['header'], (props: TitleProps) => ReactNode> = {
  plain: ({ name, description, face, expanded, onClick, onRename }) => (
    <>
      {titlePart(
        styles.who,
        <>
          {face}
          <span className={styles.name}>{name}</span>
          {chevronOf(onClick)}
        </>,
        onClick,
        expanded,
      )}
      {description && titlePart(face ? `${styles.sub} ${styles.beside}` : styles.sub, description, onRename)}
    </>
  ),
  topic: ({ name, description, expanded, onClick, onRename }) => (
    <>
      {titlePart(
        styles.who,
        <>
          <span className={styles.hash}>
            <Icon icon={Hash} size="sm" />
          </span>
          <span className={styles.name}>{description}</span>
        </>,
        onRename,
      )}
      <span className={styles.split} />
      {titlePart(
        styles.after,
        <>
          <span className={styles.name}>{name}</span>
          {chevronOf(onClick)}
        </>,
        onClick,
        expanded,
      )}
    </>
  ),
  bare: ({ name, description, expanded, onClick, onRename }) => (
    <>
      {titlePart(styles.who, <span className={styles.name}>{description}</span>, onRename)}
      {onClick && (
        <button type="button" className={`${styles.open} ${styles.press}`} aria-label={name} title={name} aria-expanded={expanded} onClick={onClick}>
          <ChevronRight size={16} aria-hidden />
        </button>
      )}
    </>
  ),
};

function SetupTitle({ name, description, face, expanded, onClick, setup, topic }: TitleProps & { setup: NonNullable<TitleProps['setup']>; topic: boolean }) {
  const { ref, popup, expanded: open, onClick: onOpen } = setup.opener;
  return (
    <h1 className={`${styles.heading} ${styles.setup}`}>
      {face && onClick && (
        <button type="button" className={`${styles.face} ${styles.press}`} aria-label={name} title={name} aria-expanded={expanded} onClick={onClick}>
          {face}
        </button>
      )}
      <button ref={ref} type="button" className={`${styles.words} ${styles.press}`} aria-label={[description, name, ...setup.names].filter(Boolean).join(' · ')} aria-haspopup={popup} aria-expanded={open} onClick={onOpen}>
        <span className={styles.name}>{topic ? description : name}</span>
        <span className={styles.uses}>
          {setup.names.map((each, at) => (
            <Fragment key={at}>
              {at > 0 && '·'}
              <span className={styles.name}>{each}</span>
            </Fragment>
          ))}
          <Icon icon={ChevronDown} size="sm" />
        </span>
      </button>
    </h1>
  );
}

export function ChatTitle({ setup, ...props }: TitleProps) {
  const header = useShape('header');
  const shape = props.description ? header : 'plain';
  const narrow = useNarrowHeader();
  if (narrow && setup) return <SetupTitle {...props} setup={setup} topic={shape !== 'plain'} />;
  const parts = TITLES[shape](narrow ? { ...props, onClick: undefined, onRename: undefined } : props);
  return (
    <h1 className={shape === 'plain' ? styles.heading : `${styles.heading} ${styles[shape]}`}>
      {narrow && props.onClick ? (
        <button type="button" className={`${styles.combined} ${styles.press}`} aria-expanded={props.expanded} aria-label={shape === 'bare' ? [props.description, props.name].join(' · ') : undefined} onClick={props.onClick}>
          {parts}
          {shape === 'bare' && <span className={styles.open}><ChevronRight size={16} aria-hidden /></span>}
        </button>
      ) : parts}
    </h1>
  );
}

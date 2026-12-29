import { Fragment, useEffect, useState } from 'react';
import { KEY_PAGES } from '../../connectors/key-pages';
import { OPEN_APP, START_AGAIN, START_PAGE } from '../../contracts/start';
import { countFirstPage } from '../../runtime/service/first-page';
import { KEY_OFFERED } from '../common/keyChoices';
import { LegalNotice } from '../common/LegalNotice';
import { screenChunk } from '../common/ScreenLoad';
import { Beat, Brand, Button, ExampleTalk, Hero, Indoors, KeyPlaces, Link, NightScene, PanelBody, Progress, Promises, Row, Said, SayChoices, Stack, Text, TrialSteps, Upcoming, WalkOnHint } from '../ui';
import { EXAMPLE, type ExampleLine, type ExampleStrand } from './example';
import { LOADING_TITLE } from '../common/words';

const TrialEntry = screenChunk(() => import('./TrialEntry'), (module) => module.TrialEntry, <Progress title={LOADING_TITLE} steps={[{ label: '연결 준비' }]} />);

const PLACES = KEY_OFFERED.map(({ id, name }) => {
  const href = KEY_PAGES[id];
  return { name, href, site: new URL(href).host, action: '키 받기' };
});

const BEATS_COUNTED = { example: 'read', trial: 'door' } as const;

// doors: a first visit, counted and with the live trial; null: START_AGAIN.
export function StartPage({ doors }: { doors: { onOpen: () => void; onSignIn: () => void } | null }) {
  const { heading, line, example, keys, trial, features, move, install, finish } = START_PAGE;
  const [step, setStep] = useState(0);
  const [approached, setApproached] = useState(() => !doors || new URLSearchParams(location.search).has('code') || location.hash === '#trial');
  const [talking, setTalking] = useState(false);
  const [replied, setReplied] = useState(false);
  const [inside, setInside] = useState(false);
  const enter = () => {
    if (!doors) return location.assign('/');
    countFirstPage('entered');
    doors.onOpen();
  };

  // Keep the room in the walk from the start. Load its form a screen before it, or on keyboard navigation.
  useEffect(() => {
    if (approached) return;
    const approach = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setApproached(true);
    }, { rootMargin: '100% 0px' });
    approach.observe(document.getElementById('trial')!);
    const tab = (event: KeyboardEvent) => { if (event.key === 'Tab') setApproached(true); };
    document.addEventListener('keydown', tab);
    return () => {
      approach.disconnect();
      document.removeEventListener('keydown', tab);
    };
  }, [approached]);

  useEffect(() => {
    if (!doors) return;
    countFirstPage('shown');
    const reached = new IntersectionObserver((entries, watching) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        countFirstPage(BEATS_COUNTED[target.id as keyof typeof BEATS_COUNTED]);
        watching.unobserve(target);
      }
    });
    for (const id of Object.keys(BEATS_COUNTED)) reached.observe(document.getElementById(id)!);
    return () => reached.disconnect();
  }, []);

  return (
    <div data-mode="dark">
      <NightScene glow={replied ? 3 : step} talking={talking} inside={inside} />
      <Hero
        title={heading}
        line={line}
        door={doors && <Button size="xl" onClick={enter}>바로 시작하기</Button>}
        top={
          <>
            <Brand />
            {doors ? <Button variant="ghost" size="sm" onClick={doors.onSignIn}>로그인</Button> : <Button variant="ghost" size="sm" onClick={enter}>{START_AGAIN.back}</Button>}
          </>
        }
      />
      <main>
        <Beat id="example" title={example.title} line={example.line} kind="talk">
          <ExampleChat onTalking={setTalking} />
        </Beat>
        <Beat title={keys.title} line={keys.line} kind="lanterns">
          <KeyPlaces places={PLACES} />
        </Beat>
        <Indoors id="trial" title={trial.title} line={doors ? trial.line : START_AGAIN.line} inside={inside} talking={step === 2} onInside={setInside}>
          <TrialSteps steps={trial.steps} at={step} />
          <PanelBody>
            {approached && <TrialEntry enter={doors && enter} onStep={setStep} onReplied={() => setReplied(true)} />}
          </PanelBody>
        </Indoors>
        <Beat title={features.title} kind="points">
          <Stack>
            <Promises points={features.points} />
            <Row kind="tags">
              <Link href={move.path}>{move.label}</Link>
              <Link href={install.path}>{install.label}</Link>
            </Row>
          </Stack>
        </Beat>
        <Beat title={finish.title} kind="finish" foot={<LegalNotice />}>
          <Button size="xl" onClick={enter}>{OPEN_APP}</Button>
        </Beat>
      </main>
    </div>
  );
}

const TYPED_EVERY = 24;

function ExampleChat({ onTalking }: { onTalking: (talking: boolean) => void }) {
  const [strand, setStrand] = useState<ExampleStrand | null>(null);
  const [later, setLater] = useState<readonly ExampleLine[]>([]);
  const [typed, setTyped] = useState(0);
  const said = strand ? [strand, ...later] : [];
  const last = said.at(-1);
  const done = !last || typed >= last.reply.length;
  const offered = strand ? strand.then[later.length] : EXAMPLE.choices;

  useEffect(() => {
    if (!last || done) return;
    // A slow frame or a hidden tab can skip ticks. Keep the reply on its original clock.
    const began = performance.now();
    const timer = setInterval(() => setTyped(Math.floor((performance.now() - began) / TYPED_EVERY)), TYPED_EVERY);
    return () => clearInterval(timer);
  }, [last, done]);
  useEffect(() => {
    onTalking(!done);
  }, [done]);

  function pick(say: string) {
    const chosen = <Line extends ExampleLine>(choices: readonly Line[]) => choices.find((choice) => choice.say === say)!;
    setTyped(0);
    if (strand) setLater([...later, chosen(strand.then[later.length]!)]);
    else setStrand(chosen(EXAMPLE.choices));
  }

  return (
    <ExampleTalk
      foot={
        <>
          <Upcoming shown={done}>
            {offered ? <SayChoices choices={offered.map(({ say }) => say)} onPick={pick} /> : <WalkOnHint>{EXAMPLE.walkOn}</WalkOnHint>}
          </Upcoming>
          <Text variant="note">{EXAMPLE.about}</Text>
        </>
      }
    >
      <Said by="them" name={EXAMPLE.name}>{EXAMPLE.greeting}</Said>
      {said.map((line) => (
        <Fragment key={line.say}>
          <Said by="me">{line.say}</Said>
          <Said by="them" name={EXAMPLE.name} typing={line === last && !done}>{line === last ? line.reply.slice(0, typed) : line.reply}</Said>
        </Fragment>
      ))}
    </ExampleTalk>
  );
}

import { Pause, Play, Square } from 'lucide-react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { PlayerCapsule } from './PlayerCapsule';

const none = () => {};
const sounding = { face: null, words: '늦은 오후의 햇살', go: { label: '가기', onClick: none }, stop: { label: '멈추기', icon: Square, onClick: none }, rate: null };

it('offers the pause only once sound plays, and resume while it is held, its bars still', () => {
  const making = renderToStaticMarkup(<PlayerCapsule {...sounding} state="making" note="만드는 중" time="7초" />);
  expect(making).toContain('만드는 중 · ');
  expect(making).not.toContain('aria-label="일시정지"');
  const playing = renderToStaticMarkup(<PlayerCapsule {...sounding} state="playing" time="0:12" toggle={{ label: '일시정지', icon: Pause, onClick: none }} />);
  expect(playing).toContain('aria-label="일시정지"');
  const paused = renderToStaticMarkup(<PlayerCapsule {...sounding} state="paused" time="0:12" toggle={{ label: '이어 듣기', icon: Play, onClick: none }} />);
  expect(paused).toContain('aria-label="이어 듣기"');
  expect(paused).toMatch(/class="[^"]*still/);
  expect(playing).not.toMatch(/class="[^"]*still/);
});

it('says a failure in its short words with 다시 시도 and 닫기 alone', () => {
  const failed = renderToStaticMarkup(<PlayerCapsule state="failed" words="읽지 못했어요." retry={{ label: '다시 시도', onClick: none }} close={{ label: '닫기', onClick: none }} />);
  expect(failed).toContain('role="alert"');
  expect(failed).toContain('다시 시도');
  expect(failed).toContain('aria-label="닫기"');
  expect(failed).not.toContain('멈추기');
});

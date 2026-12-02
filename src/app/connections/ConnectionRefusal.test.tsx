import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { CONNECTION_TYPES } from '../../connectors/registry';
import { ConnectionRefusal } from './ConnectionRefusal';

// Its ⓘ reads a media query, which a static render has none of.
vi.mock('../common/GuestNotice', () => ({ GuestLine: ({ note }: { note: string }) => `손님: ${note}` }));

const ollama = CONNECTION_TYPES.find(({ id }) => id === 'ollama')!;

it('names the blocked connection on a guest’s line, and tells an account its route', () => {
  expect(renderToStaticMarkup(<ConnectionRefusal type={ollama} refusal={{ kind: 'app', code: 'needs-account' }} />)).toBe('손님: Ollama Cloud 연결은 계정을 만들면 돼요.');
  const routed = renderToStaticMarkup(<ConnectionRefusal type={ollama} refusal={{ kind: 'app', code: 'needs-relay' }} />);
  expect(routed).toContain('바로 요청할 수 없어요');
  expect(routed).not.toContain('손님');
});

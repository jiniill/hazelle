import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { directTransport, holdTransport } from '../../runtime/models/relay';
import { probeRoot } from '../ui/probe';
import { PasteReader, readPaste } from './PasteReader';
import { navigate } from './router';

const pickLink = vi.fn();
vi.mock('../common/importing', () => ({ useImport: () => ({ pickLink, drop: vi.fn() }) }));
vi.mock('../connections/PastedKeyDialog', () => ({ PastedKeyDialog: () => null }));
vi.mock('./router', () => ({ navigate: vi.fn() }));

it('reads a pasted key whose form names its type and a Realm or Proton link, and nothing else', () => {
  expect(readPaste('  sk-ant-api03-abc  ')).toMatchObject({ kind: 'key', type: { id: 'anthropic' }, secret: 'sk-ant-api03-abc' });
  const realm = 'https://realm.risuai.net/character/0b6a4c3e-1f2d-4e5a-9b8c-7d6e5f4a3b2c';
  expect(readPaste(` ${realm}\n`)).toEqual({ kind: 'link', text: realm });
  expect(readPaste('https://drive.proton.me/urls/ABC123#secret')).toEqual({ kind: 'link', text: 'https://drive.proton.me/urls/ABC123#secret' });
  for (const other of ['https://example.com/card.png', 'hello', 'a8f3e9c1b2d4', '안녕하세요 반가워요', '']) expect(readPaste(other)).toBeNull();
});

it('takes a paste it reads from the browser, and leaves any other to it', async () => {
  let listener: (event: ClipboardEvent) => void = () => {};
  vi.stubGlobal('addEventListener', (_type: string, added: typeof listener) => { listener = added; });
  vi.stubGlobal('removeEventListener', () => {});
  for (const element of ['HTMLTextAreaElement', 'HTMLInputElement', 'HTMLElement']) vi.stubGlobal(element, class {});
  const root = probeRoot();
  await act(() => root.render(<PasteReader />));
  const paste = async (text: string) => {
    const preventDefault = vi.fn();
    await act(() => listener({ defaultPrevented: false, target: null, preventDefault, clipboardData: { files: [], getData: () => text } } as unknown as ClipboardEvent));
    return preventDefault.mock.calls.length === 1;
  };
  const link = 'https://drive.proton.me/urls/ABC123#secret';
  expect(await paste(link)).toBe(true);
  expect(pickLink).toHaveBeenCalledWith(link);
  expect(await paste('sk-ant-api03-abc')).toBe(true);
  expect(navigate).toHaveBeenLastCalledWith({ kind: 'add-connection' });
  // A guest's key for a type its browser may not call opens that type's refusal, not the dialog that would try it.
  holdTransport(directTransport(null, 'needs-account'));
  expect(await paste('flp_abc')).toBe(true);
  expect(navigate).toHaveBeenLastCalledWith({ kind: 'connect', type: expect.objectContaining({ id: 'friendli' }) });
  expect(await paste('hello')).toBe(false);
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

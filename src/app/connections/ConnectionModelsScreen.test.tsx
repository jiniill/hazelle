import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { CONNECTION_TYPES } from '../../connectors/registry';
import type { Stored } from '../../model/kinds';
import { providerConnection } from '../../runtime/models/connections';
import { navigate } from '../shell/router';
import { ConnectionModelsScreen } from './ConnectionModelsScreen';

vi.mock('../session', () => ({ useSession: () => ({}), useSettings: () => ({ models: {} }) }));
vi.mock('../toast', () => ({ useToast: () => ({}) }));
vi.mock('../shell/router', () => ({ navigate: vi.fn(), backBar: () => ({}) }));
vi.mock('../common/useAutosave', () => ({ useAutosave: () => ({ unsaved: {} }) }));
vi.mock('../common/ModelPick', () => ({ useCatalog: () => ({}) }));
vi.mock('../common/DetailFold', () => ({ DetailFold: () => null }));
vi.mock('./ConnectionSent', () => ({ ConnectionSent: () => null }));
vi.mock('./ConnectionMeters', async (original) => ({ ...await original<typeof import('./ConnectionMeters')>(), ConnectionMeters: () => null }));
let close: () => void;
vi.mock('../ui', async (original) => ({
  ...await original<typeof import('../ui')>(),
  NavBar: () => null, List: () => null, Menu: () => null,
  Panel: ({ children }: { children: ReactNode }) => children,
  Dialog: ({ title, onClose }: { title: string; onClose: () => void }) => {
    close = onClose;
    return title;
  },
}));

it.each([['openrouter', '키 보기·변경'], ['copilot', '다시 로그인']])('opens %s credentials on arrival and replaces the route on close', (id, title) => {
  const value = providerConnection(CONNECTION_TYPES.find((type) => type.id === id)!, 'secret');
  const draw = (credentials: boolean) => renderToStaticMarkup(<ConnectionModelsScreen stored={{ id, value } as Stored<'connection'>} credentials={credentials} back={{ to: { kind: 'connections' }, label: '뒤로' }} />);
  expect(draw(false)).not.toContain(title);
  expect(draw(true)).toContain(title);
  close();
  expect(navigate).toHaveBeenLastCalledWith({ kind: 'connection', id }, { replace: true });
});

import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { UsageScreen } from './UsageScreen';

vi.mock('../session', () => ({ useLibrary: () => ({ byCharacter: new Map() }), usePresence: () => [], useConnections: () => [] }));
vi.mock('../common/useLedger', () => ({
  usePurposes: () => true,
  useLedger: () => ({ view: { kind: 'read', calls: [{
    at: Date.now(), chat: 'a', character: null, purpose: null,
    call: { id: '1', source: 'API', model: 'm', modelName: 'M', connection: 'c', usage: null, cost: { unit: 'usd', amount: 2, source: 'reported' } },
  }] } }),
}));

it('shows spending for the selected period before the activity calendar', () => {
  const html = renderToStaticMarkup(<UsageScreen back={null} />);
  expect(html).toMatch(/쓴 돈.*대화한 날/s);
});

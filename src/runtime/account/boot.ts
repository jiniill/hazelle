import type { Door, SessionFacts } from '../../contracts/accounts';
import type { VaultRecord } from '../../vault/keys';
import { api } from '../api';

export type SignedIn = { session: SessionFacts; vault: VaultRecord };
type Boot = { session: null; door: Door } | SignedIn;
const check = () => api<Boot>('GET', 'session');

// The startup module runs before AccountFlow. Only its first check may take that request, even if it failed.
let first: ReturnType<typeof check> | undefined;
export function prepareSession() {
  return first ??= check();
}

export function loadSession() {
  const pending = first;
  first = undefined;
  return pending ?? check();
}

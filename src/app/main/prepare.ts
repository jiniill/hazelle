import { prepareSession } from '../../runtime/account/boot';
import { screenImport, watchScreenFiles } from '../../runtime/installation';
import { storedEntry } from '../account/entry';

watchScreenFiles();
export const startPage = screenImport(() => import('../start/StartPage'));
export const workspace = screenImport(() => import('../shell/Workspace'));

// AccountFlow still decides which page to show and unlocks an account before the store opens.
const home = location.pathname === '/';
if (home || /^\/(chats|characters)\//.test(location.pathname)) {
  const checking = prepareSession();
  const entry = storedEntry();
  if (entry === '') {
    void workspace().catch(() => {});
  } else if (entry !== null) {
    // A remembered name survives an expired session. Its login form needs neither the workspace nor the store.
    void checking.then((result) => {
      if (!result.ok || !result.data.session) return;
      void workspace().catch(() => {});
      void import('../../runtime/account/guest-transfer').catch(() => {});
    });
  } else if (home && !document.documentElement.hasAttribute('data-self-host')) void startPage().catch(() => {});
}

import { startPage, workspace } from './main/prepare';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AccountFlow } from './account/AccountFlow';
import { GUIDE_INDEX } from '../contracts/guide-links';
import { OUTBOUND, PRIVACY, TERMS } from './common/legalLinks';
import { applyStoredScheme } from './common/reading';
import { ScreenLoad, screenChunk } from './common/ScreenLoad';
import { watchProblems } from '../runtime/diagnostics/diagnostics';
import { tolerateTranslation } from '../runtime/diagnostics/translation';
import { markSelfHost } from '../runtime/installation';
import { sweepChecks } from '../check-sweep';
import { START_AGAIN } from '../contracts/start';
import { pulsePage } from './pulse/route';
import { sharePage } from './share/route';
import { adoptThemes, markScrollbars, THEMES } from './ui';
import './ui/foundation/global.css';

const StartPage = screenChunk(startPage, (module) => module.StartPage);
const Workspace = screenChunk(workspace, (module) => module.Workspace);

const account = (
  <AccountFlow onReturning={Workspace.start} first={(doors) => <ScreenLoad><StartPage doors={doors} /></ScreenLoad>}>
    {(unlocked) => <ScreenLoad><Workspace {...unlocked} /></ScreenLoad>}
  </AccountFlow>
);

function page(path: string) {
  // Only the requested document needs its text. An unknown guide or an inapplicable notice still opens the app.
  if (path === GUIDE_INDEX.path || path.startsWith(`${GUIDE_INDEX.path}/`)) {
    const Screen = screenChunk(() => import('./guide/GuidePage'), ({ guidePage }) => () => guidePage(path) ?? account);
    return <ScreenLoad><Screen /></ScreenLoad>;
  }
  if ([TERMS, PRIVACY, OUTBOUND].some((link) => link.path === path)) {
    const Screen = screenChunk(() => import('./common/LegalPage'), ({ legalPage }) => () => legalPage(path) ?? account);
    return <ScreenLoad><Screen /></ScreenLoad>;
  }
  if (path === START_AGAIN.path) return <ScreenLoad><StartPage doors={null} /></ScreenLoad>;
  return pulsePage(path) ?? sharePage(path, location.hash) ?? account;
}

function mount() {
  const root = document.getElementById('root');
  if (!root) throw new Error('index.html has no #root element');

  markSelfHost(document.documentElement.hasAttribute('data-self-host'));
  watchProblems();
  tolerateTranslation();
  adoptThemes(Object.values(THEMES));
  applyStoredScheme();
  markScrollbars();
  sweepChecks(document);
  createRoot(root).render(<StrictMode>{page(location.pathname)}</StrictMode>);

  // Fonts may replace the system faces after paint, but a slow stylesheet must never hold the first screen.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    void import('./ui/foundation/fonts.css').catch(() => {});
  }));
}

// Vite moves the async entry to the head. A warm cache can beat the rest of the document.
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
else mount();

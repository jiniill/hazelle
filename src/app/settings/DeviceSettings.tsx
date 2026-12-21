import type { ReactNode } from 'react';
import { LOOK_CHAT } from '../common/lookSample';
import { DEVICE, PAGES, SETTINGS_GROUP } from '../common/words';
import { useDisplay } from '../display';
import { backBar, navigate } from '../shell/router';
import type { Back } from '../shell/routes';
import { ChoiceGroup, NavBar, ReadingPreview, Screen, Section, useWide } from '../ui';

type Page = 'display' | 'theme' | 'controls' | 'sounds';

// A pair shares a place in the sidebar, while each tab keeps its address and search results.
export function DeviceSettings({ page, back, children }: { page: Page; back: Back | null; children: ReactNode }) {
  const { reading } = useDisplay();
  const wide = useWide();
  const appearance = page === 'display' || page === 'theme';
  const title = appearance ? SETTINGS_GROUP.display : SETTINGS_GROUP.controls;
  const pages: Page[] = appearance ? ['theme', 'display'] : ['controls', 'sounds'];
  const tabs = (
    <ChoiceGroup
      label={title}
      layout="segmented"
      options={pages.map((value) => ({ value, label: PAGES[value] }))}
      value={page}
      onChange={(kind) => navigate({ kind }, { replace: true })}
    />
  );
  return (
    <Screen
      width={appearance ? 'page' : 'form'}
      top={<NavBar title={title} description={page === 'display' ? undefined : DEVICE} {...backBar(back)} actions={wide && tabs} />}
      lead={!wide && tabs}
      aside={appearance && (
        <Section title="미리보기">
          <ReadingPreview label="미리보기" reading={reading} rows={LOOK_CHAT.rows} />
        </Section>
      )}
      stickyAside
    >
      {children}
    </Screen>
  );
}

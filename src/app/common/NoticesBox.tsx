import { TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNotices, type Filed } from '../toast';
import { Avatar, Button, Dialog, Empty, IconButton, List, ListItem, Section, Stack } from '../ui';
import { PLACES } from './places';
import { ago } from './time';
import { NOTICE_BOX, REMOVE_ALL } from './words';

// How many wait in 알림함, unread or unclosed.
export function useWaitingNotices(): number {
  return useNotices().filed.filter((line) => line.open || !line.seen).length;
}

// 알림함: the must-see notices still open, then what was filed past them.
export function NoticesBox({ onClose }: { onClose: () => void }) {
  const { filed, see, clear } = useNotices();
  const needs = filed.filter((line) => line.open);
  const past = filed.filter((line) => !line.open);
  // Read as they are filed while the box stands open.
  useEffect(() => see(), [filed, see]);
  const row = (line: Filed) => (
    <ListItem
      key={line.key}
      leading={<Avatar face={line.from?.name ?? (line.tone === 'warn' ? TriangleAlert : PLACES.notices.icon)} image={line.from?.face ?? undefined} tone="plain" />}
      title={[line.from?.name ?? line.message, line.times > 1 && `×${line.times}`].filter(Boolean).join(' ')}
      description={[ago(line.at), line.from ? line.message : line.detail].filter(Boolean).join(' · ')}
      control={
        (line.action || line.open) && (
          <>
            {line.action && <Button variant="secondary" size="sm" onClick={() => (onClose(), line.action!.onClick())}>{line.action.label}</Button>}
            {line.open && <Button variant="ghost" size="sm" onClick={line.close}>{NOTICE_BOX.close}</Button>}
          </>
        )
      }
    />
  );
  return (
    <Dialog title={NOTICE_BOX.title} onClose={onClose}>
      {filed.length === 0 ? (
        <Empty>{NOTICE_BOX.empty}</Empty>
      ) : (
        <Stack>
          {needs.length > 0 && (
            <Section level={3} title={NOTICE_BOX.needs}>
              <List label={NOTICE_BOX.needs} box>{needs.map(row)}</List>
            </Section>
          )}
          {past.length > 0 && (
            <Section level={3} title={NOTICE_BOX.past} action={<Button variant="ghost" onClick={clear}>{REMOVE_ALL}</Button>}>
              <List label={NOTICE_BOX.past} box>{past.map(row)}</List>
            </Section>
          )}
        </Stack>
      )}
    </Dialog>
  );
}

// 알림함's button, counting what waits there. rail: on the rail, else among a phone's corner buttons. A phone's chat has
// neither, and opens the box from its ⋯ (ChatHeader).
export function NoticesButton({ rail }: { rail: boolean }) {
  const waiting = useWaitingNotices();
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton {...PLACES.notices} {...(rail ? { rail: true } : { size: 'sm' })} count={waiting} onClick={() => setOpen(true)} />
      {open && <NoticesBox onClose={() => setOpen(false)} />}
    </>
  );
}

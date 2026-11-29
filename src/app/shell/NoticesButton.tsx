import { TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PLACES } from '../common/places';
import { ago } from '../common/time';
import { NOTICE_BOX } from '../common/words';
import { useNotices, type Filed } from '../toast';
import { Avatar, Button, Dialog, Empty, IconButton, List, ListItem, Section, Stack } from '../ui';

// 알림함's button, counting what waits there unread or unclosed, and the box it opens. rail: on the rail, else among a
// phone's corner buttons.
export function NoticesButton({ rail }: { rail: boolean }) {
  const { filed, see, clear } = useNotices();
  const [open, setOpen] = useState(false);
  const needs = filed.filter((line) => line.open);
  const past = filed.filter((line) => !line.open);
  // Read as they are filed while the box stands open.
  useEffect(() => {
    if (open) see();
  }, [open, filed, see]);
  const row = (line: Filed) => (
    <ListItem
      key={line.key}
      leading={<Avatar face={line.from?.name ?? (line.tone === 'warn' ? TriangleAlert : PLACES.notices.icon)} image={line.from?.face ?? undefined} tone="plain" />}
      title={[line.from?.name ?? line.message, line.times > 1 && `×${line.times}`].filter(Boolean).join(' ')}
      description={[ago(line.at), line.from ? line.message : line.detail].filter(Boolean).join(' · ')}
      control={
        (line.action || line.open) && (
          <>
            {line.action && <Button variant="secondary" size="sm" onClick={() => (setOpen(false), line.action!.onClick())}>{line.action.label}</Button>}
            {line.open && <Button variant="ghost" size="sm" onClick={line.close}>{NOTICE_BOX.close}</Button>}
          </>
        )
      }
    />
  );
  return (
    <>
      <IconButton {...PLACES.notices} {...(rail ? { rail: true } : { size: 'sm' })} count={needs.length + past.filter((line) => !line.seen).length} onClick={() => setOpen(true)} />
      {open && (
        <Dialog title={NOTICE_BOX.title} onClose={() => setOpen(false)}>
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
                <Section level={3} title={NOTICE_BOX.past} action={<Button variant="ghost" onClick={clear}>{NOTICE_BOX.clear}</Button>}>
                  <List label={NOTICE_BOX.past} box>{past.map(row)}</List>
                </Section>
              )}
            </Stack>
          )}
        </Dialog>
      )}
    </>
  );
}

import { NoticesButton } from '../../common/NoticesBox';
import { PLACES } from '../../common/places';
import { useStanding } from '../../session';
import { IconButton, Row } from '../../ui';
import { navigate } from '../router';
import { settingsEntry } from '../settings/SettingsNav';

// The ways into 알림함, 게시판 and 설정 on phones, which have no rail.
export function LayerButtons() {
  const { unreadBoard } = useStanding();
  return (
    <Row kind="toolbar">
      <NoticesButton rail={false} />
      <IconButton {...PLACES.board} size="sm" count={unreadBoard} onClick={() => navigate({ kind: 'board', operator: false })} />
      <IconButton {...PLACES.settings} size="sm" onClick={() => navigate(settingsEntry(false))} />
    </Row>
  );
}

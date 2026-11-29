import { Globe } from 'lucide-react';
import type { Route, RouteFailure } from '../../runtime/models/assignment';
import { routeSearchesWeb } from '../../runtime/models/connections';
import { NO_WEB_SEARCH, UNKNOWN_WEB_SEARCH, WEB_SEARCH } from '../common/words';
import { Menu, MenuItem, ToolButton } from '../ui';
import type { RowTool } from './ChatToolRow';

const ALLOW = `${WEB_SEARCH} 허용`;
const SENDS = '모델이 필요할 때 검색해요. 대화 내용이 검색 엔진에 전달되고, 검색 요금이 따로 들 수 있어요.';

type Props = { route: Route | RouteFailure; on: boolean; onChange: (on: boolean) => void };

const searches = (route: Props['route']) => ('kind' in route ? false : routeSearchesWeb(route));

// Offered where the chat's model may search, and wherever it is on, so that it can always be turned off: a chat whose
// model was changed to one that cannot search stops at its next send and says so (connectors/registry ownTools).
export const webSearchTools = (props: Props): RowTool[] =>
  searches(props.route) === false && !props.on ? [] : [{ key: 'web-search', label: WEB_SEARCH, icon: Globe, live: props.on, node: <ChatWebSearch {...props} />, open: <WebSearchItems {...props} /> }];

function ChatWebSearch(props: Props) {
  const { on } = props;
  return (
    <Menu place="above-start" label={WEB_SEARCH} trigger={(opener) => <ToolButton icon={Globe} label={WEB_SEARCH} phone="icon" mark={on ? { kind: 'dot' } : undefined} detail={on ? '켜짐' : undefined} {...opener} />}>
      <WebSearchItems {...props} />
    </Menu>
  );
}

// The switch stands with what turning it on sends and may cost: flipping it is the reader's consent (design §6.10).
function WebSearchItems({ route, on, onChange }: Props) {
  const can = searches(route);
  return <MenuItem label={ALLOW} description={can === false ? NO_WEB_SEARCH : can === null ? `${SENDS} ${UNKNOWN_WEB_SEARCH}` : SENDS} checked={on} multiple onClick={() => onChange(!on)} />;
}

import type { ListedPlugin } from '../../contracts/plugins';
import type { ToolUse } from '../../tool-api/manifest';
import { ACTS } from '../common/acts';
import { ago } from '../common/time';
import { count } from '../common/typedNumber';
import { useSharedPictures } from '../common/useSharedPictures';
import { MARKET, PLUGIN_PLACE_WORDS, SHARE, TOOL_FACTS, USE_TAGS } from '../common/words';
import { navigate } from '../shell/router';
import { PluginCard, PluginShelf, PostStat, Tag } from '../ui';
import { TakeAct, type useTake } from './useTake';

// Listed plugins as the shelf draws them, each one press to its page and 받기 on it.
export function MarketShelf({ kind, label, plugins, take }: { kind: 'cards' | 'rows' | 'tiles'; label: string; plugins: ListedPlugin[]; take: ReturnType<typeof useTake> }) {
  const faces = useSharedPictures(plugins.flatMap(({ id, picture }) => (picture ? [{ source: { id, operator: false }, ref: picture }] : [])));
  return (
    <PluginShelf label={label} kind={kind}>
      {plugins.map((plugin) => (
        <PluginCard
          key={plugin.id}
          name={plugin.name}
          line={plugin.line}
          place={plugin.place}
          placeLabel={PLUGIN_PLACE_WORDS[plugin.place]}
          picture={plugin.picture && faces.urls.get(plugin.picture.id)}
          // A use this app does not know is shown as the listing wrote it.
          tags={plugin.uses.length > 0 ? plugin.uses.map((use) => <Tag key={use}>{USE_TAGS[use as ToolUse] ?? use}</Tag>) : <Tag tone="faint">{TOOL_FACTS.none}</Tag>}
          author={plugin.author}
          official={plugin.official ? MARKET.official : undefined}
          stat={<PostStat icon={ACTS.export.icon} label={SHARE.received} count={count(plugin.received)} />}
          when={ago(plugin.publishedAt)}
          act={<TakeAct card share={plugin.id} version={plugin.version} busy={take.opening === plugin.id} onTake={() => void take.listed(plugin)} />}
          onClick={() => navigate({ kind: 'market-plugin', share: plugin.id })}
        />
      ))}
    </PluginShelf>
  );
}

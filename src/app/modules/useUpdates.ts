import { useEffect, useRef, useState } from 'react';
import type { Stored } from '../../model/kinds';
import { live } from '../../model/library';
import { readUpdate, type Update } from '../../runtime/tools/source';
import { moduleName, TOOL, BIN } from '../common/words';
import { useStore, useTools } from '../session';
import { useToast } from '../toast';

// The taken version and the file installed: a check is asked again once either moves (업데이트, 이전 버전으로, a file
// imported over it), never at app start (runtime/tools/source).
const askedOf = ({ parent, value }: Stored<'tool'>) => `${parent}:${value.source?.version}:${value.file.id}`;

// The plugins taken from a link, each still in the library.
export function useTaken() {
  const store = useStore();
  return useTools().filter((tool) => tool.value.source && live(store.get('module', tool.parent!)));
}

// What the links of the plugins taken from one say now, checked while the screen that shows it is open: every taken
// plugin, or the one module given.
export function useUpdates(only?: string) {
  const store = useStore();
  const toast = useToast();
  const taken = useTaken().filter((tool) => only === undefined || tool.parent === only);
  const [found, setFound] = useState<ReadonlyMap<string, Update>>(new Map());
  const asked = useRef(new Set<string>());
  const [attempt, setAttempt] = useState(0);
  const key = taken.map(askedOf).join(' ');

  useEffect(() => {
    for (const tool of taken) {
      const at = askedOf(tool);
      if (asked.current.has(at)) continue;
      asked.current.add(at);
      const module = tool.parent!;
      void readUpdate(store, module).then((update) => {
        if (!update) return;
        setFound((all) => new Map(all).set(at, update));
        // Put in 휴지통 by this check, so its page and its row are gone: said where the check was made.
        const binned = store.get('module', module);
        if (update.kind === 'removed' && binned && !live(binned)) toast.show(`운영자가 링크를 내려서 '${moduleName(binned.value.name)}' ${TOOL}을 ${BIN}으로 옮겼어요.`, { rank: 'must' });
      });
    }
  }, [store, key, attempt]);

  const tool = (module: string) => taken.find(({ parent }) => parent === module);
  return {
    of: (module: string) => {
      const held = tool(module);
      return (held && found.get(askedOf(held))) ?? null;
    },
    retry: (module: string) => {
      const held = tool(module);
      if (held) asked.current.delete(askedOf(held));
      setAttempt((count) => count + 1);
    },
  };
}

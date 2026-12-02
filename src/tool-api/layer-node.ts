// A node of a message's text (Hazelle.LayerNode), as the plugin's copy of the chat's screen and the app's own drawing of
// it both find it: by its tag and the data- attributes its bot's HTML gave it, the nth of them.
export const nodeSelector = ({ tag, data }: Pick<Hazelle.LayerNode, 'tag' | 'data'>) => CSS.escape(tag) + data.map(([name, value]) => `[${CSS.escape(name)}="${CSS.escape(value)}"]`).join('');

const MARKS = 32;
export const isLayerNode = (value: unknown): value is Hazelle.LayerNode => {
  if (typeof value !== 'object' || value === null) return false;
  const { tag, data, nth, of } = value as Record<string, unknown>;
  return typeof tag === 'string' && Array.isArray(data) && data.length <= MARKS
    && data.every((mark) => Array.isArray(mark) && mark.length === 2 && typeof mark[0] === 'string' && mark[0].startsWith('data-') && typeof mark[1] === 'string')
    && Number.isInteger(nth) && Number.isInteger(of) && (nth as number) >= 0 && (nth as number) < (of as number);
};

import { errorMessage } from '../error-message';
import { readBytes } from '../tool-api/byte-stream';
import { handedLimits, LIMITS } from '../tool-api/limits';
import { isLayerBoxes } from '../tool-api/layer-node';
import { dataBytes, TOOL_LOG_CHARS, TOOL_VARIABLES, type Json, type Settings } from '../tool-api/manifest';
import { LOG_LEVELS, QUIET, STORY_LOCKED, type ChatHeader, type Down, type EventName, type Message, type Method, type Port, type ToolOutcome, type Up } from '../tool-api/protocol';

type Load = Extract<Down, { kind: 'load' }>;
type Buffer = {
  writes: Map<string, Json | undefined>; edits: Map<number, string>; removed: Set<number>; added: ToolOutcome['added']; data: Map<string, Json | undefined>; badges: Map<number, string | null>;
  lore: Map<string, ToolOutcome['lore'][number]>; variables: Map<string, string | undefined>;
};
const buffer = (): Buffer => ({ writes: new Map(), edits: new Map(), removed: new Set(), added: [], data: new Map(), badges: new Map(), lore: new Map(), variables: new Map() });
const empty = (pending: Buffer) => !pending.writes.size && !pending.edits.size && !pending.removed.size && !pending.added.length && !pending.data.size && !pending.badges.size && !pending.lore.size && !pending.variables.size;
const outcome = (pending: Buffer, value?: ToolOutcome['value']): ToolOutcome => ({
  value, writes: [...pending.writes], edits: [...pending.edits].map(([index, text]) => ({ index, text })), removed: [...pending.removed], added: pending.added,
  data: [...pending.data], badges: [...pending.badges].map(([index, text]) => ({ index, text })), lore: [...pending.lore.values()], variables: [...pending.variables],
});
const ANSWERS = new Set<EventName>(['replying', 'sending', 'requesting', 'wiring', 'calling', 'translating', 'translated', 'showing', 'input', 'tool']);
// What the host would refuse of the whole event's data once it ends (runtime/tools/store saveToolChat), told where it is
// set, while the tool can still act on it.
const held = (key: string, value: Json) => {
  if (key.length > LIMITS.keyChars.value) throw new Error('key-too-long');
  if (dataBytes(key, value) > LIMITS.rowBytes.value) throw new Error('too-large');
};
// The name a plugin's code runs under, so a stack names its lines (lineOf), which are the file's.
export const sourced = (code: string) => `${code}\n//# sourceURL=hazelle-plugin.js`;
const lineOf = (error: unknown) => {
  const line = error instanceof Error ? /hazelle-plugin\.js:(\d+)/.exec(error.stack ?? '')?.[1] : undefined;
  return line === undefined ? {} : { line: Number(line) };
};

// A console argument as one line of a test run's record holds it.
const worded = (value: unknown) => {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return String(value);
  try { return JSON.stringify(value) ?? String(value); } catch { return String(value); }
};

export function connectApi(port: Port, execute: (code: string, api: Hazelle.Api) => void | Promise<void>): () => void {
  let load: Load | null = null;
  let quiet = () => {};
  let calls = 0;
  let closed = false;
  let loaded = false;
  let history: Message[] = [];
  let pageWrites = buffer();
  let pageFlush = false;
  let pageSent: Buffer | null = null;
  const landing: (() => void)[] = [];
  // The page's writes all sent and answered.
  const landed = () => !pageFlush && !pageSent && empty(pageWrites) ? Promise.resolve() : new Promise<void>((resolve) => landing.push(resolve));
  const waiting = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; part?: (from: number, text: string) => void }>();
  const handlers = new Map<EventName, ((...args: never[]) => unknown)[]>();
  const undos = new Map<number, () => void | Promise<void>>();
  const storageListeners = new Set<(keys: string[]) => void>();
  let layered: ((on: boolean, theme: 'dark' | 'light') => void) | null = null;
  let pressed: ((press: Hazelle.LayerPress) => void) | null = null;
  let redrawn: (() => void) | null = null;
  let roomed: ((rooms: { row: string | null; box: Hazelle.LayerBox }[]) => void) | null = null;
  let heard: ((from: string, channel: string, data: Hazelle.Json) => void) | null = null;
  const send = (message: Up) => { if (!closed) port.postMessage(message); };
  const call = <T>(method: Method, args: unknown[], event?: number, signal?: AbortSignal, part?: (from: number, text: string) => void): Promise<T> => {
    if (closed) return Promise.reject(new Error('closed'));
    if (signal?.aborted) return Promise.reject(signal.reason);
    const id = ++calls;
    return new Promise<T>((resolve, reject) => {
      const abort = () => { waiting.delete(id); send({ kind: 'cancel', call: id }); reject(signal!.reason); };
      const settled = () => signal?.removeEventListener('abort', abort);
      signal?.addEventListener('abort', abort, { once: true });
      waiting.set(id, { resolve: (value) => { settled(); resolve(value as T); }, reject: (error) => { settled(); reject(error); }, part });
      send({ kind: 'call', call: id, method, args, ...(event === undefined ? {} : { event }) });
    });
  };
  const fire = (method: Method, args: unknown[], event?: number) => { void call(method, args, event).catch(() => {}); };
  const flushPage = () => {
    if (pageFlush || pageSent) return;
    pageFlush = true;
    queueMicrotask(() => {
      pageFlush = false;
      if (empty(pageWrites)) { for (const resolve of landing.splice(0)) resolve(); return; }
      const pending = pageSent = pageWrites;
      pageWrites = buffer();
      send({ kind: 'done', id: 0, outcome: outcome(pending) });
    });
  };

  // A reply told as far as it is written, from the parts its call sends ahead of its answer.
  const written = (onText?: (text: string) => void) => {
    let text = '';
    return onText && ((from: number, more: string) => { text = text.slice(0, from) + more; onText(text); });
  };

  const events = new WeakMap<Hazelle.Chat, number>();
  const chatOf = (header: ChatHeader, event?: number, writes = buffer(), locked = false, quiet = false): Hazelle.Chat => {
    const current = () => (event === undefined ? pageWrites : writes);
    const pending = () => { if (quiet) throw new Error('Nothing is saved in this event'); return current(); };
    const changed = () => { if (event === undefined) flushPage(); };
    const story = () => { if (locked) throw new Error('The story cannot be changed in this event'); };
    const overlaid = async <T extends Json>(layer: 'writes' | 'data' | 'variables', method: 'chat.state.get' | 'chat.data.get' | 'chat.variables.get', key: string): Promise<T | undefined> => {
      const own = current()[layer];
      if (own.has(key)) return own.get(key) as T | undefined;
      if (event === undefined && pageSent?.[layer].has(key)) return pageSent[layer].get(key) as T | undefined;
      return call<T | undefined>(method, [key], event);
    };
    const variable = (name: string, value: string | undefined) => {
      if (name.startsWith(TOOL_VARIABLES)) throw new Error(`A chat variable named ${TOOL_VARIABLES}… is a tool's own state`);
      pending().variables.set(name, value);
      changed();
    };
    const chat: Hazelle.Chat = {
      ...header,
      messages: async (from, to) => {
        const tail = await call<{ from: number; items: Message[] }>('chat.messages', [], event);
        history = [...history.slice(0, tail.from), ...tail.items];
        return history.slice(from, to);
      },
      versions: (message) => call('chat.versions', [message], event),
      details: ({ id, version }) => call('chat.details', [{ id, version }], event),
      file: (id) => call('chat.file', [id], event),
      greeting: () => call<string | null>('chat.greeting', [], event),
      card: () => call<Hazelle.Card | null>('chat.card', [], event),
      cast: () => call('chat.cast', [], event),
      portraits: () => call('chat.portraits', [], event),
      state: {
        get: <T extends Json>(key: string) => overlaid<T>('writes', 'chat.state.get', key),
        set: (key, value) => { pending().writes.set(key, value); changed(); },
        delete: (key) => { pending().writes.set(key, undefined); changed(); },
      },
      variables: {
        get: (name) => overlaid<string>('variables', 'chat.variables.get', name),
        entries: async () => {
          const held = new Map(await call<[string, string][]>('chat.variables.entries', [], event));
          for (const layer of [...(event === undefined && pageSent ? [pageSent.variables] : []), current().variables]) {
            for (const [name, value] of layer) if (value === undefined) held.delete(name); else held.set(name, value);
          }
          return [...held];
        },
        set: (name, value) => { variable(name, String(value)); },
        delete: (name) => { variable(name, undefined); },
      },
      data: {
        get: <T extends Json>(key: string) => overlaid<T>('data', 'chat.data.get', key),
        set: (key, value) => { held(key, value); pending().data.set(key, value); changed(); },
        delete: (key) => { pending().data.set(key, undefined); changed(); },
        keys: async () => {
          const keys = new Set(await call<string[]>('chat.data.keys', [], event));
          for (const layer of [...(event === undefined && pageSent ? [pageSent.data] : []), current().data]) {
            for (const [key, value] of layer) {
              if (value === undefined) keys.delete(key);
              else keys.add(key);
            }
          }
          return [...keys];
        },
      },
      edit: (index, text) => { story(); pending().edits.set(index, text); changed(); },
      add: (role, text) => { story(); pending().added.push({ role, text }); changed(); },
      remove: (index) => { story(); pending().removed.add(index); changed(); },
      writeLore: ({ name, keys, text, always, on, secondaryKeys, selective, regex, caseSensitive, order, priority, position, folder }) => {
        pending().lore.set(name, { name, keys: [...keys], text, always, on, ...(secondaryKeys && { secondaryKeys: [...secondaryKeys] }), selective, regex, caseSensitive, order, priority, position, folder });
        changed();
      },
      model: (role, messages, { onText, signal, search, settings } = {}) => call('model', settings ? [role, messages, onText !== undefined, search === true, settings] : search ? [role, messages, onText !== undefined, true] : onText ? [role, messages, true] : [role, messages], event, signal, written(onText)),
      translate: (text, { language, onText, signal, role } = {}) => call('translate', [text, language ?? null, onText !== undefined, role ?? null], event, signal, written(onText)),
      embed: (texts, as, { signal } = {}) => call('embed', [texts, as ?? null], event, signal),
      decide: (input, questions, { role, signal } = {}) => call('decide', [input, questions, role ?? null], event, signal),
      draw: (picture, { role, signal } = {}) => call('draw', [picture, role ?? null], event, signal),
      speak: (text, { signal, parts, language, voice } = {}) => call('speak', [text, parts ?? null, language ?? null, voice ?? null], event, signal),
      voices: () => call('voices', [], event),
      fetch: (url, { method = 'GET', headers = {}, body, signal, follow } = {}) => call('fetch', [url, { method, headers, body: body ?? null, ...(follow && { follow }) }], event, signal),
      badge: (index, text) => { pending().badges.set(index, text); changed(); },
      // Bound to the chat, not the event: a picture often lands after its event has ended.
      picture: (at, bytes, options) => call('chat.picture', [header.id, at, bytes, options?.caption ?? null, options?.paragraph ?? null, options?.slot ?? '']),
      sketch: (at, options) => call('chat.sketch', [at, options?.paragraph ?? null, options?.slot ?? '', options?.shape ?? 'portrait'], event),
      tokens: (text) => call('tokens', [text], event),
      cbs: (text) => call('chat.cbs', [text], event),
      lore: (reserve) => call('lore', [reserve ?? null], event),
      lorebook: () => call('chat.lorebook', [], event),
      loreFolders: () => call('chat.loreFolders', [], event),
      loreFired: () => call('chat.loreFired', [], event),
      memory: () => call('chat.memory', [], event),
      requests: () => call('chat.requests', [], event),
      inlay: (name) => call('chat.inlay', [name], event),
      asset: (id) => call('chat.asset', [id], event),
      send: async (text) => { await landed(); return call('chat.send', [header.id, text]); },
      rendered: (at) => call('chat.rendered', [header.id, at]),
      editCard: (edit, cast) => call('chat.card.edit', [header.id, edit, cast ?? null]),
      editPortraits: (portraits, cast) => call('chat.portraits.edit', [header.id, portraits, cast ?? null]),
      setup: () => call('chat.setup', [], event),
      ask: (question) => call('ask', [question], event),
      say: (text, tone = 'normal') => fire('say', [tone, text], event),
      undoable: async (text, undo) => {
        if (event !== undefined) throw new Error('An event ends before a press could reach it: offer 되돌리기 from a page or a frame');
        const key = ++calls;
        undos.set(key, undo);
        try { await call('undoable', [text, key]); }
        catch (error) { undos.delete(key); throw error; }
      },
      progress: (text) => fire('progress', [text], event),
      openPage: () => fire('chat.open', [], event),
    };
    if (event !== undefined) events.set(chat, event);
    return chat;
  };

  // Each read is asked of the chat by its id, since no event and no page holds it.
  const readOf = (header: ChatHeader): Hazelle.ChatRead => {
    const ask = <T>(method: Method, ...args: unknown[]) => call<T>('read', [header.id, method, args]);
    return {
      ...header,
      messages: async (from, to) => (await ask<{ items: Message[] }>('chat.messages')).items.slice(from, to),
      greeting: () => ask('chat.greeting'),
      card: () => ask('chat.card'),
      cast: () => ask('chat.cast'),
      lorebook: () => ask('chat.lorebook'),
      loreFolders: () => ask('chat.loreFolders'),
      memory: () => ask('chat.memory'),
      setup: () => ask('chat.setup'),
      portraits: () => ask('chat.portraits'),
      inlay: (name) => ask('chat.inlay', name),
      asset: (id) => ask('chat.asset', id),
      versions: (message) => ask('chat.versions', message),
      details: ({ id, version }) => ask('chat.details', { id, version }),
      file: (id) => ask('chat.file', id),
      state: { get: (key) => ask('chat.state.get', key) },
      variables: { get: (name) => ask('chat.variables.get', name), entries: () => ask('chat.variables.entries') },
      data: { get: (key) => ask('chat.data.get', key), keys: () => ask('chat.data.keys') },
    };
  };

  const dispatch = async (event: EventName, args: unknown[]) => {
    let result: unknown;
    for (const handler of handlers.get(event) ?? []) result = await handler(...args as never[]);
    return result;
  };
  const failed = (id: number, error: unknown) => send({ kind: 'failed', id, message: errorMessage(error), ...lineOf(error) });

  port.onmessage = ({ data }: MessageEvent<Down>) => {
    if (closed) return;
    if (data.kind === 'ping') return send({ kind: 'pong' });
    if (data.kind === 'answer') {
      // Call zero acknowledges a page flush; keep its overlay until the host has applied the write.
      if (data.call === 0 && pageSent) {
        pageSent = null;
        if (!data.ok) failed(0, data.value);
        flushPage();
        return;
      }
      const waiter = waiting.get(data.call);
      if (!waiter) return;
      waiting.delete(data.call);
      if (data.ok) waiter.resolve(data.value);
      else waiter.reject(new Error(String(data.value)));
      return;
    }
    if (data.kind === 'part') { waiting.get(data.call)?.part?.(data.from, data.text); return; }
    if (data.kind === 'load') {
      if (load) return;
      load = data;
      if (data.console) {
        const real = LOG_LEVELS.map((level) => console[level]);
        LOG_LEVELS.forEach((level, at) => {
          console[level] = (...args: unknown[]) => {
            real[at]!(...args);
            send({ kind: 'log', level, text: args.map(worded).join(' ').slice(0, TOOL_LOG_CHARS) });
          };
        });
        quiet = () => LOG_LEVELS.forEach((level, at) => { console[level] = real[at]!; });
      }
      const storage: Hazelle.Storage<Hazelle.Json | Hazelle.Binary> = {
        get: (key) => call('storage.get', [key]),
        set: (key, value) => call('storage.set', [key, value]),
        delete: (key) => call('storage.delete', [key]),
        keys: () => call('storage.keys', []),
        onChange: (listener) => { storageListeners.add(listener); return () => { storageListeners.delete(listener); }; },
      };
      const api: Hazelle.Api = {
        api: 1,
        tool: { name: data.manifest.name, author: data.manifest.author, displayName: data.manifest.displayName, version: data.manifest.version },
        context: data.role,
        limits: handedLimits(),
        on: (event, handler) => {
          if (data.role === 'page' && event !== 'message') throw new Error('Only message listeners run on a page');
          const list = handlers.get(event) ?? [];
          handlers.set(event, [...list, handler as (...args: never[]) => unknown]);
          if (loaded) send({ kind: 'loaded', listens: [...handlers.keys()] });
        },
        storage,
        assets: {
          save: (bytes) => call('assets.save', [bytes]),
          read: (name) => call('assets.read', [name]),
        },
        settings: () => call<Settings>('settings', []),
        setSetting: (key, value) => call('settings.set', [key, value]),
        account: () => call('account', []),
        chats: (character) => call('chats', [character]),
        read: async (chat) => readOf(await call<ChatHeader>('read', [chat, 'frame.chat', []])),
        modules: () => call('modules', []),
        libraryModules: () => call('libraryModules', []),
        saveModule: (file, pictures = []) => call('module.save', [file, pictures]),
        setModuleAlways: (id, on) => call('module.always', [id, on]),
        post: (data) => fire('post', [data]),
        page: data.role === 'page' ? { chat: data.chat && chatOf(data.chat), theme: data.theme, colors: data.colors!, close: () => fire('page.close', []) } : null,
        frame: data.role === 'frame' ? {
          storage,
          createInlay: (chat, bytes, label) => call('frame.inlay', [chat.id, bytes, label], events.get(chat)),
          inlayPermission: () => call('frame.inlayPermission', []),
          request: async (chat, url, { method = 'GET', headers = {}, body, signal, follow }) => {
            const answer = await call<Hazelle.FetchAnswer<MessagePort | ArrayBuffer>>('fetch', [url, { method, headers, body: body ?? null, follow }, true], events.get(chat), signal);
            if (!answer.ok) return answer;
            return { ...answer, body: answer.body instanceof MessagePort ? readBytes(answer.body, signal) : null };
          },
          chat: async () => { const header = await call<ChatHeader | null>('frame.chat', []); return header && chatOf(header); },
          show: () => fire('frame.show', []),
          hide: () => fire('frame.hide', []),
          menu: (items) => fire('frame.menu', [items]),
          actions: (items) => call('frame.actions', [items]),
          functions: (items) => call('frame.functions', [items]),
          blocked: (directive, origin) => fire('frame.blocked', [directive, origin]),
          missing: (name) => fire('frame.missing', [name]),
          layer: (takes, shows) => {
            if (!isLayerBoxes(takes) || !isLayerBoxes(shows)) throw new Error(`A layer takes at most ${LIMITS.layerBoxes.value} boxes in each list, each four finite numbers`);
            fire('frame.layer', [takes, shows]);
          },
          missed: (what) => fire('frame.missed', [what]),
          layered: (listener) => { layered = listener; },
          pressed: (listener) => { pressed = listener; },
          rendered: (chat, at) => call('frame.rendered', [chat, at]),
          place: (chat, row, node) => call('frame.place', [chat, row, node]),
          composer: (chat) => call('frame.composer', [chat]),
          room: (chat, row, height) => call('frame.room', [chat, row, height]),
          roomed: (listener) => { roomed = listener; },
          redrawn: (listener) => { redrawn = listener; },
          tell: (plugin, channel, data) => call('frame.tell', [plugin, channel, data]),
          heard: (listener) => { heard = listener; },
          look: () => call('frame.look', []),
        } : null,
      };
      void Promise.resolve().then(() => execute(data.code, api)).then(() => {
        loaded = true;
        send({ kind: 'loaded', listens: [...handlers.keys()] });
      }, (error: unknown) => send({ kind: 'load-failed', message: errorMessage(error), ...lineOf(error) }));
      return;
    }
    if (!load) return;
    if (data.kind === 'storage') {
      for (const listener of storageListeners) void Promise.resolve().then(() => listener(data.keys)).catch((error: unknown) => failed(0, error));
      return;
    }
    if (data.kind === 'message') { void dispatch('message', [data.data]).catch((error: unknown) => failed(0, error)); return; }
    if (data.kind === 'settings') { void dispatch('settings', [data.values]).catch((error: unknown) => failed(0, error)); return; }
    if (data.kind === 'undo') {
      const undo = undos.get(data.key);
      undos.delete(data.key);
      if (undo) void Promise.resolve().then(undo).catch((error: unknown) => failed(0, error));
      return;
    }
    if (data.kind === 'layer') { layered?.(data.on, data.theme); return; }
    if (data.kind === 'press') { pressed?.(data.press); return; }
    if (data.kind === 'redrawn') { redrawn?.(); return; }
    if (data.kind === 'roomed') { roomed?.(data.rooms); return; }
    if (data.kind === 'heard') { heard?.(data.from, data.channel, data.data); return; }
    if (data.kind === 'open') { void dispatch('open', []).catch((error: unknown) => failed(0, error)); return; }
    if (data.kind === 'event') {
      const pending = buffer();
      const chat = data.chat && chatOf(data.chat, data.id, pending, STORY_LOCKED.has(data.event), QUIET.has(data.event));
      const args = {
        reply: [chat, data.reply], writing: [chat, data.writing], replying: [chat, data.text, data.turning], sending: [chat, data.text, data.turning], requesting: [chat, data.messages, data.turning], wiring: [chat, data.body, data.wire], calling: [chat, data.messages, data.role],
        translating: [chat, data.messages], translated: [chat, data.text], showing: [chat, data.shown], prompt: [chat, data.turn],
        change: [chat, data.change], branch: [chat, data.from], menu: [chat, data.item], action: [chat, data.item, data.message], illustrate: [chat, data.ask], illustrating: [chat, data.ask], input: [chat, data.item, data.text], tool: [chat, data.name, data.args, data.turning],
      }[data.event as string] ?? [chat];
      const answer = (value: unknown) => data.event === 'prompt' ? (value as Hazelle.PromptAnswer | undefined) ?? null : ANSWERS.has(data.event) && value !== null ? value as ToolOutcome['value'] : undefined;
      // The host checks the answer's shape; one the port cannot carry fails the event here.
      void dispatch(data.event, args).then((value) => send({ kind: 'done', id: data.id, outcome: outcome(pending, answer(value)) })).catch((error: unknown) => failed(data.id, error));
    }
  };
  port.start();
  return () => {
    closed = true;
    quiet();
    port.onmessage = null;
    port.close();
    for (const waiter of waiting.values()) waiter.reject(new Error('closed'));
    waiting.clear();
    storageListeners.clear();
    handlers.clear();
    undos.clear();
  };
}

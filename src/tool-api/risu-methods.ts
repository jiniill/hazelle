// Upstream RisuaiPluginAPI names plus risuFetch and the registerPluginUnload alias. Scan aliases as properties of any object
// so unsupported calls remain discoverable.
export const RISU_NAMES: readonly string[] = [
  'addPluginChannelListener', 'addProvider', 'addRisuChatListener', 'addRisuReplacer', 'addRisuScriptHandler', 'addTTSPostprocessor', 'addTTSPreprocessor',
  'alert', 'alertConfirm', 'alertError', 'apiVersion', 'apiVersionCompatibleWith', 'changeColorScheme', 'changeTextTheme', 'checkCharOrder', 'createInlay', 'createMutationObserver', 'getArg', 'getArgument',
  'getChar', 'getCharacter', 'getCharacterFromIndex', 'getChatFromIndex', 'getColorScheme', 'getCurrentCharacterIndex', 'getCurrentChatIndex',
  'getCurrentLorebookEntries', 'getDatabase', 'getFetchLogs', 'getLocalPluginStorage', 'getRootDocument', 'getRuntimeInfo', 'getTextTheme',
  'getTranslationCache', 'hideContainer', 'installPlugin', 'loadPlugins', 'log', 'nativeFetch', 'onUnload', 'parseRisuChat', 'pluginStorage', 'postPluginChannelMessage',
  'readImage', 'readInlay', 'registerBodyIntercepter', 'registerButton', 'registerMCP', 'registerPluginUnload', 'registerSetting', 'removeRisuChatListener', 'removeRisuReplacer',
  'removeRisuScriptHandler', 'requestPluginPermission', 'risuFetch', 'runLLMModel', 'safeLocalStorage', 'saveAsset', 'saveSecretHeader',
  'searchTranslationCache', 'sendChat', 'setArg', 'setArgument', 'setChar', 'setCharacter', 'setCharacterToIndex', 'setChatPanel', 'setChatToIndex', 'setColorScheme',
  'setCustomTextTheme', 'setDatabase', 'setDatabaseLite', 'showContainer', 'unregisterBodyIntercepter', 'unregisterMCP', 'unregisterUIPart', 'unwarpSafeArray',
];
// Whether Risu itself answers a name (`name:part` by its name): one it lacks fails there as it does here.
const UPSTREAM = new Set(RISU_NAMES);
export const risuHas = (name: string) => UPSTREAM.has(name.split(':')[0]!);
// Keep adapter mappings (src/sandbox/risu.ts) and import diagnostics in sync through this set only. A name added changes
// how an installed plugin reads: raise TOOL_READER (engine/import/risu-plugin).
export const RISU_MAPPED: ReadonlySet<string> = new Set([
  'showContainer', 'hideContainer', 'registerButton', 'registerSetting', 'unregisterUIPart', 'onUnload', 'registerPluginUnload', 'log',
  'pluginStorage', 'getLocalPluginStorage', 'safeLocalStorage', 'getArgument', 'getArg', 'requestPluginPermission',
  'getCharacter', 'getChar', 'getCurrentCharacterIndex', 'getCurrentChatIndex', 'getChatFromIndex', 'setChatToIndex',
  'runLLMModel', 'addRisuReplacer', 'removeRisuReplacer', 'addRisuChatListener', 'removeRisuChatListener',
  'addRisuScriptHandler', 'removeRisuScriptHandler', 'getDatabase', 'getCurrentLorebookEntries', 'getCharacterFromIndex', 'setArgument', 'setArg',
  'unwarpSafeArray', 'nativeFetch', 'risuFetch', 'getRuntimeInfo', 'saveAsset', 'readImage', 'sendChat', 'getRootDocument',
  'apiVersion', 'apiVersionCompatibleWith', 'checkCharOrder', 'setCharacter', 'setChar', 'setCharacterToIndex', 'setDatabase', 'setDatabaseLite',
  'readInlay', 'createInlay', 'parseRisuChat', 'getTranslationCache', 'searchTranslationCache', 'alert', 'alertConfirm', 'alertError', 'createMutationObserver', 'getColorScheme',
  'registerMCP', 'unregisterMCP', 'setChatPanel', 'addPluginChannelListener', 'postPluginChannelMessage', 'getFetchLogs',
  'registerBodyIntercepter', 'unregisterBodyIntercepter',
]);
// addRisuReplacer kinds the adapter runs; another kind is missing as `addRisuReplacer:<kind>`.
export const RISU_REPLACERS: ReadonlySet<string> = new Set(['beforeRequest', 'afterRequest']);
// Permanently declined names return undefined, distinct from not-yet-mapped names (design §6.10).
// getRootDocument:place, :write and :listen are RISU_NODE_GAPS's, the app's own page past the chat's screen as a copy; character.chats
// a character's chats, while the user has not let the plugin read them (//@uses chats), and character.chats:whole more of
// one of them than the list holds, which getChatFromIndex reads; postPluginChannelMessage:closed a word to another plugin
// while the user has not let this one talk with others; getDatabase:plugins.script, .arguments and .realArg a plugin's
// code and settings, read off the database's list of plugins.
export const RISU_DECLINED: ReadonlySet<string> = new Set([
  'getRootDocument:place', 'getRootDocument:write', 'getRootDocument:listen', 'character.chats', 'character.chats:whole', 'addProvider', 'postPluginChannelMessage:closed',
  'getDatabase:plugins.script', 'getDatabase:plugins.arguments', 'getDatabase:plugins.realArg',
]);
// The members of Risu's SafeElement that a node of the chat's screen lacks or refuses (src/sandbox/layer.ts), each by the
// declined name it is told to 점검 by: it would place the app's page, write it or listen on it. Those of place only a
// node the app cannot find in its own drawing lacks. appendChild and prepend refuse only a node that would show put off
// a row (on the screen, its list or main) or on a row the open chat does not hold: put on a row, it is the plugin's box
// under that message (Hazelle.Frame room). A member Risu's own SafeElement lacks is no gap of Hazelle's and is told
// nowhere.
export const RISU_NODE_GAPS: ReadonlyMap<string, string> = new Map(Object.entries({
  place: ['getBoundingClientRect', 'getClientRects', 'clientHeight', 'clientWidth', 'clientTop', 'clientLeft'],
  write: ['appendChild', 'removeChild', 'replaceChild', 'replaceWith', 'prepend', 'remove', 'setTextContent', 'setInnerText', 'setStyle', 'setStyleAttribute', 'addClass', 'removeClass', 'setClassName', 'setInnerHTML', 'setOuterHTML', 'focus'],
  listen: ['addEventListener', 'removeEventListener'],
}).flatMap(([gap, names]) => names.map((name) => [name, `getRootDocument:${gap}`])));
// The keys Risu's getDatabase answers (its allowedDbKeys, read 2026-12-02) that Hazelle's builds none of (DATABASE in
// src/sandbox/risu.ts), each told to 점검 as `getDatabase:<key>` when asked for. Any other key Risu leaves out too, so it
// is no gap of Hazelle's and is told nowhere.
export const RISU_DATABASE_GAPS: ReadonlySet<string> = new Set([
  'pluginV2', 'pluginCustomStorage', 'temperature', 'askRemoval', 'frequencyPenalty', 'PresensePenalty', 'theme',
  'textTheme', 'lineHeight', 'seperateModelsForAxModels', 'seperateModels', 'customCSS', 'guiHTML', 'colorSchemeName',
]);
// Names Hazelle will never have, each with why, said by the error a call throws (src/sandbox/risu.ts).
export const RISU_ABSENT: ReadonlyMap<string, string> = new Map(Object.entries({
  'Hazelle\'s 음성 gives a plugin no step in a reading': ['addTTSPreprocessor', 'addTTSPostprocessor'],
  'Hazelle has no write-only secret store': ['saveSecretHeader'],
  'a plugin does not install or reload plugins in Hazelle': ['installPlugin', 'loadPlugins'],
  'Hazelle tells a plugin the app\'s colors (getColorScheme), not those of each kind of its prose': ['getTextTheme'],
  'the app\'s colors are the user\'s display settings in Hazelle': ['changeColorScheme', 'setColorScheme', 'changeTextTheme', 'setCustomTextTheme'],
}).flatMap(([reason, names]) => names.map((name) => [name, reason])));
// A name Hazelle will never answer, declined or absent, apart from one not mapped yet.
export const risuNever = (name: string) => RISU_DECLINED.has(name) || RISU_ABSENT.has(name);

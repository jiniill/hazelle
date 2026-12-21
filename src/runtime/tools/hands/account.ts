import { authorNote, type ChatScope } from '../../../engine/render';
import type { Chat, ChatSummary } from '../../../model/chat';
import type { Feature } from '../../../model/features';
import { indexFolders, isChatFolderOf, nest, type Folder, type FolderIndex, type FolderTree } from '../../../model/folders';
import type { Stored } from '../../../model/kinds';
import { live, ownOrder, type Backdrop, type Character, type Pictures } from '../../../model/library';
import { ORDER_ID } from '../../../model/order';
import { personaOrder, type Persona } from '../../../model/persona';
import { presetsOf, type SavedLook } from '../../../model/settings';
import type { SpeechRole, VoicePick } from '../../../model/speech';
import type { ToolManifest } from '../../../tool-api/manifest';
import type { ChatHeader } from '../../../tool-api/protocol';
import { accountSettings } from '../../account-settings';
import { limitsOf, sharedLoreScan } from '../../chat/chat-context';
import { translatorNotes, type SpeechSetup, type TranslateSetup } from '../../library/characters';
import { modulesAndPlugins, modulesOf, moduleUses } from '../../library/modules';
import { chatPersona } from '../../library/personas';
import { listedTitle } from '../../store/read-model';
import type { ObjectStore } from '../../store/store';
import { chatSpeech, chatTranslate, featuresOf } from '../../tasks/features';
import type { Ledger } from '../ledger';
import { moduleTold } from '../made';
import { loreSettingsOf } from './card';

type Reader = Pick<ObjectStore, 'get' | 'list'>;

const aliasOf = (alias: string | undefined) => alias?.trim() || null;

const personaOf = ({ id, value }: Stored<'persona'>) => ({ id, name: value.name, alias: aliasOf(value.alias), description: value.description, picture: value.picture });
export const personaLedger = {
  name: true, alias: true, description: true, picture: true, modules: true, folder: true,
  deleted: 'binned ones are left out', purging: 'binned ones are left out',
} satisfies Ledger<Persona>;

// A library's folders as handed: each with the folders it holds and then the ids of what it holds itself, under key;
// then the ids of what is in none.
function shelfOf<K extends 'characters' | 'personas'>(index: FolderIndex<{ id: string }>, key: K) {
  type Shelved = { id: string; name: string; folders: Shelved[] } & Record<K, string[]>;
  const folder = ({ id, value, children }: FolderTree): Shelved => ({ id, name: value.name, folders: children.map(folder), [key]: index.byFolder.get(id)!.direct.map((each) => each.id) }) as Shelved;
  return { folders: index.folders.map(folder), loose: index.loose.map((each) => each.id) };
}
export const folderLedger = {
  name: true, parent: 'handed as the shelves\' nesting; a chat\'s folder is told alone', of: 'the shelf it stands on', character: 'a chat folder is told on its chats',
} satisfies Ledger<Folder>;

// 사용처: the conversation prompts, characters and personas that turn a module on in their chats.
function usedIn(store: Reader, module: string): Hazelle.UsedIn {
  const { prompts, characters, personas } = moduleUses(store)(module);
  return { prompts: prompts.map(({ id, value }) => ({ id, name: value.name })), characters: characters.map(({ id }) => id), personas: personas.map(({ id }) => id) };
}

export function account(store: ObjectStore): Hazelle.Account {
  const { persona: current, modules: always = [] } = accountSettings(store);
  const characters = store.list('character').filter((each) => live(each));
  const personas = store.list('persona').filter((each) => live(each));
  const faces = new Map(store.list('avatar').map(({ parent, value }) => [parent, value.thumb]));
  const modules = new Set(modulesOf(store).map(({ id }) => id));
  return {
    loreSettings: loreSettingsOf(sharedLoreScan(store)),
    personas: personas.map((persona) => ({ ...personaOf(persona), current: persona.id === current, modules: (persona.value.modules ?? []).filter((id) => modules.has(id)) })),
    characters: characters.map(({ id, value }) => ({ id, name: value.card.name, alias: aliasOf(value.alias), picture: faces.get(id) ?? null, persona: value.persona ?? null })),
    shelf: shelfOf(ownOrder(store.get('order', ORDER_ID)?.value.ids ?? [], characters, nest(store.list('folder'), 'character'), ({ value }) => value), 'characters'),
    personaShelf: shelfOf(indexFolders(personas.toSorted((a, b) => personaOrder(a.value, b.value)), nest(store.list('folder'), 'persona'), ({ value }) => value.folder ?? null), 'personas'),
    plugins: modulesAndPlugins(store).plugins.map(({ module: { id, value }, manifest }) => ({
      id, name: manifest.name, displayName: value.name, version: manifest.version, description: manifest.description, author: manifest.author,
      always: always.includes(id), risu: manifest.risu !== undefined, talks: manifest.talks ?? [], on: usedIn(store, id),
    })),
  };
}
export const manifestLedger = {
  name: true, author: true, version: true, description: true, risu: true, talks: true,
  displayName: 'the library\'s name for it stands in its place', api: 'one version yet', uses: 'its grants are its own',
  page: 'its screens are its own', menu: 'its screens are its own', actions: 'its screens are its own', inputs: 'its screens are its own', composer: 'its screens are its own',
  illustrate: 'its controls are its own', settings: 'its settings are its own', functions: 'its tools are its own', models: 'its models are its own',
} satisfies Ledger<ToolManifest>;

// The user's modules, plugins left out (Hazelle.Api libraryModules).
export const libraryModules = (store: ObjectStore, maker: string): Promise<Hazelle.LibraryModule[]> =>
  Promise.all(modulesAndPlugins(store).modules.map(async (module) => ({ ...(await moduleTold(store, maker, module)), made: module.value.madeBy === maker, on: usedIn(store, module.id) })));

// Where a chat stands among its character's (Hazelle.Chat, Api chats): a folder gone or another character's is none.
function placed(store: Reader, { starred, folder, origin, character }: Chat): Pick<Hazelle.Chat, 'starred' | 'folder' | 'origin'> {
  const filed = folder === undefined ? null : store.get('folder', folder);
  return {
    starred: starred === true,
    folder: filed && isChatFolderOf(filed.value, character) ? { id: filed.id, name: filed.value.name } : null,
    origin: origin ? { id: origin.id, name: origin.name, after: origin.after, left: origin.left ?? null } : null,
  };
}
export const originLedger = { id: true, name: true, after: true, left: true, shared: 'how far the two held in common, a stored count' } satisfies Ledger<NonNullable<Chat['origin']>>;

// value: the chat as stored, or the one a new chat's screen holds before its first send.
export function header(store: Reader, chat: string, scope: Pick<ChatScope, 'card' | 'messages' | 'greeting'>, value: Chat = live(store.get('chat', chat))!.value): ChatHeader {
  const persona = chatPersona(store, value);
  return {
    id: chat,
    character: value.character === null || !scope.card ? null : { id: value.character, name: scope.card.name, nickname: scope.card.nickname, description: scope.card.description },
    persona: persona.kind === 'persona' ? personaOf(persona.persona) : null,
    length: scope.messages.length - (scope.greeting === null ? 0 : 1),
    title: listedTitle(store, chat, value),
    ...placed(store, value),
  };
}
const ROLE_SETUP = 'a layer of the picks: Setup.roles tells what each role comes to';
export const chatLedger = {
  title: true, character: true, persona: true, origin: true, folder: true, starred: true, prompt: true, note: true, features: true, webSearch: true,
  cast: true, variables: true, status: 'where its 상태창 starts, which no read tells', loreFolders: true, illustrateNote: true, memory: true, bookmarks: true,
  models: ROLE_SETUP, seed: 'a stored stamp', agents: 'the 에이전트 it stacks, which no read tells',
  sendsPrompt: 'a pick of a chat with no character, which no read tells', movedPictures: 'whether moved inlays go to the model, which no read tells', rooms: 'how the user left plugins\' rooms, the app\'s own',
  deleted: 'binned ones are left out', purging: 'binned ones are left out',
} satisfies Ledger<Chat>;

export const listedChat = (store: Reader, { id, chat, title, at, preview }: ChatSummary): Hazelle.ListedChat => ({ id, name: title, at, preview, ...placed(store, chat) });
export const summaryLedger = {
  id: true, chat: true, title: true, at: true, preview: true, count: 'read as length by Api read', order: 'the list\'s own sort key',
} satisfies Ledger<ChatSummary>;

// What chat.setup tells besides the chat's 삽화, models, modules and memory.
export function setupOf(store: ObjectStore, chat: Chat, scope: Pick<ChatScope, 'note' | 'prompt'>) {
  const persona = chatPersona(store, chat);
  const { translate, illustrate, speech, memory, mascot, preread, agents, status } = featuresOf(store, chat);
  const translating = chatTranslate(store, chat);
  const reading = chatSpeech(store, chat);
  const character = chat.character === null ? null : live(store.get('character', chat.character))?.value ?? null;
  return {
    persona: persona.kind === 'persona' ? persona.persona.id : null,
    limits: limitsOf(store, chat),
    authorNote: authorNote(scope.note, scope.prompt),
    features: { translate, illustrate, speech, memory, mascot, preread, agents, status },
    webSearch: chat.webSearch === true,
    translate: {
      replies: translating.replies, input: translating.input, reverse: translating.reverse, original: translating.original, beforeDisplay: translating.ofSource,
      replyLanguage: translating.replyLanguage, inputLanguage: translating.inputLanguage, note: translatorNotes(store, chat.character),
    },
    speech: {
      auto: reading.auto, parts: reading.parts ?? null, original: reading.as?.kind === 'original', language: reading.as?.kind === 'language' ? reading.as.language : null,
      voice: reading.voice?.name ?? null, narrator: reading.narrator?.name ?? null, speakers: (reading.roles ?? []).map(({ name, voice }) => ({ name, voice: voice.name })),
    },
    character: character && {
      botStyle: character.decor !== false,
      pictures: { fold: character.pictures?.fold !== false, peek: character.pictures?.peek ?? null, widest: character.pictures?.widest ?? null },
      look: presetsOf(accountSettings(store)).find(({ id }) => id === character.look)?.name ?? null,
      backdrop: { shown: character.backdrop?.off !== true, veil: character.backdrop?.veil ?? null, blur: character.backdrop?.blur ?? null },
      keepThoughts: character.keepThoughts === true,
      editCard: character.cardWrites ?? null,
      editScripts: character.scriptWrites ?? null,
      botModels: character.botModels ?? null,
    },
  } satisfies Omit<Hazelle.Setup, 'illustrate' | 'models' | 'roles' | 'modules' | 'prompt' | 'memory'>;
}
export const featureLedger = { translate: true, illustrate: true, speech: true, memory: true, mascot: true, preread: true, agents: true, status: true } satisfies Ledger<Record<Feature, boolean>>;
export const translateLedger = {
  replies: true, input: true, reverse: true, original: true, ofSource: true, replyLanguage: true, inputLanguage: true,
  prompt: 'which 번역 프롬프트, not handed yet', model: ROLE_SETUP, own: 'which layer holds them, not what they hold',
} satisfies Ledger<TranslateSetup>;
export const speechLedger = {
  auto: true, parts: true, as: true, voice: true, narrator: true, roles: true,
  model: ROLE_SETUP, own: 'which layer holds them, not what they hold', voices: 'told resolved as voice, narrator and roles',
} satisfies Ledger<SpeechSetup>;
export const voiceLedger = { name: true, id: 'the provider\'s own id', connection: 'a connection id' } satisfies Ledger<VoicePick>;
export const roleLedger = { name: true, voice: true } satisfies Ledger<SpeechRole>;
const CHARACTER_SETUP = 'a layer of its chats\' settings: Setup tells what they come to';
export const characterLedger = {
  card: true, alias: true, persona: true, folder: true, translatorNote: true, origin: true, modules: true, loreFolders: true,
  decor: true, pictures: true, look: true, backdrop: true, keepThoughts: true, cardWrites: true, scriptWrites: true, botModels: true,
  ownTranslate: CHARACTER_SETUP, ownIllustrate: CHARACTER_SETUP, ownSpeech: CHARACTER_SETUP, voices: CHARACTER_SETUP, features: CHARACTER_SETUP,
  toggles: 'the values its chats read, told as each toggle\'s value', changed: 'a stored stamp', cardTranslations: 'a cache of the card\'s texts translated', openingTranslations: 'a cache of its greetings translated',
  risu: 'the RisuAI id a move matches it by', agents: 'the 에이전트 its chats stack, which no read tells', stateShown: '상태창, an experiment', statusScripts: '상태창, an experiment',
  deleted: 'binned ones are left out', purging: 'binned ones are left out',
} satisfies Ledger<Character>;
export const picturesLedger = { fold: true, peek: true, widest: true } satisfies Ledger<Pictures>;
export const backdropLedger = { off: true, veil: true, blur: true } satisfies Ledger<Backdrop>;
export const lookLedger = { name: true, id: 'a stored id', look: 'its colours and type, the app\'s own' } satisfies Ledger<SavedLook>;

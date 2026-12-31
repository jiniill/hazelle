declare const hazelle: Hazelle.Api;
declare namespace Hazelle {
  type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
  type Role = 'user' | 'char';
  // One model call that wrote a reply, as the reply's 정보 tells it. input, cached (the part of input read from the
  // provider's cache) and output are token counts, null where the provider told none. cost: null while it is not known;
  // estimated: counted from the catalog's price list, not told by the provider. ms: how long the call took.
  // connection: the name of the connection it went through, as it was named then. firstMs: how long its first text
  // took, null where none came. cacheWrite (the part of input written to the provider's cache) and reasoning (what the
  // model spent thinking) count as input does. tries: how many times it was sent, null for once or a count not kept.
  // discount: the cheaper lane the provider served it in (tier, as flex; batch; deferred), null for none. pdf: the earlier
  // conversation went as a PDF (PDF로 보내기). state: done; cut, stopped short, cut saying why; failed, error saying
  // why. finish: the provider's own word for how it ended, null where it named none. toolsRefused: the model refused
  // the plugins' tools (//@tool), so the reply was asked for again without them.
  type MessageCall = {
    model: string; name: string; input: number | null; cached: number | null; output: number | null; cost: { unit: 'usd' | 'credit'; amount: number; estimated: boolean } | null; ms: number;
    connection: string; firstMs: number | null; cacheWrite: number | null; reasoning: number | null; tries: number | null; discount: 'tier' | 'batch' | 'deferred' | null; pdf: boolean;
    state: 'done' | 'cut' | 'failed'; cut: Cut | null; finish: string | null; error: CallError | null; toolsRefused: boolean;
  };
  // Why a reply stopped short, as its 정보 tells it: at the reply's length (length), its stream broke off unfinished
  // (broken), the user's 멈추기 (stopped), the provider refused the rest (refused), it went round in a repeat (repeated).
  type Cut = 'length' | 'broken' | 'stopped' | 'refused' | 'repeated';
  // Why a call failed, never in the provider's own words. refused, relay, app: the app, its relay or its server
  // refused it, code naming why. provider: the provider failed it, status the HTTP status it refused the request with,
  // null where the reply broke off. bad-event: the provider sent what could not be read. network: the connection broke
  // while the reply came. offline: the device was offline. no-token: there was no sign-in token to send it with. pool:
  // the connection's pool held no account for it.
  type CallError = { kind: 'refused' | 'relay' | 'app' | 'provider' | 'bad-event' | 'network' | 'offline' | 'no-token' | 'pool'; code: string | null; status: number | null };
  // index excludes the greeting and is zero-based, as in Lua. id stays stable across versions.
  // text is prompt-rendered; raw is pre-script/CBS text, matching Risu chat data.
  // translation: the version's own, as 번역 shows it, null when it has none; sent: the message went out translated, so
  // its text is the user's own words and raw the translation sent. language: the language it went out in, null where
  // it was not sent so. cut: it stopped short (번역 잘림). outdated: the message was edited after it was translated
  // (원문 수정됨). of: what it translates, the message as shown or its text before its display, whose scripts then run
  // over the translation.
  // calls: the calls that wrote this version, in order: one, or more where a reply was continued; none for a message
  // no model wrote here.
  // edited: the user rewrote it by hand, so its calls are those of the reply before. versions: how many versions the
  // message holds now (its ‹ ›), and shown: which of them the screen shows now, from 0; 0 and -1 for a message deleted
  // since it was read. bookmark: the user's 북마크 on it, with the name they gave it, null where none. badge: this
  // tool's own badge on this version, null where it put none.
  interface Message {
    index: number; id: string; version: string; role: Role; text: string; raw: string; time: number;
    translation: { text: string; sent: boolean; language: string | null; cut: boolean; outdated: boolean; of: 'shown' | 'source' } | null; calls: MessageCall[];
    edited: boolean; versions: number; shown: number; bookmark: { name: string | null } | null; badge: string | null;
  }
  // A version of a message as Chat.versions gives it: what Message tells, with raw its text as stored. greeting: a
  // greeting's place among the card's greetings as it holds them now, 0 for Card greeting and n for alternates[n - 1];
  // null for any other message, a greeting a model wrote, or one the card no longer holds.
  type MessageVersion = Pick<Message, 'version' | 'raw' | 'time' | 'edited' | 'translation' | 'calls'> & { greeting: number | null };
  // id: the message's. shown: which of its versions the screen shows, from 0.
  type Versions = { id: string; shown: number; versions: MessageVersion[] };
  // What a version holds beyond Message (Chat.details), as its screen and 응답 정보 show it.
  // reasoning: what the model thought before it wrote (추론), null where it sent none. unpolished: the reply as the model
  // wrote it before 다듬기 (a post agent) rewrote it, as 다듬기 전 응답 보기 shows it, null where nothing rewrote it; not Message
  // raw, which is the text as stored, before scripts. direction: what the reply alone was asked, sent last in its
  // request and kept in no message (다음 응답에서 다루기), null where nothing was. search: its web search over every call that wrote it, each query
  // and page once, billed the searches charged (null where the provider told none); null where it searched none.
  // beside: the calls made with the reply that did not write it, as 응답 정보 lists them. tools: the //@tool calls it made
  // (ToolCall). pictures: under it, by paragraph and oldest first. readings: 음성's readings of it, each of its text or
  // its translation, language the one it was put into first, null where it was read as written; Chat.file reads one by
  // its id. mascot: the 마스코트's line on it, with its name and face, null where none.
  interface MessageDetails {
    reasoning: string | null; unpolished: string | null; direction: string | null; search: { queries: string[]; sources: Source[]; billed: number | null } | null;
    beside: BesideCall[]; tools: ToolCall[]; pictures: MessagePicture[]; readings: { id: string; of: 'text' | 'translation'; language: string | null; type: string }[];
    mascot: { name: string; face: string; line: string } | null;
  }
  // agent: an agent's call, by its name and stage; note: what a pre agent left for the reply; memory: what the agent
  // keeps for the next turn, as the user may have changed it; each null where none. preread: 미리 읽기's, material and
  // brief the earlier conversation's tokens before and after it was shortened (o200k estimates), saved what that saved
  // (negative where it cost more), null where unknown. reused: taken from the version this one replaced, at no new
  // charge, call being that one's. translation: the translation's, none for one written by hand.
  type BesideCall =
    | { kind: 'agent'; name: string; stage: 'pre' | 'post'; call: MessageCall; reused: boolean; note: string | null; memory: string | null }
    | { kind: 'preread'; call: MessageCall; reused: boolean; material: number; brief: number; saved: MessageCall['cost'] }
    | { kind: 'translation'; call: MessageCall };
  // A //@tool call the model made while it wrote a reply, in the order made. call: which of the version's calls
  // (Message calls) made it, from 0. self: this tool's own, by the name its header gives it, with its arguments (null
  // where they were no JSON object, so it never ran) and the text that answered it (null where it never ran); other:
  // another plugin's, told only as there; unknown: one whose plugin is not known, of a reply saved before that was
  // kept or picked up after a reload.
  type ToolCall =
    | { by: 'self'; call: number; name: string; args: { [key: string]: Json } | null; result: string | null }
    | { by: 'other' | 'unknown'; call: number };
  // paragraph: the one it follows, counted as Chat.picture counts them. id: what Chat.file reads it by. by: app, a
  // picture of the chat's 삽화, with what its scene writer set (scene, in the image model's tags; x and y where a
  // figure stands, 0 to 1 from the top left), what went to the image model (sent, a setting null where the picture
  // kept none) and the scene writer's call, null for a scene the user wrote; self, this tool's own (Chat.picture);
  // other, another plugin's, told only as there.
  type MessagePicture =
    | { by: 'app'; id: string; paragraph: number; type: string; scene: PictureScene; sent: PictureSent; call: MessageCall | null }
    | { by: 'self'; id: string; paragraph: number; type: string; width: number; height: number; slot: string | null; caption: string | null }
    | { by: 'other'; paragraph: number };
  type PictureScene = { shape: 'portrait' | 'landscape' | 'square'; setting: string; framing: string; characters: { name: string; look: string; outfit: string; action: string; x: number; y: number }[] };
  // What went to the image model: the prompts and the figures, each with its center, and the picture as drawn.
  type PictureSent = DrawnPicture & { prompt: string; negative: string; characters: Required<DrawCharacter>[] };
  type At = { index: number; id: string; version: string };
  // What a reply is, as the turn that writes it began. new: a reply after the last message, to a message sent or to
  // 응답 받기. regenerate: another version of a reply (다시 생성). continue: a version written on after its own text (이어
  // 쓰기, or 다시 시도 of a continuation that failed), whose text and reasoning start as those it continues. retry: a
  // failed version written again in its place (다시 시도).
  type ReplyKind = 'new' | 'regenerate' | 'continue' | 'retry';
  // The turn an event of a turn is told in. reply: where its reply will stand once saved, which the story does not hold
  // yet. by: who began it: the user, a plugin (Chat.send), 오토파일럿, or the app, which writes on once by itself after
  // a reply cut at its length; null for a reply picked up after a reload.
  type Turning = { kind: ReplyKind; by: 'user' | 'plugin' | 'autopilot' | 'app' | null; reply: At };
  // A reply saved (Events.reply). cut: why it stopped short, null for a reply that ended whole. A reply that failed is
  // told by no reply event.
  type Replied = At & { kind: ReplyKind; cut: Cut | null };
  // cache marks the end of a prefix the provider caches, where the model called has its cache on; a request keeps at
  // most four, the first three and the last.
  interface ModelMessage { role: 'system' | 'user' | 'assistant'; content: string; cache?: true }
  // A message of chat.model. pictures: what the model looks at with a user message, as chat.asset and chat.inlay
  // give them (PNG, JPEG, GIF, WebP or AVIF bytes), at most 100 in a call, past which it throws; one too large for a
  // provider is sent smaller.
  interface AskedMessage extends ModelMessage { pictures?: Uint8Array[] }
  // Retaining message on a replacement request message preserves its pictures.
  interface RequestMessage extends ModelMessage { message?: string }
  // A message about to be shown; at: null for the greeting. translated: text is the message's translation, which the
  // screen shows in its place.
  type Shown = { at: At | null; text: string; translated: boolean };
  // flood: past 20 model, translate, embed, decide, draw, speak and fetch calls a minute in the chat, its bot's scripts
  // and every tool counted together, whether a call leaves through the server or from the browser (브라우저 직접 요청); a
  // reading counts each stretch it is read in, and a fetch to a service on the user's device (이 기기의 서비스) is not
  // counted. A tool the user let take the chat's 삽화 or memory is counted apart there, past 240 of its own calls a minute.
  type ModelRefusal = 'not-allowed' | 'not-declared' | 'no-model' | 'flood' | 'failed';
  // sources: the pages a reply that searched the web cites, each once, in its order; absent where it searched none.
  // calls: the calls that answered, as Message calls tells them. no-vision: a message holds pictures and the model
  // called reads none. no-search: search was asked of a model that searches no web. unsupported: a setting asked
  // (ModelSettings) the model is known not to take, or not as given; code names it. too-large: the pictures, each as
  // sent, come to more than 30,000,000 bytes of base64 together. Each of these four sent nothing. code: with failed,
  // the cause as the app names it (a refusal's code such as too-many-bot-calls, or provider, network, offline, …;
  // chat.translate's prompt-missing, profile-missing, …).
  type ModelAnswer = { ok: true; text: string; sources?: Source[]; calls: MessageCall[] } | { ok: false; reason: ModelRefusal | 'no-vision' | 'no-search' | 'unsupported' | 'too-large'; code?: string };
  // A page the web search found: its address and its title, null where the provider gave none.
  type Source = { url: string; title: string | null };
  // Settings for one chat.model call, laid over the 설정 묶음 of the model called, each under the name and in the range
  // the 묶음 shows: maxTokens the most tokens of the reply; stop the texts it stops at; reasoning off, an effort level
  // (low, medium, high, … as the model names them), a budget in tokens, or adaptive. The 묶음's seed never reaches a
  // plugin's call; a seed given here does. A model whose settings the app does not know is sent them as given.
  type ModelSettings = {
    temperature?: number; topP?: number; topK?: number; minP?: number; frequencyPenalty?: number; presencePenalty?: number; repetitionPenalty?: number;
    seed?: number; maxTokens?: number; stop?: string[]; reasoning?: 'off' | { effort: string } | { budget: number } | { adaptive: true; effort?: string }; verbosity?: 'low' | 'medium' | 'high';
  };
  // model: the embedding model that made the vectors; vectors from another model cannot be compared with them.
  // too-large: past what one call takes, checked before anything is sent: at most 64 texts (code too-many-texts), each
  // at most 8,192 tokens (code text-too-long).
  type EmbedAnswer = { ok: true; model: string; vectors: number[][] } | { ok: false; reason: ModelRefusal | 'too-large'; code?: 'too-many-texts' | 'text-too-long' };
  // A question a decision model answers without writing: instructions say what is asked of the input. noul: a yes or
  // no, criteria wording each side where the instructions alone do not. choice: one of 2 to 255 options, each an id and
  // what it means. score: a level of a rubric of 2 to 10, lowest first.
  type DecideQuestion =
    | { type: 'noul'; instructions: string; criteria?: { true: string; false: string } }
    | { type: 'choice'; instructions: string; criteria: { [option: string]: string } }
    | { type: 'score'; instructions: string; criteria: string[] };
  // noul: the probability of yes, 0 to 1. choice: the likeliest option's id, and every option's probability. score:
  // the probability-weighted level, counted from 0 (1.2 lies between the second and the third), and each level's
  // probability in the rubric's order.
  type Decision =
    | { type: 'noul'; noul: number }
    | { type: 'choice'; choice: string; probabilities: { [option: string]: number } }
    | { type: 'score'; score: number; probabilities: number[] };
  // answers: one for each question, under the question's id. model: the decision model that answered.
  type DecideAnswer = { ok: true; model: string; answers: { [id: string]: Decision } } | { ok: false; reason: ModelRefusal };
  // A picture asked of the chat's image model (삽화's) in the tags or words that model takes, which Setup
  // illustrate.model names. shape: portrait when absent. seed: 0 to 4294967295.
  // size, steps (1 or more), scale (the prompt guidance, 0 or more), rescale (0 to 1), sampler and seed each stand over
  // what the user set for 삽화 (Setup illustrate picture), and one left out keeps the user's, a seed unset there being
  // a new one each picture: a look's own settings go with its tags. large, or more steps than the model draws free,
  // makes a picture that costs. A sampler the model does not take fails with the code
  // unknown-sampler; a model that fixes a setting draws with its own. width and height, whole pixels given together,
  // stand in place of shape and size; a picture of a size the model does not take fails as its provider answers it.
  // characters: the figures of the picture, as many as the model places (Setup illustrate.characters; more fail with
  // the code too-many-characters), each in tags of its own so that one's hair, clothes and pose are not drawn on
  // another; prompt then holds what is not theirs (how many they are, the place, the framing).
  // options: generation parameters of the image model's provider, by the provider's own names and as it takes them,
  // for a request written for the model Setup illustrate.model names (NovelAI: noise_schedule, dynamic_thresholding,
  // …); each stands over what the app would send under that name. One the request's other fields already set (the
  // size, steps, scale, rescale, sampler, seed, the prompts and the figures) fails with the code owned-option. A
  // picture with an option the app does not know to cost nothing counts as one that costs.
  type DrawRequest = {
    prompt: string; negative?: string; characters?: DrawCharacter[]; shape?: 'portrait' | 'landscape' | 'square';
    size?: 'normal' | 'large'; width?: number; height?: number;
    steps?: number; scale?: number; rescale?: number; sampler?: string; seed?: number;
    options?: { [name: string]: Json };
  };
  // center: where the figure stands, 0 to 1 from the top left. With no figure of the picture given one, the model
  // places them itself (NovelAI's AI's Choice); one given none among others that are stands in the middle.
  type DrawCharacter = { prompt: string; negative?: string; center?: { x: number; y: number } };
  // costs: the picture is not known to cost nothing, and the chat's 삽화 draws such a picture only when asked. why:
  // with costs, what the connection found: plan (its plan draws none free), size or steps (past the free band, whose
  // pixels are normal's at the most: Setup illustrate sizes), options (one not known to be free), allowance (the free
  // allowance is used up), unknown (it cannot say).
  // code: with failed, why the app or the model's connection refused the request (too-many-characters,
  // unknown-sampler, …); absent where the provider failed it. cause: with failed where the provider failed it or none
  // reached it, what the app's own notice says of it: key (the key is wrong or lacks the right), balance (credit or a
  // limit ran out), missing (no such address or model), busy (too many requests), server (the provider's server
  // failed), refused (refused otherwise), offline (nothing reached it, or its answer was cut), not-a-picture (its
  // answer held none). status: the HTTP status the provider answered with.
  // sent: the picture as it was drawn, after what the model fixes: its pixels, steps, scale, rescale and sampler (null:
  // the model's own) and the seed it was drawn with.
  type DrawAnswer =
    | { ok: true; type: string; bytes: Uint8Array; sent: DrawnPicture }
    | { ok: false; reason: ModelRefusal | 'costs'; code?: string; why?: 'plan' | 'size' | 'steps' | 'options' | 'allowance' | 'unknown'; cause?: DrawCause; status?: number };
  type DrawnPicture = { width: number; height: number; steps: number | null; scale: number | null; rescale: number | null; sampler: string | null; seed: number };
  type DrawCause = 'key' | 'balance' | 'missing' | 'busy' | 'server' | 'refused' | 'offline' | 'not-a-picture';
  // A text read aloud (Chat.speak) as one audio file, type its MIME type. no-model: the chat has no 음성 모델 that can
  // read. no-voice: no 목소리 is picked, or one is picked on another connection than that model's. code: with these
  // and failed, the cause as the app names it (no-voice, voice-elsewhere, undecided, unspoken, not-audio, …).
  type SpeakAnswer = { ok: true; type: string; bytes: Uint8Array } | { ok: false; reason: ModelRefusal | 'no-voice'; code?: string };
  // A voice as 목소리 lists it: id what chat.speak voice takes; labels what its provider says of it, where it does.
  type Voice = { id: string; name: string; labels: { gender?: string; accent?: string; age?: string } };
  // no-model: the chat has no 음성 모델 that can read (code no-speech-model, speech-model-gone). code: with failed, the
  // cause as the app names it.
  type VoicesAnswer = { ok: true; voices: Voice[] } | { ok: false; reason: 'not-allowed' | 'not-declared' | 'no-model' | 'failed'; code?: string };
  // refused: the relay or the app refused the call, code naming why (not-https, not-public, upstream-redirect,
  // upstream-not-api, relay-host-limit, relay-traffic-limit, …). A body is text, or bytes sent as they are, with POST
  // only. The Risu frame adapter sets follow for anonymous GETs. Native calls never follow a redirect.
  type FetchRefusal = 'not-allowed' | 'not-declared' | 'flood' | 'refused' | 'offline' | 'stopped';
  type FetchInit<M extends string = 'GET' | 'POST'> = { method?: M; follow?: boolean; headers?: Record<string, string>; body?: string | Uint8Array; signal?: AbortSignal };
  type FetchAnswer<B = ArrayBuffer> = { ok: true; status: number; headers: [string, string][]; body: B } | { ok: false; reason: FetchRefusal; code?: string };
  // busy: a turn is under way in the chat. closed: the chat is not open on screen. failed: the turn failed, which the
  // screen tells as it tells a typed message's failure.
  type SendRefusal = 'not-allowed' | 'not-declared' | 'busy' | 'closed' | 'failed';
  type SendAnswer = { ok: true } | { ok: false; reason: SendRefusal };
  // Display snapshot includes offscreen/hidden bodies and boxes, but no pictures.
  // html follows body order; css is the whole-chat bot sheet; text is rendered body text.
  // translation: the same as the screen draws it translated, which it shows unless the user turned it back to its
  // original; null where it has no translation.
  type Rendered = { html: string; css: string; text: string; translation: { html: string; text: string } | null };
  // filled: what the line to type starts with.
  type Question = { kind: 'input'; text: string; filled?: string } | { kind: 'confirm'; text: string } | { kind: 'select'; text?: string; options: string[] };
  type Settings = Record<string, string | number | boolean>;
  // The chat's character card. id: the character's, the same in every chat with it. greeting: the card's first
  // message, null when it has none; alternates: its greetings after the first, at their places. exampleDialogue,
  // systemPrompt and postHistoryInstructions: as its author wrote them, '' where it has none. additionalText: its
  // further description, of which a request takes the paragraphs near the talk. creator, version: who made the card
  // and the version it gives itself. variables: the names its chats start with, each with its value. scripts: its
  // regex scripts that are on, in its order. lua, toggles: as Pack holds them. assets: the character's own pictures
  // and videos, its backgrounds left out. backgrounds: its 배경 pictures. avatar: its main picture, which Chat asset
  // reads by its id as it does the others, null where it has none. utility: 유틸리티 봇, a card that talks as no
  // character. loreSettings: how its lorebooks are read in its chats. onboarding: its 시작 전 설문, null where it has
  // none. translatorNote: its own 번역가의 노트, '' where it has none. origin: the character it was copied from (사본),
  // with that one's name as it was then, null for one that is no copy. modules: the modules it turns on in its chats
  // (Setup modules on 'character'), by id, a missing or binned one left out.
  interface Card extends Pack {
    readonly id: string; name: string; nickname: string | null; description: string; personality: string; scenario: string; greeting: string | null;
    alternates: string[]; exampleDialogue: string; additionalText: string; systemPrompt: string; postHistoryInstructions: string;
    creatorNotes: string; creator: string; version: string; tags: string[]; variables: [name: string, value: string][]; scripts: Script[]; assets: CardAsset[];
    backgrounds: CardAsset[]; avatar: { id: string; type: string } | null; utility: boolean; loreSettings: LoreSettings; onboarding: Onboarding | null;
    translatorNote: string; origin: { id: string; name: string } | null; modules: string[];
  }
  // How a chat reads its lorebooks: how many messages back keys are looked for, how many tokens the entries take at
  // most, whether an entry's text can fire others, and whether a key matches whole words only. A card's null follows
  // the account's (Account loreSettings).
  type LoreSettings = { scanDepth: number | null; tokenBudget: number | null; recursive: boolean | null; wholeWords: boolean | null };
  // A card's 시작 전 설문, which a new chat with it asks before the greeting. on: whether it is asked. form: its
  // questions, each answer set to a chat variable (variable); html: its own page, html, which sets them itself.
  // kind: one option, several, or a line typed; placeholder: what the line shows while empty.
  interface Onboarding { on: boolean; mode: 'form' | 'html'; title: string; description: string; html: string; questions: OnboardingQuestion[] }
  interface OnboardingQuestion { title: string; description: string; kind: 'single' | 'multiple' | 'text'; variable: string; required: boolean; placeholder: string; options: { label: string; value: string }[] }
  // What a card or a module brings a chat besides its regex scripts. lua: its Lua scripts that are on, in its order;
  // its block triggers are not given. backgroundHtml: its 배경 HTML, null where it has none. toggles, layout,
  // togglePresets: as Toggles holds them.
  interface Pack extends Toggles { lua: { name: string; code: string }[]; backgroundHtml: string | null }
  // The switches a card, a module or a conversation prompt declares. toggles: the switches, in its order. layout: its
  // whole panel in order, each switch by its key among the lines that set it out: a divider, a caption, and a group,
  // which holds the lines after it up to the next group or a groupEnd. togglePresets: its 토글 프리셋, each a value
  // for its switches by key, as saved.
  interface Toggles { toggles: Toggle[]; layout: ToggleLayout[]; togglePresets: TogglePreset[] }
  type ToggleLayout = { kind: 'toggle'; key: string } | { kind: 'divider' | 'caption' | 'group'; label: string } | { kind: 'groupEnd' };
  type TogglePreset = { name: string; values: { [key: string]: string } };
  // A switch of a chat. value: what it holds in this chat, as CBS reads it: a check '0' or '1', a choice its option's
  // place from 0, a text as typed; null for one the chat does not read, a 등장인물's. default: what it holds in a chat
  // that never set it, read the same way. lines: a text typed in a box of several lines.
  type Toggle = { key: string; label: string; value: string | null; default: string } & ({ kind: 'check' } | { kind: 'choice'; options: string[] } | { kind: 'text'; lines: boolean });
  // id: what Chat.asset reads it by. saved: the name of the asset this tool saved (Assets) that holds the same file,
  // null when it saved none such.
  interface CardAsset { id: string; name: string; type: string; saved: string | null }
  // One of the tool's own saved assets (Assets save answers saved), to join a card's or a module's under a name.
  interface SavedAsset { name: string; saved: string }
  // A 삽화 프로필: one figure as the chat's pictures draw it, in the tags the image model reads. aliases: its other
  // names. look: body and face. outfits: named sets of clothes, the first worn where a scene names none. artist: the
  // artist tags its pictures lead with. source: user for one the user wrote or changed, tool for one a plugin wrote,
  // else what the app made it from.
  interface Portrait { name: string; aliases: string[]; look: string; outfits: { name: string; tags: string }[]; artist: string; source: 'metadata' | 'vision' | 'text' | 'user' | 'tool' }
  // A 삽화 프로필 a tool writes. kept: the names it wrote none for, since the user wrote or changed the one there.
  // too-many: the owner would hold more than 500, and none was written. too-large: they come to more than one owner's
  // profiles are saved in, and none was written. no-character: no owner was named and the chat has no character.
  type PortraitEdit = Omit<Portrait, 'source'>;
  type PortraitsAnswer = { ok: true; kept: string[] } | { ok: false; reason: 'not-allowed' | 'no-character' | 'too-many' | 'too-large' | 'failed' };
  // owner: whose profiles they are, with that one's id: the chat's character, one of its 등장인물, its persona, or a
  // module on in it. made: whether its profiles were made, by the app, the user or a plugin; one not made yet holds
  // none, and one made may hold none.
  interface Portraits { owner: { kind: 'character' | 'cast' | 'persona' | 'module'; id: string }; portraits: Portrait[]; made: boolean }
  // What of a card a tool rewrites; greeting takes the place of the first. lore: entries of the character's lorebook,
  // each written over the one of its name, whose other settings stay, or added when it has none; a name the lorebook
  // or the edit holds more than once throws. assets: assets this tool saved, joining the character's under a name,
  // one that already holds that file under it left as it is. Neither takes anything out. no-character: the chat has
  // none.
  // The rest each take the place of what Card reads, whole. backgroundHtml: null or '' takes it out; translatorNote: ''
  // takes it out; onboarding: null takes it out. scripts, lua: the regex and Lua scripts that are on, in order, the
  // first in the place of the first that is on, and so on; those past the card's go after its last, and of the card's
  // past the edit's, those are taken out. A script switched off and a block trigger stay as they are. toggles: the
  // whole panel, as ToggleWrite lines; a RisuAI line the app cannot read stays after them.
  type CardEdit = Partial<Pick<Card, 'name' | 'description' | 'personality' | 'scenario' | 'creatorNotes' | 'tags'>>
    & { greeting?: string; lore?: LoreWrite[]; assets?: SavedAsset[] }
    & Partial<Pick<Card, 'nickname' | 'alternates' | 'exampleDialogue' | 'additionalText' | 'systemPrompt' | 'postHistoryInstructions' | 'creator' | 'version' | 'variables'
      | 'scripts' | 'lua' | 'togglePresets' | 'backgroundHtml' | 'utility' | 'loreSettings' | 'onboarding' | 'translatorNote'>> & { toggles?: ToggleWrite[] };
  // A line of a toggle panel as a write gives it: a switch with its default, or a line of its layout. A key two
  // switches share throws.
  type ToggleWrite = ({ key: string; label: string; default: string } & ({ kind: 'check' } | { kind: 'choice'; options: string[] } | { kind: 'text'; lines?: boolean }))
    | Exclude<ToggleLayout, { kind: 'toggle' }>;
  type CardAnswer = { ok: true } | { ok: false; reason: 'not-allowed' | 'no-character' | 'failed' };
  // An entry of a lorebook as written, before any activation, as its editor shows it. keys: one met puts it in the
  // prompt; always: it goes in whether one is met or not; on: it is switched on. secondaryKeys, selective: one of
  // secondaryKeys must be met with it; regex: the keys are /pattern/ or /pattern/flags. order: its place among the
  // entries, a higher one later; priority: which goes in first when the lorebook is over its most, a higher one first,
  // null as order; position: at the head or the foot of the character's description, null where the prompt puts its
  // lorebook. folder: the name of its folder in its lorebook, null in none. owner: whose lorebook holds it, with that
  // one's id: the chat's character, one of its 등장인물, the chat itself, or a module on in it.
  interface LoreEntry {
    name: string; keys: string[]; text: string; always: boolean; on: boolean;
    secondaryKeys: string[]; selective: boolean; regex: boolean; caseSensitive: boolean; order: number; priority: number | null; position: 'before_char' | 'after_char' | null;
    folder: string | null; owner: { kind: 'character' | 'cast' | 'chat' | 'module'; id: string };
  }
  // What a write of an entry takes. The fields from secondaryKeys on may be left out: a new entry's are then as the
  // editor starts one. folder: the name of its folder, made after the lorebook's others where it has none by that
  // name; null in none; left out, one written over stays in its own and a new one goes in none.
  type LoreWrite = Pick<LoreEntry, 'name' | 'keys' | 'text' | 'always' | 'on'> & Partial<Pick<LoreEntry, 'secondaryKeys' | 'selective' | 'regex' | 'caseSensitive' | 'order' | 'priority' | 'position' | 'folder'>>;
  // A lorebook a chat reads, with its folders by name in its order, an empty one among them.
  interface LoreFolders { owner: LoreEntry['owner']; folders: string[] }
  // An entry that fired for a prompt, as 응답 정보 › 로어북 shows it, by its name and owner as Chat lorebook gives them;
  // owner null in Requested sent, which keeps no owner of an entry. why: always on (always), a decorator (@@activate,
  // or kept from an earlier reply by @@keep_activate_after_match), or keys met, each with which of the entry's keys it
  // was (additional: a key a decorator adds) and in, the name of the entry whose text held it, null for the messages.
  // fate: in the prompt, merged into another entry, or left out: by its chance, past the lorebook's token budget, for
  // an @@inject_lore target no entry is (target), or for an @@inject_at place the prompt has none of (place, named).
  interface LoreFired {
    name: string; owner: LoreEntry['owner'] | null;
    why: { kind: 'always' | 'activate' | 'kept' } | { kind: 'keys'; matched: { key: string; of: 'keys' | 'secondaryKeys' | 'additional'; in: string | null }[] };
    fate: { kind: 'in' } | { kind: 'merged'; into: string } | { kind: 'out'; cause: 'chance' | 'budget' | 'target' } | { kind: 'out'; cause: 'place'; place: string };
  }
  // What the app's own 장기 기억 has written of a stretch of the chat, as its panel shows it. messages: the ids of the
  // messages it stands for, oldest first. when, where: null where the story names none. lines: what was said, word for
  // word. pinned: the user keeps it in every request. forgotten: the user took it out of the requests. versions: the
  // version of each of messages it was written from, in their order. edited: the user rewrote it. at: when it was
  // written, or last rewritten by the user. model: the name of the model that wrote it, as the panel shows it; null
  // where the user wrote it or it was moved in from another app. from: that app ('risu'), null where it was not.
  interface MemoryRecord { id: string; messages: string[]; when: string | null; where: string | null; who: string[]; what: string; lines: { speaker: string; text: string }[]; outcome: string; pinned: boolean; forgotten: boolean; versions: string[]; edited: boolean; at: number; model: string | null; from: 'risu' | null }
  // records: oldest first. recalled: 원문 메시지 보내기, the user sends its messages in its place while they fit.
  // changes: the facts it changed, value null where one stopped holding. opens, closes: the threads it opened and
  // closed, by their text. carried: for one a chat carried on (이어가기) brought from another chat, that chat's title
  // then and the record's messages there, counted from 1 (null where they were gone); such a record has no messages
  // or versions here. null for the chat's own. chapters: each written over a run of records, by their ids, which it stands for in a
  // request. facts: what holds now of someone or something (about), a field at a time; record: the record that last set
  // it, null where the user did. threads: what the story has left open. openThreads: the same, each with the record
  // that opened it, null where the user did. All empty in a chat the app's memory has written nothing of, one whose
  // memory a plugin keeps among them.
  interface Memory {
    records: (MemoryRecord & { recalled: boolean; carried: { name: string; span: [number, number] | null } | null; changes: { about: string; field: string; value: string | null }[]; opens: string[]; closes: string[] })[];
    chapters: (MemoryRecord & { records: string[] })[];
    facts: { about: string; field: string; value: string; record: string | null }[];
    threads: string[];
    openThreads: { text: string; record: string | null }[];
  }
  // What a model call was for: a reply, a translation (of a message, of the text typed, of the 번역가의 노트), 장기
  // 기억, a bot's or a plugin's own call, a feature's (삽화, 삽화 프로필, 마스코트, 미리 읽기, 에이전트, 상태창), an
  // embedding or 배역's decision for 음성.
  type RequestPurpose = 'reply' | 'translation' | 'input' | 'note' | 'memory' | 'script' | 'illustration' | 'likeness' | 'mascot' | 'preread' | 'agent' | 'status' | 'embedding' | 'speech';
  // A model call the app made in a chat, as 응답 정보 shows its 요청 원문 and 응답 원문. at: when it was made. url and
  // body: the request as sent, with every key taken out and no header; body null where it had none. response: the
  // provider's answer as text, null where none was kept. status: the HTTP status a provider refused it with, null
  // otherwise: a call answered keeps none. message: the version it was for, as Chat.details takes it (the reply it
  // wrote, or the one an agent, a 미리 읽기, a translation, a script's call, a picture's scene or the 마스코트's line went
  // with), null where the chat holds none such now. call: its facts as a message's calls tell them. sent: what the
  // prompt of a chat reply held, null for any other call.
  interface Requested { at: number; purpose: RequestPurpose; url: string; body: string | null; response: string | null; status: number | null; message: Pick<At, 'id' | 'version'> | null; call: MessageCall; sent: SentPrompt | null }
  // As 응답 정보's 로어북 and 기억 tabs show it. lore: the lorebook entries it activated, in the order they fired, null in a
  // chat with no lorebook; budget: the lorebook's token budget. memory: the 장기 기억 sent, null while it was off: by the
  // app (sent: the records sent, found: those found by search, by id) or by the plugin that held it (by: its name;
  // text: what it sent); covered: the messages it stood for; missing: those it held none of; slot: the prompt had a 장기
  // 기억 block to send it in. dropped: the oldest messages left out to fit the context.
  type SentPrompt = { lore: LoreFired[] | null; budget: number; memory: SentMemory | null; dropped: number };
  type SentMemory = ({ by: null; sent: string[]; found: string[] } | { by: string; text: string }) & { covered: number; missing: number; slot: boolean };
  interface ShelfFolder { id: string; name: string; folders: ShelfFolder[]; characters: string[] }
  interface PersonaFolder { id: string; name: string; folders: PersonaFolder[]; personas: string[] }
  // Where a module or a plugin is on besides 항상 (사용처): the conversation prompts, by id and name, and the characters
  // and the personas, by id, that turn it on in their chats.
  type UsedIn = { prompts: { id: string; name: string }[]; characters: string[]; personas: string[] };
  // A persona as Account personas and Chat persona give it. alias: its 별명, which tells it apart from another of its
  // name, null where it has none; picture: its thumbnail as a data URL, null when it has none.
  type Persona = { id: string; name: string; alias: string | null; description: string; picture: string | null };
  // The account's personas, characters and plugins, read only; their chats are Api chats'. personas: current, the one
  // chats start with; modules, the ids of the modules it turns on in the chats that speak as it, in the order they were
  // turned on. characters: alias, its 별명 as a persona's; picture, its avatar's thumbnail as a data URL, null when it
  // has none; persona, the id of its 고정 페르소나, which its new chats speak as in place of the current one, null where it
  // has none (an id no persona has: one removed since, and its new chats then have none).
  // shelf: the characters as the library lists them in its own order (직접): its folders, each with the folders it holds
  // and then its characters, and then the characters in none, each by its id among characters. personaShelf: the
  // personas as their list shows them, by name, the same way.
  // plugins: those installed, as 설정 › 플러그인 lists them. name, version, description and author: as its header gives them;
  // displayName: as the library names it; id: its module's, as Setup modules names it where it is on; always: on for
  // every chat (항상 켜기); on: where else it is on; risu: a RisuAI plugin, run through the adapter; talks: the plugins it
  // lets talk with it (Frame tell). Their code, settings and data are their own and told to none.
  // loreSettings: how chats read their lorebooks where the card sets none (설정 › 로어북).
  interface Account {
    personas: (Persona & { current: boolean; modules: string[] })[];
    characters: { id: string; name: string; alias: string | null; picture: string | null; persona: string | null }[];
    shelf: { folders: ShelfFolder[]; loose: string[] };
    personaShelf: { folders: PersonaFolder[]; loose: string[] };
    plugins: { id: string; name: string; displayName: string; version: string; description: string; author: string; always: boolean; on: UsedIn; risu: boolean; talks: string[] }[];
    loreSettings: { [K in keyof LoreSettings]: NonNullable<LoreSettings[K]> };
  }
  // A regex script as written. flags: the custom flag string, <…> meta blocks included; null runs the default g.
  // translation: over a message's translation.
  interface Script { name: string; find: string; replace: string; stage: 'input' | 'output' | 'process' | 'display' | 'translation'; flags: string | null }
  type Limits = { context: number | null; reply: number | null };
  type ImageModel = { type: string; id: string; name: string; samplers: { id: string; label: string }[] };
  // auto: the app draws a picture after each reply by itself (자동 삽화), so a plugin that draws on reply would add a
  // second. note: the chat's 삽화 노트. pov, comic: 페르소나 시점 and 만화 형식. model: the image model the chat's
  // pictures are drawn by, null where it has none: type is its connection's kind (novelai), id and name the model's
  // own, samplers the ones a request may name, the default first. A request's tags, sampler and options are written for
  // it. characters: the most figures that model places in one picture (DrawRequest characters), null where the chat
  // has no such model. ladder: 삽화 수, the pictures a reply asks for by its length in visible characters (tags left
  // out): one below the first rung, from each rung on its count, never more than the reply has paragraphs (Illustrate
  // count). spend: 유료 생성 시 확인 생략, under which a picture that costs is drawn unasked; off, Chat.draw answers
  // costs. picture: the 삽화 prompt's size tier and generation settings, which Chat.draw applies where a request gives
  // none; null leaves one to the model, and a null seed is a new one each picture. sizes: each tier's pixels by shape.
  // prompt: the 삽화 prompt chosen, null where it is gone, which leaves picture to the model at normal.
  type IllustrateSetup = {
    auto: boolean; note: string; pov: boolean; comic: boolean; model: ImageModel | null; characters: number | null;
    ladder: { from: number; count: number }[]; spend: boolean; picture: PictureSettings; sizes: { normal: PictureSizes; large: PictureSizes };
    prompt: IllustratePrompt | null;
  };
  type PictureSettings = { size: 'normal' | 'large'; steps: number | null; scale: number | null; rescale: number | null; sampler: string | null; seed: number | null };
  type PictureSizes = { portrait: Pixels; landscape: Pixels; square: Pixels };
  type Pixels = { width: number; height: number };
  // A 삽화 prompt: how the app writes the scene of a picture it draws itself. tags: what it puts into each such picture,
  // artist first, quality after the scene, negative as the negative prompt; Chat.draw leaves them out. blocks: what it
  // sends, in order, told only to the plugin that holds the chat's 삽화 (Events illustrate), which does that job; null
  // to any other, as a conversation prompt's text is to every plugin.
  type IllustratePrompt = { name: string; tags: { artist: string; quality: string; negative: string }; blocks: PromptBlock[] | null };
  // A block of a prompt: a text as written, its CBS unread (Chat.cbs reads it), or a slot the app fills as it sends:
  // description (the characters'), persona (the user's character), lorebook, illustrateNote (the chat's 삽화 노트),
  // recent (the count messages before the one drawn, translations false for their originals alone) and source (that
  // message, its paragraphs numbered). wrapper: the text a slot goes in, {{slot}} standing for it, null where it goes
  // bare. role: null for lorebook, whose entries carry their own.
  type PromptBlock =
    | { name: string | null; role: 'system' | 'user' | 'assistant'; text: string }
    | { name: string | null; role: 'system' | 'user' | 'assistant' | null; slot: string; wrapper: string | null; count?: number; translations?: boolean };
  // USD for a million tokens; a cache rate null where the catalog states none.
  type Rates = { input: number; output: number; cacheRead: number | null; cacheWrite: number | null };
  // A model as Roles tells it. type: its connection's kind; id and name: the model's own. vision: it reads pictures
  // (AskedMessage pictures). search: it can search the web as it answers (chat.model search). reasoning: it reasons
  // before it answers. context and reply: the most tokens it reads and writes. price: its rates, with those over a
  // prompt of more than above tokens. Each as its catalog, or the user, says it; null where neither does.
  type ModelFacts = { type: string; id: string; name: string; vision: boolean | null; search: boolean | null; reasoning: boolean | null; context: number | null; reply: number | null; price: (Rates & { tiers: (Rates & { above: number })[] }) | null };
  // characters: the most figures the model places in one picture (DrawRequest characters), null where unknown.
  type DrawModel = ImageModel & { characters: number | null };
  type SpeechModel = Pick<ModelFacts, 'type' | 'id' | 'name'>;
  // The model each role a plugin's call names runs on in this chat, as a call made now would find it; null where none
  // is set, or the one set cannot run, as the call would answer no-model. main and aux: as chat.model calls them;
  // translate: chat.translate's 번역 모델; embed, decide: the account's 임베딩 모델 and 판단 모델; image: chat.draw's; speech:
  // chat.speak's 음성 모델. own: each of the plugin's //@model, //@image-model and //@decide-model lines, by id. Which
  // connection, key or account serves one is told to none.
  type Roles = { main: ModelFacts | null; aux: ModelFacts | null; translate: ModelFacts | null; embed: ModelFacts | null; decide: ModelFacts | null; image: DrawModel | null; speech: SpeechModel | null; own: { [id: string]: ModelFacts | DrawModel | null } };
  type SpeechPart = 'narration' | 'dialogue' | 'thought';
  // What the chat's own screens set. illustrate: the chat's 삽화 as the user set it (IllustrateSetup). persona: the id of
  // the persona this chat speaks as, null when it is gone. limits: the chat model's context and reply lengths in
  // tokens, null where unknown or no model is set. models: the same of the model chat.model calls under each other
  // role, aux and every //@model id of the plugin. roles: the model each call runs on (Roles). modules: those on in the
  // chat, in pack order, a conversation prompt's own included, each with its regex scripts that are on, in its order.
  // prompt: the conversation prompt the chat is set to, null where the one it names is gone, with its own switches
  // (Toggles). authorNote: the 작가의 노트 its requests take, the chat's own or else its prompt's. features: its 기능 switches
  // as they stand on it, an experiment's off while its 실험실 switch is. webSearch: its replies search the web (웹 검색).
  // translate: its 번역, each switch off while the 기능 is. replies and input: replies and the user's messages are
  // translated; reverse: the model is sent what the screen shows, the translations (반전 모드); original: the original is
  // shown beside a translation; beforeDisplay: a message is translated before its display scripts run; replyLanguage
  // and inputLanguage: the English names of the languages each goes into; note: the 번역가의 노트 its translations take,
  // chat.translate's among them.
  // speech: its 음성. auto: a reply is read once saved, off while the 기능 is; parts: what of a message is read, null for
  // the whole; original: the message's own text is read over a translation shown; language: what it is put into first
  // and read in (읽는 언어), null for none; voice, narrator: the names of its 목소리 and 서술 목소리, null where none is picked;
  // speakers: its 배역 (a speaker read in a voice of their own), each the name it goes by and its voice's.
  // character: the chat's character's own settings, null in a chat with none. botStyle: its bot's HTML and CSS are
  // shown (봇 스타일); pictures: its tall pictures shown folded to their top (fold), at peek percent of the screen's
  // height, and never wider than widest percent of the text's, each null where the device's stands; look: the name of
  // the 디스플레이 preset its chats wear, null for none; backdrop: its background picture is drawn (shown), under the veil
  // and blur named by their step, each null where the app's stands; keepThoughts: its replies keep their thinking in
  // the text (추론을 본문에 표시); editCard, editScripts and botModels: the user's answers for it, whether a card edit
  // (editCard, its bot's scripts') goes through, whether one that rewrites its scripts or lua does, asked apart after
  // editCard's, and whether its bot's Lua may call models, null while unasked: the first asks.
  // memory: the chat's 장기 기억 settings, which the app's own memory works by while no plugin holds the memory slot and
  // the chat's 장기 기억 기능 is on. on: its 사용 switch; budget: the most tokens of memory a request sends; window: the tokens
  // of the latest conversation always sent as it is; batch: the tokens of older conversation that wait before they are
  // written into a record; own: the chat set its own, false where it follows 설정 › 장기 기억.
  interface Setup {
    illustrate: IllustrateSetup; persona: string | null; limits: Limits; models: { [role: string]: Limits }; roles: Roles; modules: SetupModule[];
    prompt: ({ id: string; name: string } & Toggles) | null; authorNote: string;
    features: { translate: boolean; illustrate: boolean; speech: boolean; memory: boolean; mascot: boolean; preread: boolean; agents: boolean; status: boolean }; webSearch: boolean;
    translate: { replies: boolean; input: boolean; reverse: boolean; original: boolean; beforeDisplay: boolean; replyLanguage: string; inputLanguage: string; note: string };
    speech: { auto: boolean; parts: SpeechPart[] | null; original: boolean; language: string | null; voice: string | null; narrator: string | null; speakers: { name: string; voice: string }[] };
    character: {
      botStyle: boolean; pictures: { fold: boolean; peek: number | null; widest: number | null }; look: string | null;
      backdrop: { shown: boolean; veil: string | null; blur: string | null }; keepThoughts: boolean; editCard: boolean | null; editScripts: boolean | null; botModels: boolean | null;
    } | null;
    memory: { on: boolean; budget: number; window: number; batch: number; own: boolean };
  }
  // A module on in a chat. namespace: the one its scripts write under, null where it has none. assets: its pictures,
  // which Chat asset reads by id; a plugin's module holds none. on: every list that turns it on: the conversation
  // prompt's, 항상 켜기, the character's, the persona's. madeBy: the id of the plugin that made it (Api modules), as
  // Account plugins names it, null for one the user brought.
  interface SetupModule extends Pack { id: string; name: string; description: string; namespace: string | null; regex: Script[]; assets: CardAsset[]; on: ('prompt' | 'always' | 'character' | 'persona')[]; madeBy: string | null }

  interface ChatState {                         // this tool's own per-chat variables, replayed with the story
    get<T extends Json = Json>(key: string): Promise<T | undefined>;
    set(key: string, value: Json): void;        // lands with the event's outcome; from a page, after the latest message
    delete(key: string): void;
  }
  // The chat's own variables, the bot's: what its CBS getvar and Lua getChatVar read, shared with it and every tool.
  // Text only; replayed with the story as ChatState is. A name under tool: is a tool's own state and throws.
  interface ChatVariables {
    get(name: string): Promise<string | undefined>;
    entries(): Promise<[name: string, value: string][]>;   // every variable the chat holds, tools' own state left out
    set(name: string, value: string): void;     // lands with the event's outcome; from a page, after the latest message
    delete(name: string): void;                 // unsets it, as a script's nil write does: it reads its default again, or as not held
  }
  // This tool's data for this chat: synced, goes with the chat and its branches, not versioned. A value is at most
  // 512 KB of JSON, past which set throws too-large, a key 256 characters, past which it throws key-too-long, and a
  // tool's values in one chat 8 MB: an event whose writes pass that saves none of its data and badge writes, and the
  // user is told. A set sends its whole value again, so what grows without end (a log, a history) goes under keys of
  // its own, cut to size. Vectors keep best as base64 float32 or int8, not JSON numbers. A message id it holds that the
  // chat no longer has is stale: a branch made while the tool was off keeps the source chat's ids.
  interface ChatData {
    get<T extends Json = Json>(key: string): Promise<T | undefined>;
    set(key: string, value: Json): void;        // lands with the event's outcome
    delete(key: string): void;
    keys(): Promise<string[]>;
  }
  // A chat past the one open, as Api read hands it: what Chat reads of a chat, this tool's own state and data there
  // among it, and nothing that writes. Left out: the calls (model, translate, embed, decide, draw, speak, voices,
  // fetch) and ask, which act in the open chat; tokens, cbs, lore and loreFired, which work as the open chat's next
  // request would; requests, the open chat's under a grant of its own; rendered, which reads the screen.
  type ChatRead = Pick<Chat, 'id' | 'character' | 'persona' | 'length' | 'title' | 'starred' | 'folder' | 'origin' | 'messages' | 'versions' | 'details' | 'file' | 'greeting' | 'card' | 'cast' | 'lorebook' | 'loreFolders' | 'memory' | 'setup' | 'portraits' | 'inlay' | 'asset'>
    & { readonly state: Pick<ChatState, 'get'>; readonly variables: Pick<ChatVariables, 'get' | 'entries'>; readonly data: Pick<ChatData, 'get' | 'keys'> };
  // A file read whole, by its MIME type.
  type FileBytes = { type: string; bytes: Uint8Array };
  // character: id, as Account characters and Card give it; nickname: its 채팅 내 이름, null where it has none. persona:
  // as Account personas gives it. title: the name the app lists the chat by. starred: marked 즐겨찾기. folder: the chat
  // folder of its character's it is filed in, null in none. origin: the chat it was branched or copied (사본) from, which
  // may be gone since, under the title it had then; after: the message of this chat it split after, null for a whole
  // copy; left: for a chat carried on from it with its memory (이어가기), how many of that chat's messages, from its
  // first, stayed behind, null otherwise; null for a chat made in none of these ways.
  interface Chat {
    readonly id: string;
    readonly character: { id: string; name: string; nickname: string | null; description: string } | null;
    readonly persona: Persona | null;
    readonly length: number;
    readonly title: string;
    readonly starred: boolean;
    readonly folder: { id: string; name: string } | null;
    readonly origin: { id: string; name: string; after: string | null; left: number | null } | null;
    messages(from?: number, to?: number): Promise<Message[]>;
    // A message's versions, the ones the user switches between, oldest first, by its id or the greeting's (null), as
    // the chat holds them now; null where it holds no such message or no greeting.
    versions(message: string | null): Promise<Versions | null>;
    // What a version holds beyond Message, by its message's id and its own (an At, or a version of versions); null
    // where the chat holds no such version. Its long texts are read here, not with every message.
    details(at: Pick<At, 'id' | 'version'>): Promise<MessageDetails | null>;
    // A picture or a reading MessageDetails names, by its id: its MIME type and bytes. null where the chat holds none
    // this tool may read by that id; throws when its file cannot be read.
    file(id: string): Promise<FileBytes | null>;
    greeting(): Promise<string | null>;         // the character's opening message, before index 0
    card(): Promise<Card | null>;               // null in a chat with no character
    cast(): Promise<Card[]>;                    // the chat's 등장인물, in the order they joined, each as card gives the character
    // The 삽화 프로필 of everyone the chat's pictures draw from, in the order they are read: the packs on in the chat
    // (its character among them), its 등장인물, its persona. One whose profiles are not made yet has none, and reading
    // makes none.
    portraits(): Promise<Portraits[]>;
    readonly state: ChatState;
    readonly variables: ChatVariables;
    readonly data: ChatData;
    edit(index: number, text: string): void;    // a new version, as Lua's setChat; throws in change and branch
    add(role: Role, text: string): void;        // as Lua's addChat; throws in change and branch
    remove(index: number): void;                // as Lua's removeChat; throws in change and branch
    // needs //@uses model. main: the chat's 대화 모델. aux: its 보조 모델, or the one the user picked for this plugin.
    // Any other role is the id of a //@model line: the model the user picked for it on the plugin's page, and while
    // none is picked, the same as aux. Throws on an id no line declares.
    // onText: told the reply as far as it is written, the whole of it each time, since a model may take words back.
    // signal: aborted, it stops the call, which rejects with the signal's reason, as fetch does.
    // search: the model may search the web as it answers, by its provider's own search, as a chat with 웹 검색 on
    // sends its turns; a provider may charge for each search.
    // settings: laid over the model's own for this call (ModelSettings).
    // Throws on messages that are no AskedMessage list, or settings that are no ModelSettings.
    model(role: 'main' | 'aux' | (string & {}), messages: AskedMessage[], options?: { onText?: (text: string) => void; signal?: AbortSignal; search?: boolean; settings?: ModelSettings }): Promise<ModelAnswer>;
    // needs //@uses model, under the same answer. text put into language by the chat's 번역, as it translates a text of
    // no message: with its 번역 프롬프트, its 번역 모델 (the chat's 보조 모델 where none is picked) and the 번역가의 노트,
    // whether or not the chat's 번역 is on. language: its English name (Korean, Japanese); when absent, the one the
    // chat's replies are translated into. onText and signal: as model's. role: a model in place of the 번역 모델, as
    // model takes a role; throws on an id no //@model line declares.
    translate(text: string, options?: { language?: string; onText?: (text: string) => void; signal?: AbortSignal; role?: 'main' | 'aux' | (string & {}) }): Promise<ModelAnswer>;
    // needs //@uses embed. as: what the texts are for, which retrieval-tuned models embed differently. signal: as
    // model's.
    embed(texts: string[], as?: 'query' | 'document', options?: { signal?: AbortSignal }): Promise<EmbedAnswer>;
    // needs //@uses decide. The account's 판단 모델 reads input once and answers every question in one call, far sooner
    // and cheaper than a reply a model writes: who is in a scene, which entry applies, how strong a change was.
    // questions: 1 to 1,000, each under an id of letters, numbers, _ or -, at most 64 characters. Throws on questions
    // outside those bounds. role: the id of a //@decide-model line, the model the user picked for it on the plugin's
    // page in place of the 판단 모델, which runs while none is picked; throws on an id no such line declares. signal:
    // as model's.
    decide(input: string, questions: { [id: string]: DecideQuestion }, options?: { role?: string; signal?: AbortSignal }): Promise<DecideAnswer>;
    // needs //@uses draw. One picture from the chat's image model, at the size and generation settings the user chose
    // for 삽화 unless the request gives its own. Nothing is saved: chat.picture puts it under a message. Throws on a
    // request that is no DrawRequest. role: the id of an //@image-model line, the model the user picked for it on the
    // plugin's page in place of the chat's image model, which draws while none is picked (Roles own tells which);
    // throws on an id no such line declares. signal: as model's.
    draw(picture: DrawRequest, options?: { role?: string; signal?: AbortSignal }): Promise<DrawAnswer>;
    // needs //@uses speak. text read aloud as the chat's 음성 reads a message: by its 음성 모델, in its 목소리, with its
    // 서술 목소리 and 배역 where the user set them (narration and each speaker's lines told apart as the app tells
    // them), whole and in the language it is written in. Answered as one file, sounded nowhere and kept nowhere: a
    // page plays it, or assets.save keeps it. Speech spends the user's credit with the voice's provider. Throws on an
    // empty text. parts: what of it is read, as 읽을 부분 keeps a reading to them; language: what it is put into first by
    // the chat's 번역 and read in, its English name, as 읽는 언어 does; voice: the id of one of voices', which reads all of
    // it, the 목소리, 서술 목소리 and 배역 left out. Throws on parts that are none of these.
    speak(text: string, options?: { signal?: AbortSignal; parts?: SpeechPart[]; language?: string; voice?: string }): Promise<SpeakAnswer>;
    // needs //@uses speak. The voices of the chat's 음성 모델's connection, as 목소리 lists them, for chat.speak voice.
    voices(): Promise<VoicesAnswer>;
    // needs //@uses network, which the user allows once per module; through the app's relay. An aborted signal rejects
    // with its reason, as fetch does.
    fetch(url: string, init?: FetchInit): Promise<FetchAnswer>;
    badge(index: number, text: string | null): void;   // on the version at index as the event or page read it, cut to 10 characters; lands with the outcome
    // Puts this tool's picture after a paragraph of the version, with storage's write rate. paragraph: which, from 0,
    // counting the lines of the version's raw text that hold words; the last when absent. slot: this picture's name
    // among the tool's pictures on the version, at most 256 characters: a picture put in a slot replaces the one there,
    // and a tool keeps at most 8 slots on a version, or as many as the chat's 삽화 asks for at the most where that is
    // more (Setup illustrate ladder). Without a slot it is the tool's one unnamed picture. Pictures after
    // the same paragraph show one at a time, the newest first.
    // May save after its event ends; resolves only once saved. caption substitutes where the image is unseen.
    // The version may be a reply still being written (Illustrating): its picture shows at once, and is seen no more
    // if the reply is never saved.
    // Throws for non-PNG/JPEG/GIF/WebP/AVIF bytes, a missing version (gone), a paragraph the version lacks
    // (no-paragraph), a slot past the most (too-many-slots) or a refused file.
    picture(at: At, bytes: Uint8Array, options?: { caption?: string; paragraph?: number; slot?: string }): Promise<void>;
    // In illustrate and illustrating alone (Events), on the message they name: the app's own 그리는 중 frame after a
    // paragraph of it (the last when absent), shaped as shape (portrait when absent), for the picture this tool will
    // put in slot ('' the unnamed one, as picture names it), in place of a sketch put there before. Nothing is saved:
    // it goes once a picture is put in that slot or the handler ends. Throws outside those handlers or on another
    // message (not-illustrating), or for a paragraph the text so far lacks (no-paragraph).
    sketch(at: At, options?: { paragraph?: number; slot?: string; shape?: 'portrait' | 'landscape' | 'square' }): Promise<void>;
    tokens(text: string): Promise<number>;
    // text with its CBS read after the chat's messages, with the variables they leave, as a prompt's text is; its setvar
    // sets nothing.
    cbs(text: string): Promise<string>;
    lore(reserve?: number): Promise<{ role: 'system' | 'user' | 'assistant'; text: string }[]>;
    lorebook(): Promise<LoreEntry[]>;           // every entry the chat's lorebooks hold, as written, in the prompt's order
    loreFolders(): Promise<LoreFolders[]>;      // every lorebook the chat reads, an empty one among them, in lorebook's order
    // The entries that fire for a prompt built now from the chat as it stands, in the order they fired, as 응답 정보
    // › 로어북 shows a reply's.
    loreFired(): Promise<LoreFired[]>;
    memory(): Promise<Memory>;                  // the chat's 장기 기억 as the app keeps it, read only; empty where it keeps none
    // needs //@uses requests, which the user allows once per plugin. The model calls the app made in this chat, kept on
    // this device, oldest first; one with no request (refused before it was built, picked up after a reload) is left
    // out. null while the user has not allowed it.
    requests(): Promise<Requested[] | null>;
    // A picture the chat holds, by the name a message's raw text gives it in {{inlay::name}}: its MIME type and bytes.
    // null when the chat holds no picture by that name; throws when its file cannot be read.
    inlay(name: string): Promise<(FileBytes & { label?: string }) | null>;
    // An asset of the card or of a 등장인물's (cast), its backgrounds and its avatar among them, or of a module on in
    // the chat (Setup modules), by its id, as inlay reads a picture. null when none of them has one by that id.
    asset(id: string): Promise<FileBytes | null>;
    // An entry of the chat's own lorebook, taking the place of every one of its name there, as Lua's
    // upsertLocalLoreBook does; lands with the event's outcome.
    writeLore(entry: LoreWrite): void;
    setup(): Promise<Setup>;
    // input: the text typed; confirm: 'yes'; select: the option's index. null: dismissed.
    ask(question: Question): Promise<string | null>;
    // A notice in the chat. Said in answer to the user's press (a menu's item, a message's, the composer's, a page's)
    // or in the error tone, it shows as a toast; said of itself with a reply, it is filed in 알림 with no toast. A
    // tool's notices are taken at most 3 a minute in a chat: past them its words are dropped, and its failures are
    // filed in 알림 with no toast.
    say(text: string, tone?: 'normal' | 'error'): void;
    // A notice with 되돌리기, for what the user has just removed on this tool's page or frame: the app's own notice,
    // as it follows a delete of the app's. Pressed, undo runs here. The notice goes when the page closes or the tool
    // stops, since nothing could then run it. Only on the chat a page or a frame holds: an event has ended before a
    // press could reach it, so there it throws. At most 60 a minute in a chat: past them it rejects with flood, and
    // nothing is offered.
    undoable(text: string, undo: () => void | Promise<void>): Promise<void>;
    // What this tool is doing now, shown beside its name while a turn waits on it (sending, prompt, requesting,
    // replying): cut to 40 characters, and the last one stands until the event ends. From any other event it shows
    // nowhere.
    progress(text: string): void;
    // needs //@page, and only a background's chat does it. Opens this tool's page for the chat, as the user's press on
    // its item in the chat's ⋯ does: at once where that chat's screen is up, when it next comes up where it is not.
    // Nothing where the page is already open there.
    openPage(): void;
    // needs //@uses model, under the same answer, since the turn spends on the chat's model. text goes as the user's
    // message through the chat screen's own send, as if typed; '' asks for a reply after the last message (응답 받기).
    // Bound to the chat, not the event, and sent once this tool's page writes have landed; answers when the turn ends,
    // so an event that awaits it keeps this tool out of that turn.
    send(text: string): Promise<SendAnswer>;
    // Bound to the chat, as picture is. at null: the greeting. null while the chat is not open on the screen, or the
    // version is not the one shown.
    rendered(at: At | null): Promise<Rendered | null>;
    // Rewrites the chat's character's card, or the card of the 등장인물 whose id cast gives, in every chat with it,
    // under the user's one answer for that character's card, which the bot's own scripts share; an edit that takes in
    // scripts or lua is asked about apart, once per character, after the card's answer (Setup character editScripts).
    // Either refused answers not-allowed, with nothing written. Bound to the chat, as picture is; answers once saved.
    // Throws on a cast the chat has no 등장인물 by.
    editCard(edit: CardEdit, cast?: string): Promise<CardAnswer>;
    // Writes 삽화 프로필 of the chat's character, or of the 등장인물 whose id cast gives, in every chat with that
    // character, under the user's one answer for its card, as editCard's is asked; cast may give instead the id of a
    // module on in the chat that this plugin made (Setup modules madeBy), under its //@uses modules. Each takes
    // the place of the one that goes by its name or one of its aliases, or joins after the rest; none is taken out, and
    // one the user wrote or changed stays as it is. The user sees and changes them under 삽화 프로필 as any other. A
    // character given its first profiles here gets none made by the app until the user asks for them. Bound to the
    // chat, as picture is. Throws on portraits that are no PortraitEdit list, two that share a name, or a cast the
    // chat has no 등장인물 or such module by.
    editPortraits(portraits: PortraitEdit[], cast?: string): Promise<PortraitsAnswer>;
  }
  // Tool data: synced, owned by the module. A value is at most 4 MB of JSON and a tool's values 32 MB; one past 512 KB is
  // kept as a file counted in the account's picture budget, read when asked. set throws too-large past either,
  // files-full when the picture budget is spent, and key-too-long for a key past 256 characters.
  interface Storage<Value = Json> {
    get<T extends Value = Value>(key: string): Promise<T | undefined>;
    set(key: string, value: Value): Promise<void>;
    delete(key: string): Promise<void>;
    keys(): Promise<string[]>;
    onChange(listener: (keys: string[]) => void): () => void;   // other side, other device, or own write
  }
  // Pictures and videos the tool keeps: owned by the module and gone with it, counted in the account's picture budget,
  // shown among the module's assets. A name is the bytes' SHA-256 in hex, so the same bytes saved again keep one copy.
  interface Assets {
    save(bytes: Uint8Array): Promise<string>;   // throws on bytes that are no picture or video, or that the account refuses
    read(name: string): Promise<Uint8Array | null>;   // null: none of this tool's by that name; throws when its file cannot be read
  }
  // memory: this tool holds the chat's memory slot this turn (//@uses memory, allowed by the user, first in pack order).
  // memoryBlock: the chat's prompt has a 장기 기억 block, where memory goes. Without one what memory answers is not sent,
  // no message leaves the request for it, and the memory panel tells the user; with one, its 감싸는 텍스트 can still leave
  // it out under a toggle.
  type Turn = { memory: boolean; memoryBlock: boolean } & Turning;
  // memory goes in the memory slot, before the history, and should change only when a chunk closes: a text that
  // changes every turn re-sends the cached history every turn. Per-turn recall goes in tool, after the history.
  // through: the id of the last message memory stands for; it and every message before it, the greeting included,
  // leave the request.
  type PromptAnswer = string | null | { tool?: string | null; memory?: { text: string; through: string | null } };
  // The chat's 삽화 handed to this tool (//@uses illustrate, allowed by the user, first in pack order), in place of the
  // app's own scene call and drawing. message: the version to illustrate; paragraphs: its text as Chat.picture counts
  // them; count: how many pictures the user's 삽화 settings ask for; auto: 자동 삽화 asked, not a press. slot: the user
  // pressed 다시 그리기 on this tool's picture in that slot ('' the unnamed one), and only it is wanted again. paid: the
  // user pressed 그래도 생성 on a picture that costs, so every draw of this run is paid for.
  type Illustrate = { message: At; paragraphs: string[]; count: number; auto: boolean; slot?: string; paid: boolean };
  // The same tool told ahead, of a reply still being written. message: the version the reply will be saved as, which
  // is not in the story yet and which Chat.picture already takes. paragraphs: the ones finished so far, numbered as
  // Chat.picture counts them; the line being written is not among them. count: how many pictures the user's 삽화
  // settings ask for a text as long as it is now, which only grows.
  type Illustrating = { message: At; paragraphs: string[]; count: number };
  // A reply being written (Events.writing). message: where it will stand, as in Illustrating. text: all of it so far,
  // as the screen shows it written; reasoning: the model's reasoning so far, '' where it shows none. kind: as
  // Turning's.
  type Writing = { message: At; text: string; reasoning: string; kind: ReplyKind };
  // The wire of a request's body (Events.wiring): the provider's format, as the connection speaks it, and whether the
  // reply streams. A batched reply goes unstreamed.
  type Wire = { format: 'chat-completions' | 'responses' | 'anthropic-messages' | 'gemini'; stream: boolean };
  // The user's act on a message, once saved: edit, select (another version shown), delete, restore; polish: 다시
  // 다듬기 rewrote the version; unpolish: 다듬기 전으로 복원 put back the reply as its model wrote it. replaced: with edit,
  // polish and unpolish, the version this one took the place of; previous: with select, the version shown before.
  // picture: told only to the tool whose picture it is, which the user deleted (removed) or brought back with 되돌리기,
  // on the version the change names, in its slot ('' the unnamed one).
  type Change = At & { kind: 'edit' | 'select' | 'delete' | 'restore' | 'polish' | 'unpolish' | 'picture'; replaced?: string; previous?: string; picture?: { slot: string; removed: boolean } };
  // messages, versions: each copy's id by the original's. kind: a branch, the story up to a message (분기), a copy of
  // the whole chat (사본), or a chat carried on with the memory (이어가기), which copies only the messages no record
  // holds yet, or none. after: in the new chat, the id of the message a branch splits after; null for the others.
  type Branched = { from: string; messages: Record<string, string>; versions: Record<string, string>; kind: 'branch' | 'copy' | 'carry'; after: string | null };
  // reply, opened, change, branch, menu, action, illustrate and input run one at a time for a tool in a chat, in the order they came. The
  // events of a turn (sending, requesting, prompt, wiring, tool, replying, writing, illustrating) do not wait for them: the next turn's
  // may run while a reply's handler is still under way.
  // An event about one message (reply, action, illustrate) reads the story as it stood at that message's version, the
  // messages after it and their writes left out, and its state writes stand on that version, so a swipe, a branch or a
  // later run replays them where they were made. writing and illustrating read it as their turn holds it, through the
  // reply being written; showing, through the last message of the stretch.
  interface Events {
    reply(chat: Chat, reply: Replied): void | Promise<void>;                // a reply was saved
    // The user opened this chat's screen: once each time it comes up, a reload of the app included.
    opened(chat: Chat): void | Promise<void>;
    // The reply being written grew. It runs beside the turn, one at a time, at most a few times a second: what grew
    // while it ran comes together in the next, so not every growth is told, and the end of the reply may not be, which
    // reply tells once it is saved. Nothing is saved in it, so its writes throw.
    writing(chat: Chat, reply: Writing): void | Promise<void>;
    // a reply about to be saved, after the bot's Lua: a text answered is saved instead. No deadline: the turn waits,
    // naming this tool, and the user may stop the wait, which saves the reply as it came. A page that reloads meanwhile
    // runs it again on the reply it picks up. The story cannot be changed here.
    replying(chat: Chat, text: string, turn: Turning): string | void | Promise<string | void>;
    // The same after the bot's Lua; the story cannot be changed in them. sending: the user's message about to be saved,
    // where turn's message says it will stand. requesting: the request about to be sent, which a list answered
    // replaces. Both wait as replying does, a stop passing on what came. showing: messages about to be shown, a stretch
    // at a time, whose texts answered (one per message, in order) are shown instead; 5 s deadline, past which they show
    // as they came; nothing is saved in it, so its writes throw.
    sending(chat: Chat, text: string, turn: Turning & { message: At }): string | void | Promise<string | void>;
    requesting(chat: Chat, messages: RequestMessage[], turn: Turning): RequestMessage[] | void | Promise<RequestMessage[] | void>;
    showing(chat: Chat, shown: Shown[]): string[] | void | Promise<string[] | void>;
    // A model call the bot's own scripts make in this chat (Lua's LLM and axLLM), about to be sent, which a list
    // answered replaces; role: the model it asks for. Never a tool's own call (Chat.model). 5 s deadline, past which
    // it goes as it came, and nothing is saved in it, as in showing.
    calling(chat: Chat, messages: ModelMessage[], role: 'main' | 'aux'): ModelMessage[] | void | Promise<ModelMessage[] | void>;
    // The Risu adapter's paired translate replacers. Only explicitly enabled Risu plugins receive these.
    translating(chat: Chat, messages: ModelMessage[]): Promise<ModelMessage[]>;
    translated(chat: Chat, text: string): Promise<string>;
    // needs //@uses body, which the user allows once per plugin: reaches no other tool, and reaches this one from the
    // next request after the user allows it, until they take it back. The body of the chat's own reply
    // request as its provider gets it, before each round of the reply (a model's tool calls make more than one), in
    // the wire's own fields: a JSON object answered is sent instead and kept as sent in 요청 원문 (응답 정보), with this
    // tool named on the cache tab as having rewritten it. It is not handed a tool's own model calls (Chat.model), the
    // bot's scripts' (calling), a feature's (번역, 장기 기억, 삽화…), nor a batch's later asks after its answer. The
    // fields the app reads the reply by stay as built: an answer that changes model, stream or stream_options is not
    // sent, and the request goes as the one before left it. It waits as requesting does, a stop ending it, in pack
    // order after requesting; nothing is saved in it, so its writes throw.
    wiring(chat: Chat, body: { [key: string]: Json }, wire: Wire): { [key: string]: Json } | void | Promise<{ [key: string]: Json } | void>;
    // This turn's slots, asked before the request is built. It waits as replying does, a stop ending the turn, so what a
    // turn needs made first (a recall, a summary, a note for the reply, by a model call if need be) is made here and
    // answered as tool: the app places it in the prompt's tool slot, after the history where the prompt has none, so
    // the cached part of the request stays whole.
    prompt(chat: Chat, turn: Turn): PromptAnswer | Promise<PromptAnswer>;
    change(chat: Chat, change: Change): void | Promise<void>;               // the user changed a message
    branch(chat: Chat, from: Branched): void | Promise<void>;              // chat is the new branch
    menu(chat: Chat, item: string): void | Promise<void>;                   // a //@menu item pressed in the chat's ⋯
    action(chat: Chat, item: string, message: At): void | Promise<void>;   // a //@action item pressed on a message
    // The chat's 삽화 is wanted for a message, by 자동 삽화 after a reply or by the user's press, and this tool holds
    // it: analyse, draw (Chat.draw) and attach (Chat.picture) as it sees fit; the app draws nothing of its own. While
    // it runs the message says so under this tool's name, with what Chat.progress last said. A throw, or a press that
    // ends with no picture attached, shows as a failed 삽화 the user may try again. A picture that would cost is
    // refused (draw answers costs) unless the user's settings spend unasked; the user is then offered to draw anyway,
    // which runs this event again with every draw in it paid for. Runs in the tool's line, after its reply handler.
    illustrate(chat: Chat, ask: Illustrate): void | Promise<void>;
    // 자동 삽화 is on, this tool holds the chat's 삽화, and one more paragraph of the reply being written is finished:
    // a picture drawn and put here (Chat.draw, Chat.picture) shows under the reply while it is still written. It runs
    // beside the turn, one at a time: paragraphs finished while it runs come together in the next. illustrate still
    // comes once the reply is saved, after this handler has ended, for what is left to draw. Nothing but pictures is
    // saved in it, so its other writes throw, and the message shows no progress. A picture that would cost is
    // refused (draw answers costs) unless the user's settings spend unasked; illustrate then offers it. A reply
    // first heard part written (one continued, or picked up after a reload) tells nothing of the paragraphs it began
    // with, and a reply continued keeps the pictures of the one it continues, each in its slot.
    illustrating(chat: Chat, ask: Illustrating): void | Promise<void>;
    // A //@input item pressed from the //@composer button, with the chat input's text as typed ('' when empty): a text
    // answered replaces it, which the user can undo. No deadline: the user waits and may stop it, which aborts its calls.
    input(chat: Chat, item: string, text: string): string | void | Promise<string | void>;
    // The chat model called a //@tool tool while writing a reply, with its arguments: the text answered goes back to the
    // model, which then goes on with the reply. The reply is not saved yet, so the story cannot be changed here; state,
    // data and badge writes land with it. No deadline: the user may stop the reply, which aborts its calls. round: the
    // reply's model call the call came in, from 1.
    tool(chat: Chat, name: string, args: { [key: string]: Json }, turn: Turning & { round: number }): string | Promise<string>;
    settings(settings: Settings): void | Promise<void>;                     // fields changed, on the plugin's page or in the menu a field shows in
    open(): void | Promise<void>;                                           // the user opened a frame tool's page
    message(data: Json): void;                                              // from the other side (page <-> background)
  }
  // The app's colours under the user's theme and mode, each a CSS color: page is the ground, surface a box on it, line
  // a border, muted the lesser words, onAccent what stands on an accent fill, current the ground of the row that is
  // the open one, warn what warns. The page's root holds each as a custom property too (--hazelle-page …
  // --hazelle-warn). Read once, as the page starts: a change of theme reloads it.
  type Colors = { page: string; surface: string; line: string; text: string; muted: string; accent: string; onAccent: string; current: string; warn: string };
  type Look = { theme: 'dark' | 'light'; colors: Colors };
  interface Page { readonly chat: Chat | null; readonly theme: 'dark' | 'light'; readonly colors: Colors; close(): void }
  // A box of a frame tool's layer in its own viewport: left, top, right, bottom.
  type LayerBox = [number, number, number, number];
  // A pointer on nothing of a layer's own: a touch that landed there (down) and ended (up), a mouse that moved there
  // (over).
  type LayerMiss = 'down' | 'up' | 'over';
  interface LayerPress { type: 'click' | 'pointerdown' | 'pointerup'; clientX: number; clientY: number; button: number; buttons: number; altKey: boolean; ctrlKey: boolean; shiftKey: boolean; metaKey: boolean }
  // A node of a message's text: its tag, each data- attribute its bot's HTML gave it with its value (none for a node
  // with no mark), and which it is, the nth from 0 of the of nodes of that message with that tag and them all.
  interface LayerNode { tag: string; data: [string, string][]; nth: number; of: number }
  type Binary = ArrayBuffer | Uint8Array<ArrayBuffer> | Blob;
  // A frame tool's one document, which holds its listeners and its screen together (a RisuAI plugin's, through the
  // adapter). It is shown on the tool's page only while it asks to be; closing the page hides it.
  type DeviceMethod = 'PUT' | 'PATCH' | 'DELETE';
  interface Frame {
    // The frame adapter also reads and writes binary values in its plugin's storage.
    readonly storage: Storage<Json | Binary>;
    createInlay(chat: Chat, bytes: Uint8Array, label: string | null): Promise<string | null>;
    inlayPermission(): Promise<boolean>;
    request(chat: Chat, url: string, init: FetchInit<'GET' | 'POST' | DeviceMethod>): Promise<FetchAnswer<ReadableStream<Uint8Array<ArrayBuffer>> | null>>;
    chat(): Promise<Chat | null>;              // the chat open for it now; null on the module page with no chat
    show(): void;                              // brings its page up with this document in it
    hide(): void;                              // and closes that page
    menu(items: { id: string; label: string }[]): void;   // its ⋯ items in the chat, replacing the last; pressed: 'menu'
    // Its items in each message's ⋯, replacing the last, as a header's //@action items are; pressed: 'action'. Rejects
    // past 3 items or a label past 16 characters, as the header's limits.
    actions(items: { id: string; label: string }[]): Promise<void>;
    // The tools the chat model may call while it writes a reply, replacing the last, each as a header's //@tool line
    // holds one; called: 'tool'. A turn offers the ones held when it begins. Rejects a tool that line would not take,
    // and a name twice.
    functions(items: { name: string; description: string; parameters?: { [key: string]: Json } }[]): Promise<void>;
    blocked(directive: string, origin: string): void;
    missing(name: string): void;               // tells 점검 it met a name the API it was written for has and this one lacks
    // Its layer over the open chat (design §6.10), which the app shows in place of its page while that chat's screen
    // is up. layer: the layer's boxes, replacing the last: takes are the ones that take pointer input, shows the ones
    // that are only seen and are pressed through. missed: a pointer is on nothing of its own, so the app takes that
    // pointer. layered: told when the app shows the layer and in which mode, and again whenever the app has given its
    // pointer input back. layer throws past 64 boxes in either list, or on a box that is not four finite numbers, and
    // the last layer stands.
    layer(takes: LayerBox[], shows: LayerBox[]): void;
    missed(what: LayerMiss): void;
    layered(listener: (on: boolean, theme: 'dark' | 'light') => void): void;
    // Chat.rendered of a chat's rows in one call, in their order, each null as there; css is the sheet they share.
    // redrawn: told once after such an answer when that chat's screen draws its rows anew or leaves, so the answer may
    // no longer be what is shown; the next answer is told of again.
    rendered(chat: string, at: (At | null)[]): Promise<{ css: string; rows: (Omit<Rendered, 'css'> | null)[] }>;
    redrawn(listener: () => void): void;
    // Where a chat's screen is drawn now, in the layer's own coordinates, which are the window's: the screen itself
    // (row left out), a message's row by its id or the greeting's (null), or inside that row a node its bot's HTML
    // marked. null: the row is not drawn now (a long chat draws the ones near the view), or the row holds another
    // number of such nodes than the node says, so which is meant cannot be told.
    place(chat: string, row?: string | null, node?: LayerNode): Promise<LayerBox | null>;
    // Where that chat's composer is drawn now, which lies over the foot of its screen; null while the screen is not up.
    composer(chat: string): Promise<LayerBox | null>;
    // room: asks the app to keep a room this tall (CSS px) under a message of the frame's open chat, by its id or the
    // greeting's (null), replacing its last there; 0 gives it back. The app draws it between the message's words and
    // its tools, under a line with the plugin's name the user may fold, at most as tall as a pinned 상태창 (45% of the
    // screen's height), and the layer is shown over the part of it in view as the app measures it, whatever the tool's
    // own boxes say: what it draws past the room is cut. Rejects for a chat that is not the frame's open chat, a
    // message that chat does not hold, or a height that is not a finite number of 0 or more. The rooms are kept
    // while the frame restarts and given back when the tool is off in the chat or the chat's screen leaves. A RisuAI
    // plugin's adapter asks one for the boxes the plugin writes on a message's row, as tall as they lie there.
    // roomed: where its rooms are drawn now, in the layer's own coordinates, told whenever one came, went or moved
    // (the chat scrolled, the window changed, a row grew), at most once a frame. A room of a row not drawn now, or one
    // the user folded or hid in the chat, is left out.
    room(chat: string, row: string | null, height: number): Promise<void>;
    roomed(listener: (rooms: { row: string | null; box: LayerBox }[]) => void): void;
    // pressed: told of a press on the chat's screen under the layer, where and with what, never on what: a pointer
    // down, up or a click on the messages, which is the app's and stays the app's. With place it tells a plugin
    // whether a node its bot marked was pressed.
    pressed(listener: (press: LayerPress) => void): void;
    // The mode and colours where it is shown now, its page or its layer; null while neither is up.
    look(): Promise<Look | null>;
    // tell: a word to another frame tool by its name; heard: the words others send this one, each with its sender's
    // name. A word is heard only where each of the two names the other (a RisuAI plugin's //@allowed-ipc lines), the
    // user let both talk with other plugins, asked once per plugin, and the other is running; any other is dropped
    // untold, as RisuAI drops it. tell throws not-allowed while the user has not let this one.
    tell(plugin: string, channel: string, data: Json): Promise<void>;
    heard(listener: (from: string, channel: string, data: Json) => void): void;
  }
  // A module of this tool's own making in the user's library (Api modules). file: the module as a module file holds
  // it, the JSON 모듈 가져오기 reads and 내보내기 writes, without its pictures; assets: those, each as a Card's are
  // told. always: on for every chat.
  interface MadeModule { id: string; always: boolean; file: { [key: string]: Json }; assets: CardAsset[] }
  // A module of the user's library (Api libraryModules), told as MadeModule tells one. made: this tool made it. on:
  // where it is on besides always.
  interface LibraryModule extends MadeModule { made: boolean; on: UsedIn }
  // A chat of Api chats. name: as the app lists it. at: when it was last written in, and preview: the line the list
  // shows under its name, each null while the app has not read the chat since it was last written. starred, folder and
  // origin: as Chat tells them.
  type ListedChat = { id: string; name: string; at: number | null; preview: string | null } & Pick<Chat, 'starred' | 'folder' | 'origin'>;
  // Every number the app holds a tool to (Api limits), each in the unit its name ends in (Bytes, Chars, Ms, AMinute; a
  // count otherwise) and told again beside the call it holds. callsInFlight: this tool's calls unanswered at once, past
  // which one rejects with too-many-calls. rowBytes: a ChatData value, a Storage value kept in place, and a draft in
  // 코드 편집. keyChars: a Storage or ChatData key and a Chat.picture slot. writesAMinute: the tool's saves, past which
  // the call that saves throws too-many-writes (the README names what counts). actions, labelChars, composerChars,
  // models, toolNameChars, settingLines: the header's lines. stuckMs: a tool that has not loaded, or has answered no
  // heartbeat, this long is stopped; stalls: such stops in a row, after which it stays off until the app reloads.
  // writingEveryMs: the least time from one writing event to the next. fileBytes: a plugin's file. accountCallsAMinute:
  // what flood holds a tool to in a chat whose 삽화 or memory it has, in place of modelCallsAMinute.
  type ApiLimits = {
    readonly modelCallsAMinute: number; readonly accountCallsAMinute: number; readonly callsInFlight: number; readonly modelPictures: number; readonly modelPictureBytes: number; readonly embedTexts: number; readonly embedTokens: number;
    readonly decideQuestions: number; readonly decideIdChars: number; readonly decideOptions: number; readonly decideLevels: number;
    readonly storageValueBytes: number; readonly storageBytes: number; readonly binaryValueBytes: number; readonly binaryBytes: number; readonly inlayPixels: number; readonly localReplyBytes: number; readonly responseMs: number; readonly rowBytes: number; readonly chatDataBytes: number; readonly keyChars: number; readonly writesAMinute: number;
    readonly noticesAMinute: number; readonly undoablesAMinute: number; readonly badgeChars: number; readonly progressChars: number;
    readonly actions: number; readonly labelChars: number; readonly composerChars: number; readonly models: number; readonly toolNameChars: number; readonly settingLines: number;
    readonly pictureSlots: number; readonly portraits: number; readonly layerBoxes: number; readonly nodeMarks: number;
    readonly deadlineMs: number; readonly stuckMs: number; readonly stalls: number; readonly writingEveryMs: number; readonly fileBytes: number;
  };
  interface Api {
    // Unreleased until tools are published (design §6.10, phase 3): version 1 changes in place until then.
    readonly api: 1;
    readonly tool: { name: string; author: string; displayName: string; version: string };
    readonly context: 'background' | 'page' | 'frame';
    readonly limits: ApiLimits;
    on<E extends keyof Events>(event: E, handler: Events[E]): void;   // events reach background and frame, except 'message'
    readonly storage: Storage;
    readonly assets: Assets;
    settings(): Promise<Settings>;
    setSetting(key: string, value: string | number | boolean): Promise<void>;   // one of its own fields; throws on a value the field cannot hold
    account(): Promise<Account>;
    // Both need //@uses chats, which the user allows once per plugin: the account's chats past the one open.
    // chats: those of a character (Account characters), or with null the chats with no character, in an order that
    // holds: a chat keeps its place until one before it is removed. null while the user has not allowed it.
    // read: one of them, whole. Throws not-allowed, and gone for a chat the account no longer has.
    chats(character: string | null): Promise<ListedChat[] | null>;
    read(chat: string): Promise<ChatRead>;
    // The four need //@uses modules, which the user allows once per plugin. The first three are of modules of this
    // tool's own making, which the user finds in the library with every other and may turn off or remove.
    // modules: the ones it made; null while the user has not allowed it.
    // saveModule: makes one from a module file's JSON, or rewrites in place the one it made under the same id of the
    // file's, so it stays on wherever it was. pictures: its own saved assets (assets.save), each under the name the
    // module knows it by; one of them left out leaves the module. Answers the module's id. Throws not-allowed, and on
    // an asset it did not save.
    // setModuleAlways: turns one it made on for every chat, or off. Throws gone for a module that is none of its own.
    // libraryModules: every module of the user's library, its own among them and plugins left out, to read; null while
    // the user has not allowed it.
    modules(): Promise<MadeModule[] | null>;
    saveModule(file: { [key: string]: Json }, pictures?: SavedAsset[]): Promise<string>;
    setModuleAlways(id: string, on: boolean): Promise<void>;
    libraryModules(): Promise<LibraryModule[] | null>;
    post(data: Json): void;
    readonly page: Page | null;                  // null in background and frame
    readonly frame: Frame | null;                // only in frame
  }
}

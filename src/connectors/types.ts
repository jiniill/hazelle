import type { HttpRequest } from '../contracts/http';
import type { Rates } from './models-dev';
import type { Accepts, Carries, ModelSettings, Pdf, Takes } from './settings';

export type Protocol = 'chat-completions' | 'anthropic-messages' | 'gemini' | 'responses';

// Refused before any network call. The code names the reason; the UI words it.
export class ConnectorError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export type Endpoint = { baseUrl: string; protocol: Protocol };

export type Connection = {
  type: string;
  label: string;
  // Only generic connections set these; built-in types own their endpoint.
  baseUrl: string | null;
  protocol: Protocol | null;
  // Non-pools hold one account and no turns; pools always have turns.
  accounts: Account[];
  turns: Turns | null;
  // Catalog snapshots keep pickers and requests independent of a catalog fetch.
  starred: Starred[];
  // Absent follows the account; 0 disables retries. A model's profile can override this (retriesOf).
  retries?: number;
  // One of the type's locations (ConnectionType locations); absent is its first.
  location?: string;
  // The type's long context turned on (ConnectionType longContext); absent is off.
  longContext?: true;
};

// name: who signed in, shown only on 연결; the label stays the type's own. A pasted key names no one.
export type Account = { id: string; secret: string; name?: string };

// Groups rotate monthly on local day 1–28; each account belongs to exactly one, in pick order.
// anchor identifies the group at the stored cycle (model/turns cycleOf).
export type Turns = { day: number; groups: Group[]; anchor: { group: string; cycle: number } };
export type Group = { id: string; name: string; accounts: string[] };

export type Modality = 'text' | 'image' | 'audio' | 'video' | 'file' | 'embedding' | 'decision';

// null means neither the catalog nor models.dev says. It is shown as unknown, never as "no".
export type Model = {
  id: string;
  name: string;
  input: Modality[] | null;
  output: Modality[] | null;
  contextLength: number | null;
  // As the catalog states it; read it through replyLimit.
  maxOutput: number | null;
  reasoning: boolean | null;
  tools: boolean | null;
  // null means the connection's own. 'unsupported' means only formats this app does not speak yet, so a request is
  // refused before sending.
  protocol: Protocol | 'unsupported' | null;
  // Catalogs that say nothing about request settings keep the Takes fields null.
  takes: Takes;
  // Absent when neither the model list nor models.dev prices it.
  price?: Rates;
  // The maker as the provider's model list names it (Copilot's vendor); absent where the list names none.
  vendor?: string;
  // Whether it takes the provider's own web search, where the model list says (Anthropic's server_tools); absent
  // where the list says nothing, which is unknown.
  webSearch?: boolean;
};

// Preserved on catalog refresh; excluded from snapshots.
type Own = {
  // Absent in Starred uses the default profile.
  profile: string;
  // Only additional copies have their own key: `#` followed by an id.
  entry: string;
  label: string;
  // Used only when catalog inputs are unknown (seesPictures).
  pictures: true;
  // The one Host a gateway is asked to send this entry's calls to (ConnectionType hosts); absent lets it pick.
  host: string;
};
const OWN: (keyof Own)[] = ['profile', 'entry', 'label', 'pictures', 'host'];
export type Starred = Model & Partial<Own>;

export const ownOf = (model: Starred): Partial<Own> => Object.fromEntries(OWN.flatMap((field) => (model[field] === undefined ? [] : [[field, model[field]]])));
export const snapshotOf = (model: Starred): Model => Object.fromEntries(Object.entries(model).filter(([field]) => !(OWN as readonly string[]).includes(field))) as Model;

// The first entry uses the model id; copies use their own key. Existing ModelRefs keep naming the first entry.
export const entryKey = (model: Pick<Starred, 'id' | 'entry'>) => model.entry ?? model.id;
export const entryName = (model: Pick<Starred, 'name' | 'label'>) => model.label ?? model.name;
export const entryOf = (connection: Pick<Connection, 'starred'>, key: string) => connection.starred.find((model) => entryKey(model) === key);
export const entriesOf = (connection: Pick<Connection, 'starred'>, id: string) => connection.starred.filter((model) => model.id === id);
export const entryTerms = (model: Starred) => [entryName(model), model.name, model.id];

export type ChatMessage = {
  role: 'system' | 'user' | 'assistant';
  // Picture-only messages omit text on the wire.
  content: string;
  // Cache through this message, only when enabled; codecs translate this marker, never send it verbatim.
  cache?: true;
  // Set only by Codec.pack; sent as a file ahead of pictures.
  document?: string;
  // Refused before sending unless seesPictures accepts the model; encoded by the codec.
  pictures?: InputPicture[];
  // Row ids, not bytes, cross the worker and scripts. runtime/pictures resolves them before codecs run.
  inlays?: string[];
  // Assistant only: the tools the model called in this turn.
  calls?: ToolCall[];
  // User only: the answers to the calls of the assistant message before it, ahead of any content. A user turn, as
  // Messages and Gemini take them; chat-completions and Responses send them as items of their own.
  results?: ToolResult[];
};
// parameters: a JSON Schema object.
export type ToolDef = { name: string; description: string; parameters: Record<string, unknown> };
// arguments: the JSON text as the model sent it, unparsed, so unreadable arguments are answered as such. echo: what the
// format needs sent back with the call, read and written by the same codec alone (Gemini's thoughtSignature, the
// thinking blocks Messages put before it); the caller passes it on untouched.
export type ToolCall = { id: string; name: string; arguments: string; echo?: unknown };
// name: Gemini answers a call by its name, not its id.
export type ToolResult = { id: string; name: string; text: string };
// type: the media type; data: the bytes as base64.
export type InputPicture = { type: string; data: string };
// A catalog output limit as large as the context window says only that the reply shares the window: the reply length
// is unknown. Ruled where the limit is read, not where a catalog is parsed, so a stored snapshot follows it too.
export const replyLimit = ({ contextLength, maxOutput }: Pick<Model, 'contextLength' | 'maxOutput'>): number | null =>
  maxOutput !== null && contextLength !== null && maxOutput >= contextLength ? null : maxOutput;
export const seesPictures = (model: Pick<Starred, 'input' | 'pictures'>) => (model.input === null ? model.pictures === true : model.input.includes('image'));
export const carriesPictures = (message: ChatMessage) => (message.pictures?.length ?? 0) > 0;
// webSearch: the provider's own web search is asked for (ConnectionType webSearch). A route that cannot search refuses
// the request before it is sent; it is never sent without.
export type ChatRequest = { model: Starred; messages: ChatMessage[]; settings: ModelSettings; tools?: ToolDef[]; webSearch?: true };

// A missing count stays null. Filling it with 0 would read as a measured zero and shrink totals.
export type Usage = {
  inputTokens: number | null;
  cachedInputTokens: number | null;
  cacheWriteInputTokens: number | null;
  outputTokens: number | null;
  reasoningTokens: number | null;
};

// price-list is an estimate: catalog prices can lag behind the provider's.
export type Cost = { unit: 'usd' | 'credit'; amount: number; source: 'reported' | 'price-list' };

// Units are never summed together. free: the allowance only the models the catalog prices at nothing draw on.
export type Meter =
  | { kind: 'left'; label: string; unit: MeterUnit; amount: number; limit: number | null; resets: MeterReset | null; free?: true }
  | { kind: 'spent'; label: string; unit: MeterUnit; amount: number };
export type LeftMeter = Extract<Meter, { kind: 'left' }>;

// concurrency: units a provider's plan lets requests hold at once (Featherless), not a count of requests. percent: a
// share of an allowance the provider states only as a share (NovelAI's usage limit), out of a limit of 100.
export type MeterUnit = 'usd' | 'credit' | 'requests' | 'tokens' | 'concurrency' | 'percent';
export type MeterReset = 'daily' | 'weekly' | 'monthly' | { at: number };

type MeterRequest = { request(secret: string): HttpRequest; parse(payload: unknown): Meter[] | null; plan?(payload: unknown): string | null };

export type Phase = 'text' | 'reasoning';

// tier: the service tier the reply says served it; null where it names none.
// calls: the tool calls read so far; at is the codec's own key for a call's later chunks (an index, an item id).
// refusal: the sentence a provider sent in place of the reply, where it has a field of its own for one.
// webSearch: what the reply says of its own web search so far (connectors/web-search); absent while it says nothing of
// one.
export type StreamFacts = { rawUsage: Record<string, unknown>; finishReason: string | null; id: string | null; tier: string | null; calls: (ToolCall & { at: number | string })[]; refusal?: string; webSearch?: WebSearched };

// A page a reply cites. title: null where the provider names none.
export type Source = { url: string; title: string | null };
// A reply's own web search: the queries it names and the pages it cites, each once, in the reply's order. Either may
// be empty: a provider may name no query, and a search may end with nothing cited.
// billed: the searches the provider's usage counts, charged apart from the tokens; absent where it counts none.
export type WebSearched = { queries: string[]; sources: Source[]; billed?: number };

export type Terminal = { state: 'completed' } | { state: 'failed'; error: string; code?: string };

// Cache encoding: text-block cache_control, a provider-specific message field, or prompt_cache_key.
// A key routes prefix caching but marks no point.
export type CacheMark = { kind: 'part' } | { kind: 'message'; field: string } | { kind: 'key' };
// accepted null: whether the model reads it is not known; it is sent all the same.
export type CacheWay = { mark: CacheMark; accepted: Accepts };

// A connection type never re-implements a wire format; it adds to one through its own hooks.
export type Codec = {
  authHeaders(secret: string): Record<string, string>;
  // Build before fetching credentials; add authentication only after the build succeeds.
  listModels(endpoint: Endpoint): HttpRequest;
  // null when the payload is not a model list at all, which is not the same as an empty one.
  parseModels(payload: unknown): Model[] | null;
  carries: Omit<Carries, 'cache' | 'discount' | 'pdf'>;
  // null for a format with no cache mark of its own; a connection type may state one (ConnectionType cachePoints).
  cache: CacheWay | null;
  // The wire sends every system message ahead of the others (Messages' system field), so a provider's cache reads them
  // first, whatever their place in the prompt.
  // Where the API takes system text only before the conversation (one system field), a system message after the first
  // other message stays in place as a user message after this prefix, RisuAI's own for the API; null where system
  // messages are sent in place, unless the connection type says otherwise (ConnectionType inlineSystem).
  inlineSystem: string | null;
  // Runs after cache points are assigned, before chat builds the request.
  pack?(messages: ChatMessage[], pdf: Pdf): ChatMessage[];
  // fields override the format's body; mark is the route's cache encoding. own: the provider's own tools the request
  // goes with (ConnectionType webSearch), sent after the functions.
  chat(endpoint: Endpoint, request: ChatRequest, fields: Record<string, unknown>, mark: CacheMark | null, own: Record<string, unknown>[]): HttpRequest;
  read(event: unknown, facts: StreamFacts, append: (phase: Phase, text: string) => void): void;
  terminal(event: unknown): Terminal | null;
  // The stream has no end marker: one that closes after a finish reason counts as ended by it. Not a terminal, which
  // would stop reading at the first event naming a finish reason and lose whatever a later one holds.
  endsByClosing?: true;
  // null when the payload is not this format's reply at all.
  whole(payload: unknown, facts: StreamFacts, append: (phase: Phase, text: string) => void): Terminal | null;
  truncated(finishReason: string): boolean;
  // The provider ended the reply by refusing it (a safety filter, most often), with or without text before it.
  refused(finishReason: string): boolean;
  usage(raw: Record<string, unknown>): Usage;
  embeds: Embeds | null;
};

export type EmbedPurpose = 'query' | 'document';

// Format support alone is insufficient: ConnectionType.embeds decides provider support.
export type Embeds = {
  // Maximum texts per request; null sends the whole call at once.
  perRequest: number | null;
  // Omit as if unsupported by the format; provider fields override the body (embedPurpose).
  request(endpoint: Endpoint, model: Model, texts: string[], as: EmbedPurpose | null, fields: Record<string, unknown>): HttpRequest;
  // One vector per input, in order; null for an invalid reply. Provider cost hooks read raw usage.
  parse(payload: unknown, count: number): { vectors: number[][]; usage: Usage; raw: Record<string, unknown> } | null;
};

// A decision call's questions, as the Gemini Decisions API and TypeSafe's both word them: noul a yes or no, choice one
// of its options, score a level of its rubric, lowest first. Their shared bounds are connectors/decide's.
export type DecideQuestion =
  | { type: 'noul'; instructions: string; criteria?: { true: string; false: string } }
  | { type: 'choice'; instructions: string; criteria: Record<string, string> }
  | { type: 'score'; instructions: string; criteria: string[] };
// noul: the probability of yes. choice: the likeliest option, with each option's probability. score: the
// probability-weighted level, counted from 0, with each level's probability in the rubric's order.
export type Decision =
  | { type: 'noul'; noul: number }
  | { type: 'choice'; choice: string; probabilities: Record<string, number> }
  | { type: 'score'; score: number; probabilities: number[] };

// A decision model reads the input once and answers every question, writing no text.
export type Decides = {
  request(endpoint: Endpoint, model: Model, input: string, questions: Record<string, DecideQuestion>): HttpRequest;
  // One answer per question asked; null for an invalid reply. Provider cost hooks read raw usage.
  parse(payload: unknown, questions: Record<string, DecideQuestion>): { answers: Record<string, Decision>; usage: Usage; raw: Record<string, unknown> } | null;
};

// Absent hooks inherit the codec. Static models replace fetching; image-only types have no chat endpoint.
// endpointFor reads a non-pool secret (e.g. Vertex project) and the connection's location, returning null for an
// invalid key or a location the type does not list.
export type ConnectionType = TypeHooks &
  (
    | { endpoint: Endpoint; endpointFor?: never; models?: Model[] }
    | { endpoint?: never; endpointFor: (secret: string, location?: string) => Endpoint | null; models?: never }
    | { endpoint?: never; endpointFor?: never; models: Model[] }
  );

export type KeyParts = {
  label: string;
  fields: { id: string; label: string; lines?: number; placeholder: string; help?: string }[];
  join: (values: Record<string, string>) => string;
};

type TypeHooks = {
  browser: false | { headers?: Record<string, string> };
  id: string;
  label: string;
  group: 'gateway' | 'maker' | 'subscription';
  // Listed again under 주요 on 연결 추가, ahead of the groups (user, 2026-10-04).
  major?: true;
  description: string;
  keyPage?: string;
  // Multiline/file secrets may also expose folded parts; join returns empty until required parts are filled.
  keyForm?: { label: string; lines: number; placeholder: string; accept: string; parts?: KeyParts };
  routes?: Partial<Record<Protocol, string>>;
  // Where the provider serves a connection's calls, for a type whose endpointFor takes more than one place (Vertex AI's
  // global and multi-region endpoints). The first choice is where a connection naming none is served.
  locations?: { label: string; help: string; choices: { id: string; label: string }[] };
  // A longer input than the provider takes by default, asked for by headers its documentation advises against sending
  // by default, so a connection sends them only once turned on (Connection longContext). Laid over its decision calls.
  longContext?: { label: string; help: string; headers: Record<string, string> };
  // Absent for a type the user connects by signing in: there is no key to paste.
  detect?: { key: RegExp | null; host: string };
  signIn?: SignIn;
  // Beside the key form, never in its place: signIn stands in for the form, a grant fills it.
  grant?: Grant;
  // One connection may hold several signed-in accounts; the core picks one per reply, by its group's turn and by the
  // allowance its meters leave.
  pool?: true;
  exchange?: { request(secret: string): Promise<HttpRequest>; parse(payload: unknown): Token | null };
  headers?: (credential: string) => Record<string, string>;
  // The model list at an address of the provider's own, in place of the codec's (Vertex AI lists models outside a project).
  listModels?: (endpoint: Endpoint) => HttpRequest;
  parseModels?: (payload: unknown) => Model[] | null;
  // Reasoning by a token budget, in a field of the provider's own where its codec has none. Its
  // parseModels says which models take one.
  reasoningBudget?: (tokens: number) => Record<string, unknown>;
  // Laid over the headers of a chat request that carries pictures, and only of one: Copilot's vision flag.
  pictureHeaders?: Record<string, string>;
  // How its endpoint takes a cache point, per model, where the format has no mark of its own (chat completions).
  cachePoints?: (model: Model) => CacheWay;
  // The codec's inlineSystem, where the format sends system messages in place but the provider refuses one after the
  // conversation began (Mistral, after an assistant or tool message).
  inlineSystem?: string;
  cost?: (reply: { facts: StreamFacts; usage: Usage | null; model: Model }) => Cost | null;
  // 할인 받기: the lane a 설정 묶음's discount switch takes; without one the switch is not offered. No pool type has one,
  // so a batch waited for after a reload is asked about with the connection's one account.
  discount?: Discount;
  // Asked with the stored credential, all at once. They are also the check that a pasted key works, where the model
  // list is public (OpenRouter's is): a key every one of them refuses is not saved.
  meters?: MeterRequest[];
  // The provider's own usage page, linked beside the figures, or alone where it reports none (Ollama Cloud).
  usagePage?: string;
  // A gateway's list of who serves a model, and the fields that hold a call to the one an entry picked (Starred host).
  hosts?: Hosts;
  // A cost the provider books only after the reply, looked up by the reply's id. Until it is booked
  // the lookup answers 404.
  settle?: { request(secret: string, id: string): HttpRequest; parse(payload: unknown): Cost | null };
  draws?: Draws;
  speaks?: Speaks;
  // In place of its codec's (Vertex AI). null: the type serves no embeddings, or its codec's embeddings were not verified
  // against it (design §4, docs research/embeddings-spike.md).
  embeds?: Embeds | null;
  // An embedding call's purpose in a field of the provider's own, where its format has none (Voyage's input_type).
  embedPurpose?: (as: EmbedPurpose | null) => Record<string, unknown>;
  // The type serves decision calls. No codec holds their wire: Gemini's is its own, and TypeSafe's (typesafe systemOne)
  // is the one OpenRouter serves too.
  decides?: Decides;
  // The provider's own web search, as its documentation gives it; a type without one searches for no model.
  webSearch?: WebSearch;
};

// tool: its entry among a request's tools. accepted: null where no catalog says whether the model takes it; it is sent
// all the same. withTools: the provider takes it in one request with function tools; where it does not, a request that
// asks for both is refused before it is sent. billed: the searches a reply's raw usage counts, where it counts them.
export type WebSearch = { tool: Record<string, unknown>; accepted: (model: Model) => Accepts; withTools: boolean; billed?: (raw: Record<string, unknown>) => number | null };

export type Discount = {
  // Multiply prices only when the lane served the call, never merely because it was requested.
  rates: DiscountRates;
  // null means the catalog does not say.
  accepted: Accepts;
  // The lane runs only at these of the type's endpoints; absent, at every one.
  at?: (endpoint: Endpoint) => boolean;
} & (
  | {
    lane: 'tier';
    // Override the request body and headers.
    fields?: Record<string, unknown>;
    headers?: Record<string, string>;
    // Must match the reply's StreamFacts.tier to apply rates.
    served: string;
    deferred?: { batches: Batches; rates: DiscountRates };
    // Only capacity refusals specific to this lane, not failures a regular call would also meet.
    busy: (status: number, code: string | null) => boolean;
  }
  // One request per batch; an answer from it qualifies for rates.
  | { lane: 'batch'; batches: Batches }
);
// id: what the gateway's fields name. discount: it serves the type's discount lane too. price: its own list price.
export type Host = { id: string; name: string; price: Rates | null; discount: boolean };
export type Hosts = { request(model: string): HttpRequest; parse(payload: unknown): Host[] | null; fields(host: string): Record<string, unknown> };

export type DiscountRates = Record<'input' | 'output' | 'cacheRead' | 'cacheWrite', number>;

// Build unauthenticated, then registry withCredential authenticates. submit takes an unstreamed codec request.
// key pairs requests/results; submitted/ended return null for foreign payloads, answer for a missing result key.
export type Batches = {
  submit(endpoint: Endpoint, model: Model, request: HttpRequest, key: string): HttpRequest;
  submitted(payload: unknown): string | null;
  check(endpoint: Endpoint, batch: string): HttpRequest;
  ended(payload: unknown): boolean | null;
  cancel(endpoint: Endpoint, batch: string): HttpRequest;
} & (
  | { results(endpoint: Endpoint, batch: string): HttpRequest; answer(body: string, key: string): BatchAnswer | null }
  | {
    results: null;
    answer(checked: unknown): BatchAnswer | null;
    running(checked: unknown): boolean;
    events(endpoint: Endpoint, batch: string, open: (request: HttpRequest) => Promise<Response | null>): AsyncIterable<unknown>;
  }
);

// A canceled Deferred turn can still bill work started before cancellation. No usage is implied by its status.
export type BatchAnswer = { kind: 'reply'; payload: unknown } | { kind: 'failed'; detail: string } | { kind: 'canceled' } | { kind: 'expired' };

// center uses 0–1 coordinates from top left. Connectors without placement merge character tags into the main prompt.
// Null generation controls use connector-held model defaults.
// unplaced, options: a plugin's request alone (Chat.draw), absent from the app's own pictures and kept with none.
// unplaced: the model places the figures itself, and their centers are unread. options: the provider's own generation
// parameters by its names, each over the connector's own value for it; one the request's other fields set is refused.
export type PictureRequest = {
  model: Model;
  prompt: string;
  negative: string;
  characters: { prompt: string; negative: string; center: { x: number; y: number } }[];
  width: number;
  height: number;
  seed: number;
  steps: number | null;
  scale: number | null;
  rescale: number | null;
  sampler: string | null;
  unplaced?: true;
  options?: Record<string, unknown>;
};

export type Picture = { bytes: Uint8Array<ArrayBuffer>; type: string };

// Image-output hook: build without credentials, then add authHeaders; parse null means no picture in the body.
export type Draws = {
  // The samplers a request may name, the default first.
  samplers: readonly { id: string; label: string }[];
  // The most characters a request may place for the model; null for a model the type does not know.
  mostCharacters(model: Model): number | null;
  // The picture as the model draws it, where it fixes a setting whatever is asked. The request and the free check are
  // given the fitted picture, and it is the one kept as sent.
  fits?(picture: PictureRequest): PictureRequest;
  request(picture: PictureRequest): HttpRequest;
  authHeaders(secret: string): Record<string, string>;
  parse(body: Uint8Array<ArrayBuffer>, contentType: string | null): Promise<Picture | null>;
  // Check cost with stored credentials before every draw. Only known-free pictures bypass user consent;
  // without this hook every picture requires consent.
  free?: { request(secret: string): HttpRequest; costs(payload: unknown, picture: PictureRequest): Costs | null };
};

// A voice a speech model reads in. labels: what the provider says of it in its own closed words, the fields 목소리
// shows. preview: the address of a sample of it, a site's file, where the provider has one.
export type Voice = { id: string; name: string; labels: VoiceLabels; preview: string | null };
export type VoiceLabels = Partial<Record<'gender' | 'accent' | 'age', string>>;
// speaker: a name for the voice that reads it, one a voice in a reading (runtime/tasks/speech); voice: that voice's id.
export type SpeechTurn = { speaker: string; voice: string; text: string };
export type SpeechRequest = { model: Model; turns: SpeechTurn[] };
export type Spoken = { bytes: Uint8Array<ArrayBuffer>; type: string };
export type VoicePage = { voices: Voice[]; next: string | null };

// Reading text aloud (design §6.19). The speech models are the type's own list: no catalog the app reads marks one.
export type Speaks = {
  models: readonly Model[];
  // The provider's limit on one request's text, in characters.
  most(model: Model): number;
  // The type's fixed voices, or the account's own, read a page at a time with its credential.
  voices: readonly Voice[] | { request(secret: string, after: string | null): HttpRequest; parse(payload: unknown): VoicePage | null };
  // How many voices one request reads in: a request's turns are of that many at most (engine/speech speechParts).
  speakers: number;
  request(speech: SpeechRequest): HttpRequest;
  authHeaders(secret: string): Record<string, string>;
  // null when the answer holds no audio.
  parse(body: Uint8Array<ArrayBuffer>, contentType: string | null): Spoken | null;
};

// plan: no free pictures on the plan. size, steps: the picture is past the free band. allowance: the free allowance
// is used up. unknown: the connection cannot say.
export type Costs = 'plan' | 'size' | 'steps' | 'options' | 'allowance' | 'unknown';

export type Token = { value: string; expiresAt: number };

// OAuth authorization code with PKCE (RFC 7636) whose exchange answers an API key: the person signs in on the
// provider's page, which sends them to back with a single-use code and the state it was given.
export type Grant = {
  site: string;
  page(challenge: string, state: string, back: string): string;
  exchange(code: string, verifier: string): HttpRequest;
  parse(payload: unknown): string | null;
};

// OAuth device authorization (RFC 8628): the token that comes back is an account's secret. account names who
// signed in, so two accounts of one type can be told apart.
export type SignIn = {
  site: string;
  codeUrl: string;
  tokenUrl: string;
  clientId: string;
  scope: string;
  headers: Record<string, string>;
  account: { request(secret: string): HttpRequest; parse(payload: unknown): string | null };
};

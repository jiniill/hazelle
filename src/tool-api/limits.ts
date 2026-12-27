// Every number a plugin can meet, with what it protects: the checks of every layer read them here, a plugin reads them
// as hazelle.limits (each in the unit its name ends in: Bytes, Chars, Ms, AMinute; a count otherwise), and
// runtime/tools/limits.test.ts holds what hazelle.d.ts and the README state to them.
export const LIMITS = {
  modelCallsAMinute: { value: 20, why: 'Model, translate, embed, decide, draw, speak and fetch calls a minute in a chat, its bot\'s scripts and every plugin counted together but one that holds the chat\'s 삽화 or memory (accountCallsAMinute), whichever route a call leaves by (a reading counts each stretch it is read in): they spend the user\'s credit with no press, so a loop stops here and not at the bill. A fetch to a service on the user\'s device (이 기기의 서비스) spends none and is not counted.' },
  accountCallsAMinute: { value: 240, why: 'Calls a minute an account starts through the server (its relayed calls and replies, server/session canCall), the app\'s own among them. A plugin the user let take a chat\'s 삽화 or memory does a built-in feature\'s work, which answers to this alone, so its calls in that chat are counted apart from modelCallsAMinute, against this, in the page too, so that a loop in it stops on the browser\'s route as well.' },
  callsInFlight: { value: 128, why: 'Calls a frame holds unanswered at once: the app holds each open too, so a loop that never awaits stops here.' },
  modelPictures: { value: 100, why: 'Pictures one chat.model call carries: Anthropic\'s most in a request, the fewest of the large providers; one that takes fewer refuses the call itself.' },
  modelPictureBytes: { value: 30_000_000, why: 'What a call\'s pictures come to as sent, in base64 (each at most 5 MB once drawn within every codec\'s reach): six such, with room for the text under the 32 MiB a call carries through the relay (server/worker CALL_BYTES).' },
  embedTexts: { value: 64, why: 'Texts in one embed call, checked before the network the same on every connection, so a plugin learns what to split whatever its provider would have answered.' },
  embedTokens: { value: 8192, why: 'Tokens in one text of an embed call, checked as embedTexts is.' },
  decideQuestions: { value: 1000, why: 'Questions in one decide call: what every decision API here takes (Gemini\'s Decisions API and a live call, 2026-11-24; TypeSafe\'s, whose wire OpenRouter serves), so one set runs on any.' },
  decideIdChars: { value: 64, why: 'A decide question\'s id, sent as the API\'s own key.' },
  decideOptions: { value: 255, why: 'Options of a choice question, 2 the least: Gemini refuses a choice of one.' },
  decideLevels: { value: 10, why: 'Levels of a score question\'s rubric, 2 the least: TypeSafe\'s rubric ends at 10.' },
  storageValueBytes: { value: 4 * 1024 * 1024, why: 'One storage value: read whole on each get and sent whole again on each set, on the page\'s own thread.' },
  storageBytes: { value: 32 * 1024 * 1024, why: 'A plugin\'s storage together: its share of the account\'s stored text and picture budget, so a plugin that writes new keys in a loop fills its own share and not the account.' },
  binaryValueBytes: { value: 24 * 1024 * 1024, why: 'One binary storage value: room for a WASM runtime and for sealing the file under the account file limit.' },
  binaryBytes: { value: 32 * 1024 * 1024, why: 'Binary files per plugin, counted apart from JSON so a model download leaves room for settings and drawings.' },
  inlayPixels: { value: 32_000_000, why: 'A full RGBA decode of an image a plugin attaches to the chat can occupy four bytes per pixel.' },
  localReplyBytes: { value: 32 * 1024 * 1024, why: 'A device service reply has no relay limit. Count its total decoded bytes as they arrive, including progress and error responses.' },
  responseMs: { value: 300_000, why: 'An unread stream holds a call slot and its bytes until the consumer reads or cancels it, and a slow one its transport. Bound how long they can stay open.' },
  rowBytes: { value: 512 * 1024, why: 'One row of the account\'s store, under the largest sealed body a batch takes (contracts/objects BATCH_LIMITS.body): a chat data value and a draft in 코드 편집 are one; a storage value past it is kept as a file.' },
  chatDataBytes: { value: 8 * 1024 * 1024, why: 'A plugin\'s data in one chat: it goes with the chat, is read with it and is copied whole by each branch.' },
  keyChars: { value: 256, why: 'A storage or chat data key, or a picture\'s slot, is a name and not a value: keys() lists it whole and every row it names carries it.' },
  writesAMinute: { value: 120, why: 'Saves a minute per plugin: each storage key set or deleted (writes to one key within a second are one), assets.save, chat.picture, setSetting, each page write, and an event\'s outcome that writes chat data, badges or lore. The account\'s store takes 1,200 saves a minute, shared with the app\'s own (server/objects); one plugin may take a tenth.' },
  noticesAMinute: { value: 3, why: 'A plugin\'s notices a minute in a chat: past them its words are dropped and its failures are filed in 알림 with no toast, so no plugin covers the chat with toasts.' },
  undoablesAMinute: { value: 60, why: 'Notices with 되돌리기 a minute in a chat: each waits its turn on screen and is never let go, and presses come slower than one a second, so only a loop meets it.' },
  badgeChars: { value: 10, why: 'A badge stands on one line in a message\'s head beside the speaker\'s name.' },
  progressChars: { value: 40, why: 'What a plugin says it is doing, shown beside its name on the turn\'s waiting line.' },
  actions: { value: 3, why: 'Items in each message\'s ⋯ (//@action, frame.actions) and in the composer button\'s menu (//@input): those menus hold every plugin\'s beside the app\'s own.' },
  labelChars: { value: 16, why: 'The label of an action, an input item or a //@model row, on one line of a menu or a page.' },
  composerChars: { value: 8, why: 'The composer button\'s label, beside the chat input on a phone\'s width.' },
  models: { value: 8, why: '//@model lines, each a row on the plugin\'s page where the user picks a model.' },
  toolNameChars: { value: 40, why: 'A //@tool name: what every provider takes as a tool name, with room for the prefix the app adds on the wire.' },
  settingLines: { value: 12, why: 'The tallest box a text //@setting is drawn as, in lines; 2 the least.' },
  pictureSlots: { value: 8, why: 'Pictures a plugin keeps on one message version, each in a slot of its own, against a plugin that never stops; a chat whose 삽화 수 asks for more takes that many.' },
  portraits: { value: 500, why: '삽화 프로필 one character, persona or module holds, the user\'s and a plugin\'s among them: a likeness is one row, and this many of the usual size (about 1 KB of tags each) stay inside one row\'s sealed body; a write past that body is refused whatever the count.' },
  layerBoxes: { value: 64, why: 'Boxes in each list of frame.layer: the app redraws the layer\'s clip from them and tests every pointer move against them, on its own thread.' },
  nodeMarks: { value: 32, why: 'data- attributes a LayerNode names: frame.place matches each against every node of a message\'s row.' },
  deadlineMs: { value: 5000, why: 'How long showing, calling and translation wait for a plugin\'s answer before they go on as they came: nothing can stop that wait, and the chat\'s screen or the bot\'s own call stands behind it.' },
  stuckMs: { value: 8000, why: 'A frame that has not loaded, or has answered no heartbeat, this long is stopped: one caught in a loop would hold the chat\'s turn.' },
  stalls: { value: 3, why: 'Stops in a row after which the plugin stays off until it next loads cleanly in a test or the app reloads, so one that hangs on load does not hang every turn.' },
  writingEveryMs: { value: 250, why: 'The least time from one writing event to a plugin\'s next in a chat: the reply grows many times a second.' },
  fileBytes: { value: 8 * 1024 * 1024, why: 'A plugin\'s file: kept as one file of the account and read whole into each frame that runs it.' },
} as const satisfies Record<string, { value: number; why: string }>;

// What an account's calls through the relay reach and carry in a day, the app's own among them (chat.fetch, and model
// calls while 요청 경로 is the server): the relay is the server's own address, which must not serve as an open proxy.
// hazelle.app's; a self-hosted server has none unless its operator sets HAZELLE_RELAY_DAILY_*, so a plugin is not handed
// them.
export const RELAY_DAILY = { hosts: 30, bytes: 4_000_000_000 };

export type LimitName = keyof typeof LIMITS;

// What a plugin reads as hazelle.limits.
export const handedLimits = (): { readonly [Name in LimitName]: number } =>
  Object.freeze(Object.fromEntries(Object.entries(LIMITS).map(([name, { value }]) => [name, value])) as { [Name in LimitName]: number });

// As many as the 판단 모델's choices hold beside its "anyone else" (runtime/tasks/speech).
export const ROLES_MOST = LIMITS.decideOptions.value - 1;

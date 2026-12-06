# Writing a Hazelle plugin

A Hazelle plugin is one JavaScript file that the Hazelle chat app runs. It is not a RisuAI plugin, and RisuAI's API does not exist here.

This file holds the header syntax and the rules. [`hazelle.d.ts`](hazelle.d.ts) holds the API, with its rules as comments. Use only what it declares. The app's plugin studio gives its own AI these same two files.

API version 1 may still change in place until plugins can be published. These files follow `master`, which can be ahead of hazelle.app.

## With Claude Code or Codex

Open an empty folder and paste this, with what you want in place of the brackets:

```text
헤이젤 플러그인을 만들어 줘: [만들 것]
아래 두 파일을 요약하는 웹 도구로 읽지 말고 이 폴더에 그대로 받아서 읽어 줘.
https://raw.githubusercontent.com/jiniill/hazelle/master/src/tool-api/README.md
https://raw.githubusercontent.com/jiniill/hazelle/master/src/tool-api/hazelle.d.ts
```

## The header

The file starts with its header: `//@` lines, one per line, before any code. Blank lines between them are fine. The first other line ends the header, so a comment goes after it. Any other `//@` key makes the file unreadable.

Identity lines:
- `//@api 1`: required, as written.
- `//@name <name>` and `//@author <author>`: required. Letters, numbers, `_`, `.` or `-`. Together they are the plugin's identity: importing a file with the same pair updates that plugin.
- `//@version <version>`, `//@display-name <name>`, `//@description <one sentence>`: optional.

Code lines:
- `//@uses model | embed | decide | draw | speak | memory | illustrate | network | chats | requests | body | modules`: one line for each ability the code calls. model: `chat.model`, `chat.translate` or `chat.send`. embed: `chat.embed`. decide: `chat.decide`. draw: `chat.draw`. speak: `chat.speak`. memory: a prompt answer with memory. illustrate: the `illustrate` event, the chat's 삽화 made by the plugin instead of the app. network: `chat.fetch`. chats: `hazelle.chats` and `hazelle.read`, the user's chats past the one open. requests: `chat.requests`, the model calls the app made in the chat. body: the `wiring` event, the body of the chat's reply request rewritten before it is sent. modules: `hazelle.modules`, `hazelle.saveModule` and `hazelle.setModuleAlways`, modules of the plugin's own making, and `hazelle.libraryModules`, the user's others to read.
- `//@setting {"key":"…","label":"…","type":"text"|"number"|"switch"|"choice","options":["…"],"default":…,"lines":4,"composer":true}`: one field on the plugin's page, as JSON on one line. options only for choice. default must fit the type. lines, 2 to 12 and only for text, makes the field a box that many lines tall, for a text longer than a line. composer: true also shows the field from the chat input's button, which needs `//@composer`.
- `//@composer <label>`: that button beside the chat input, at most 8 characters. With a page and no item or composer field, a press opens the page.
- `//@input <id> <label>`: an item of that button, at most 3 of them, labels at most 16 characters, which needs `//@composer`. Pressing it sends the `input` event with the id and the text typed, and a text answered replaces the input's text. A button with one item and no composer field or page runs it on a press, with no menu. Use it to rewrite, translate or draft what the user is about to send.
- `//@model <id> <label>`: a model of the plugin's own, at most 8 of them, labels at most 16 characters, for a plugin whose steps want different models (a quick sorter, a careful writer). Each is a row on the plugin's page where the user picks a model, and `chat.model('<id>', messages)` calls it; without a pick it runs as `aux` does. A line also declares `//@uses model`. `(await chat.setup()).roles.own['<id>']` tells which model it runs on.
- `//@image-model <id> <label>` and `//@decide-model <id> <label>`: a model of the plugin's own for `chat.draw(picture, { role: '<id>' })` or `chat.decide(input, questions, { role: '<id>' })`, counted with the `//@model` lines. The row on the plugin's page offers only the models of its kind; without a pick it runs on the chat's image model or the account's 판단 모델. A line also declares `//@uses draw` or `//@uses decide`.
- `//@menu <id> <label>`: an item in the chat's ⋯ menu. Pressing it sends the `menu` event with the id.
- `//@action <id> <label>`: an item in each message's ⋯, at most 3 of them, labels at most 16 characters. Pressing it sends the `action` event with the id.
- `//@tool {"name":"…","description":"…","parameters":{…}}`: a tool the chat model may call while it writes a reply, as JSON on one line. name: letters, numbers, `_` or `-`, starting with a letter, at most 40 characters. description: when the model should call it, in English. parameters: a JSON Schema object, left out when it takes none. A call sends the `tool` event with the name and the arguments, and the text answered goes back to the model. Use it for what the model should look up or roll itself: dice, an inventory, a stat.
- `//@page <label>`: the plugin's own page.

Ids use letters, numbers, `_`, `.` or `-`, and are unique within their kind. Every label the user reads is Korean.

Every kind of line together:

```js
//@api 1
//@name lookup
//@author me
//@version 1.0.0
//@display-name 찾아보기
//@description 대화 중에 자료를 찾아 줘요
//@uses model
//@uses network
//@setting {"key":"tone","label":"말투","type":"choice","options":["짧게","자세히"],"default":"짧게","composer":true}
//@composer 찾아보기
//@input draft 초안 쓰기
//@menu digest 지금까지 요약
//@action cite 출처 달기
//@tool {"name":"search","description":"Searches the user's notes for a phrase.","parameters":{"type":"object","properties":{"phrase":{"type":"string"}},"required":["phrase"]}}
//@page 자료 열기
```

## The code

The file runs in a sandboxed iframe with no access to the app's page. Register handlers with `hazelle.on` at the top level. The browser's `fetch` and `XMLHttpRequest` are blocked; use `chat.fetch` with `//@uses network`.

- `hazelle.context` is `'background'` in a worker with no `document`. With `//@page`, the same file also runs on the plugin's page, with `hazelle.context === 'page'` and the page's own document. The two sides talk through `hazelle.post` and the `message` event. A page cannot load outside scripts; outside pictures, fonts and stylesheets load only once the user has allowed the network.
- Each `//@uses` line is asked of the user: model, embed, decide, draw and speak once, memory, illustrate, network, chats, requests, body and modules each on their own. A call without its line answers `not-declared`, and one the user refused answers `not-allowed`. An update that adds a use asks for it again.
- `chat.draw({ prompt })` asks the chat's image model, the one its 삽화 uses, for one picture and answers its bytes; `chat.picture` then puts it under a message. A scene of two or more goes in `characters`, each figure in its own tags, so their looks stay apart; give each a `center` to place it, or give none of them one and the model places them itself (NovelAI's AI's Choice). `chat.picture` takes the paragraph a picture follows and a `slot`, so a long reply holds several, each redrawn on its own. The user's 삽화 settings size and tune it unless the request gives its own `size`, `steps`, `scale`, `rescale` or `sampler`, so a look can carry its settings with its tags; `width` and `height` together give the picture's pixels in place of `shape` and `size`. `(await chat.setup()).illustrate.model` names the image model (`type` such as `novelai`, its `id`, the `samplers` it takes), so the tags, the sampler and the `options` are written for it: `options` holds the provider's own generation parameters by its own names (`{ noise_schedule: 'native' }`), each standing over what the app sends, and one the request's other fields set answers the code `owned-option`. `illustrate.characters` is how many figures the model places; a request past it, or with a sampler the model does not take, answers `failed` with a `code` (`too-many-characters`, `unknown-sampler`). An option the app does not know to be free makes the picture one that may cost. A picture that may cost is drawn only while 삽화 is set to draw such pictures without asking: otherwise it answers `costs`.
- A `chat.model` message takes `cache: true`, as a request message does: on the last message of the part that stays the same from call to call (instructions, a catalog), the provider caches the request through it, where the model called has its cache on.
- `chat.model` takes `{ onText, signal }` after its messages. `onText` is told the reply as far as it is written, the whole of it each time, so a page shows an answer while it is written; an aborted `signal` stops the call, as it does `chat.fetch`.
- `chat.model(role, messages, { search: true })` lets the model search the web as it answers, by its provider's own search, as a chat with 웹 검색 on does; the answer's `sources` are the pages it cites, and a model that searches no web answers `no-search` with nothing sent. A provider may charge for each search.
- `chat.translate(text, { language })` puts a text into a language with the chat's own 번역: the user's 번역 프롬프트, 번역 모델 and 번역가의 노트, whether or not the chat's 번역 is on. Without a `language` it is the one the chat's replies are translated into. It needs `//@uses model`, answers as `chat.model` does, and takes `onText` and `signal`.
- `chat.model` takes `settings` (temperature, topP, maxTokens, stop, reasoning, …) laid over the model's own for one call. One the model is known not to take, or not as given, answers `unsupported` with its name as the `code`, and nothing is sent; nothing is dropped silently. The 설정 묶음's fixed seed never reaches a plugin's call.
- An answer of `chat.model` or `chat.translate` tells the `calls` that made it, as a message does; one that `failed` tells its cause as a `code` where the app knows it. `chat.translate` takes a `role` too, to translate with a model of `chat.model`'s roles in place of the 번역 모델.
- `chat.embed` takes at most 64 texts of at most 8,192 tokens each; past either it answers `too-large` with the code `too-many-texts` or `text-too-long`, and nothing is sent. `chat.embed`, `chat.decide` and `chat.draw` take a `signal` as `chat.model` does.
- `(await chat.setup()).roles` tells which model each role runs on in the chat (`main`, `aux`, `translate`, `embed`, `decide`, `image`, `speech` and the plugin's own under `own`): its id and name, and what its catalog says it can do (`vision`, `search`, `reasoning`, `context`, `reply`, `price`), `null` where unknown. Never its connection, key or account.
- `chat.speak(text)` (`//@uses speak`) reads a text aloud as the chat's 음성 reads a message, with the user's 음성 모델, 목소리, 서술 목소리 and 배역, and answers one audio file (`type`, `bytes`): nothing sounds and nothing is kept, so a page plays it (`new Audio(URL.createObjectURL(new Blob([bytes], { type })))`) or `hazelle.assets.save` keeps it. Without a voice it answers `no-voice`, without a speech model `no-model`, and the user is told why. Speech spends the user's credit with the voice's provider. `{ parts, language }` read only some of it (`narration`, `dialogue`, `thought`) or put it into a language first, as 읽을 부분 and 읽는 언어 do; `chat.voices()` lists the voices of the 음성 모델's connection, and `{ voice: id }` reads the whole text in one of them.
- Each message of `chat.messages()` tells the `calls` that wrote it: the model, its token counts (`input`, `cached`, `output`), the `cost` once it is known and how long it took. A continued reply has one for each call; a message no model wrote has none.
- A call also tells what 응답 정보 shows of it: its connection's name, the time to its first text, reasoning and cache-write tokens, tries, discount, PDF, and its `state`: `done`, `cut` with why, or `failed` with the kind of `error`, so a failed reply is told from any other. A message tells whether the user `edited` it by hand, how many `versions` it holds and which is `shown`, its `bookmark` and the plugin's own `badge` on it; its `translation` the language it was sent in, whether it was `cut` or is `outdated`, and what it translates (`of`).
- `chat.versions(id)` lists a message's versions, the ones the user switches between, each with its stored text (`raw`); `chat.versions(null)` the greeting's, each with its place among the card's greetings. `chat.details(at)` reads what one version holds beyond the message, as its screen and 응답 정보 show it: the model's `reasoning`, the reply before 다듬기 (`unpolished`, which is not `raw`), its web `search`, the calls `beside` it (agents, 미리 읽기, its translation's), its `pictures` (the app's 삽화 with its scene and what was sent, the plugin's own, another plugin's only as being there), 음성's `readings` and the 마스코트's line. `chat.file(id)` reads a picture's or a reading's bytes. Long texts come only from `details`, so `messages()` stays light.
- A lorebook entry is read whole, as its editor shows it: its secondary keys, `selective`, `regex`, `caseSensitive`, `order`, `priority`, `position` and the name of its `folder`. A write (`chat.writeLore`, `chat.editCard`'s `lore`) may name any of them but the folder.
- A background opens its own page for a chat with `chat.openPage()` (`//@page`), as the user's press on its item does.
- `opened` tells that the user opened the chat's screen, a reload included. `writing` tells of the reply being written, with all of its text so far, a few times a second at the most; nothing is saved in it, and `reply` tells the saved one.
- The events of a turn say which turn it is: `sending`, `requesting`, `replying` and `tool` take a last `turn`, and `prompt`'s holds the same, with its `kind` (`new`, `regenerate`, `continue`, `retry`), who began it (`by`: the user, a plugin's `chat.send`, 오토파일럿, or the app writing on after a reply cut at its length) and the `reply` where it will stand; `sending`'s adds the user's `message`, and `tool`'s the `round`. `reply` tells the same `kind` and why it was `cut`, `writing` the `reasoning` so far, `showing` whether a text is `translated`, and `illustrate` whether the user `paid` for it with 그래도 생성.
- An event about one message (`reply`, `action`, `illustrate`) reads the story as it stood at that version, and its state writes stand on that version, so a swipe back, a branch or a late run on an older message replays them where they were made.
- `change` tells the version an edit `replaced` and the one shown `previous`ly; 다시 다듬기 and 다듬기 전으로 복원 come as `polish` and `unpolish`, and a picture of the plugin's own the user deleted or brought back as `picture`, told to that plugin alone. `branch` says whether it is a `branch` or a `copy` and `after` which message it splits.
- `chat.memory()` reads what the app's own 장기 기억 keeps of the chat, as its panel shows it: its `records` (when, where, who, what, the lines said, the outcome, the messages and versions each stands for, when and by which model it was written, whether the user rewrote it or sends its messages in its place, the facts it changed and the threads it opened and closed), the `chapters` written over them, the `facts` that hold now, each with the record that set it, and the open `threads`, which `openThreads` gives with the record that opened each. Read only; all empty where the app's memory has written nothing. `(await chat.setup()).memory` holds the chat's 장기 기억 settings.
- A plugin that holds the memory slot reads `turn.memoryBlock` in `prompt`: without a 장기 기억 block in the chat's prompt, what it answers as `memory` is not sent, and the user is told so in the memory panel.
- `wiring` (`//@uses body`) hands the plugin the body of the chat's reply request as its provider gets it, in the provider's own fields, with its `wire`: the `format` (`chat-completions`, `responses`, `anthropic-messages`, `gemini`) and whether it `stream`s. A JSON object answered is what is sent, and 요청 원문 shows it as sent; the cache tab names the plugin on that reply, since a body changed here can break or move the cache where the app's own forecast sees nothing. It comes before each round of a reply, not for the plugin's own `chat.model`, a bot script's call or a feature's. `model`, `stream` and `stream_options` stay as built: an answer that changes one is not sent, and the plugin's log says why. It reaches the plugin only while the user allows it, from the next request after an answer.
- `chat.requests()` (`//@uses requests`) reads the model calls the app made in the chat and keeps on this device, as 응답 정보 shows their 요청 원문 and 응답 원문: when each was made, what it was for, its url and body with every key taken out, the response text, and the HTTP status where a provider refused it, with the version each went with (`message`), its `call` facts, and for a chat reply what its prompt held (`sent`): the lorebook entries it activated, why and what became of each, and the 장기 기억 sent. Oldest first; `null` while the user has not allowed it.
- `hazelle.account()` tells each persona's and character's 별명, a character's picture and 고정 페르소나, the modules a persona turns on, the personas' folders (`personaShelf`) beside the characters' (`shelf`), and each plugin's description, author and where it is on (`on`). `chat.character` and `chat.persona` carry their `id` (a character its 채팅 내 이름, a persona its 별명 and picture), and a chat its `title`, `starred`, `folder` and `origin`.
- `chat.setup()` tells what the chat's own screens set: its conversation `prompt`, the 작가의 노트 (`authorNote`), the 기능 switches (`features`), 웹 검색, its 번역 (`translate`, with the 번역가의 노트 `chat.translate` applies), its 음성 (`speech`, the voices by name), whether `chat.translate`, `embed`, `decide` and `speak` have a model to call (`hasModel`), so a plugin need not call to learn it, and its character's display settings and answers (`character`).
- `(await chat.setup()).models` holds the context and reply lengths of the model each role of `chat.model` calls, under `aux` and each `//@model` id, as `limits` holds the chat model's: size what a call sends by them, with `chat.tokens`.
- A model reads pictures given with a user message: `chat.model('aux', [{ role: 'user', content: '…', pictures: [asset.bytes] }])`. Where the model called reads none it answers `no-vision` and nothing is sent, so a plugin that can do without falls back to text.
- `chat.card()` gives the card whole: beside its description, its `exampleDialogue`, `systemPrompt`, `postHistoryInstructions` and `additionalText`, the `variables` its chats start with, its `lua` scripts and its `toggles` with what each holds in this chat. `chat.setup().modules` gives each module's `lua` and `toggles` the same way.
- `hazelle.chats(characterId)` (`//@uses chats`) lists a character's chats by `id` and `name`, with when each was last written in, the line the list shows under it, 즐겨찾기, its folder and the chat it was branched from; `hazelle.chats(null)` lists the chats with no character. `hazelle.read(chatId)` gives one of them to read: its messages, greeting, card, cast, lorebook, memory, setup, 삽화 프로필, pictures, state, variables and the plugin's own chat data, with nothing to write. Both answer for any chat of the account, whether or not the plugin is on in it; `chats` answers `null` while the user has not allowed it.
- `hazelle.saveModule(file, pictures)` (`//@uses modules`) makes a module in the user's library from a module file's JSON, the one 모듈 가져오기 reads, or rewrites in place the one the plugin made under the same `id` of the file's, so it stays on wherever it was; handing the same file over again writes nothing. `pictures` are the plugin's own saved assets (`hazelle.assets.save`), each under the name the module knows it by. `hazelle.modules()` lists the ones the plugin made, each as its file with its assets, and `hazelle.setModuleAlways(id, on)` turns one on for every chat. `hazelle.libraryModules()` reads every module of the user's library the same way, with where each is on. A module another made, or the user's own, is never written. The user sees a made module among their modules, with the plugin that made it, and what they change in it the plugin's next write takes back.
- `chat.cast()` gives the cards of the chat's 등장인물, and `chat.asset` reads their assets too. `chat.portraits()` gives the 삽화 프로필 the app holds for everyone in the chat: read looks and outfits there, not from a copy of the plugin's own. `chat.editPortraits` writes the character's, or a 등장인물's by its id, where the user sees and changes them; one the user wrote or changed is never written over.
- A plugin that draws on `reply` reads `(await chat.setup()).illustrate.auto` first: while it is on, the app draws its own picture after each reply.
- A plugin that holds the chat's 삽화 (`//@uses illustrate`) can draw while the reply is still written: with 자동 삽화 on, `illustrating` tells it each time one more paragraph is finished, and `chat.picture` on the `message` it names puts the picture under the reply at once. Give each picture a `slot` (the paragraph's number, say): `illustrate` still comes once the reply is saved, after `illustrating` has ended, with the whole text, and a slot put again replaces its picture where one left out keeps it. Nothing but pictures is saved in `illustrating`, so what was drawn is remembered in the plugin's own variables.
- A yes or no, a pick among options or a level on a rubric is asked with `chat.decide`, not by having a model write JSON: the account's 판단 모델 reads the input once and answers every question in one call, with a probability for each. Without a 판단 모델 it answers `no-model`, so a plugin that can do without falls back to its own way.
- `chat.say('…')` is a notice, and where it shows follows what raised it. Said in answer to the user's press (a menu item, a message action, a button, a form, the composer button, a page's call) it is a toast. Said of the plugin's own accord with a reply (`reply`, `saved`, `change` and the like) it shows no toast: it is filed in the app's 알림, counted on its bell, the same words as one line. A failure said with `chat.say('…', 'error')` is a toast either way. So state that should stay in sight goes on a badge, not into `say`.
- `chat.undoable('…', undo)` is the notice for what the user just removed on your page or frame: the app's own, with 되돌리기 and its key, as after a delete of the app's. Remove at once, without asking first, and offer it; `undo` runs on the page when it is pressed. The notice goes when the page closes. In an event it throws, since the event is over before a press. At most 60 a minute in a chat; past them the call rejects with `flood`.
- A plugin's saves are limited to 120 a minute, all counted together: a storage key set or deleted (writes to one key within a second are one), `hazelle.assets.save`, `chat.picture`, `hazelle.setSetting`, each write from a page, and an event's outcome that writes chat data, badges or lore. Past them the call that saves throws `too-many-writes`.
- Every number the app holds a plugin to is in `hazelle.limits`, by name, with its unit in the name (`hazelle.limits.writesAMinute`), so none needs to be written into the code; `hazelle.d.ts` tells each beside the call it holds, each event's deadline among them.
- `chat.fetch`, and model calls while 요청 경로 is the server, leave through the app's relay, which on hazelle.app takes an account's calls, the app's own among them, to at most 30 hosts and 4 GB a day and refuses the rest with `relay-host-limit` or `relay-traffic-limit`; a server you run yourself sets its own.
- Text for the model goes in through `prompt`: answer it and the app places it, with the request's cache kept whole. The turn waits for `prompt`, `sending`, `requesting`, `wiring` and `replying` with no deadline, showing the plugin's name; `chat.progress('…')` adds what it is doing now.
- On a page, a mouse held down on a checkbox and drawn over others sets each as the press sets the first, as in the app, each with its own `change`. A checkbox with `role="switch"` is left out.
- A page is told the app's colours under the user's theme: `hazelle.page.colors`, and the same as CSS custom properties on its root (`var(--hazelle-page)`, `--hazelle-surface`, `--hazelle-line`, `--hazelle-text`, `--hazelle-muted`, `--hazelle-accent`, `--hazelle-on-accent`, `--hazelle-current`, `--hazelle-warn`).

Example:

```js
//@api 1
//@name char-count
//@author me
//@version 1.0.0
//@display-name 글자 수
//@setting {"key":"unit","label":"단위","type":"text","default":"자"}

hazelle.on('reply', async (chat, reply) => {
  const [message] = await chat.messages(reply.index, reply.index + 1);
  const { unit } = await hazelle.settings();
  if (message) chat.badge(reply.index, `${message.text.replace(/\s/g, '').length}${unit}`);
});
```

One short working file per place a plugin reaches, which the app's 예제 파일로 열기 opens: [`badge.js`](starts/badge.js) (a badge and a message action), [`slot.js`](starts/slot.js) (text for the prompt), [`composer.js`](starts/composer.js) (a setting and the composer button), [`state.js`](starts/state.js) (chat state and a menu item).

Four the app's operator publishes as 공식: [`affinity.js`](../../plugins/official/affinity.js) (`chat.decide`, chat state, a badge and the prompt), [`dice.js`](../../plugins/official/dice.js) (a `//@tool` the chat model calls), [`polish.js`](../../plugins/official/polish.js) (the composer button and a model call), [`aside.js`](../../plugins/official/aside.js) (a page beside the chat, a `//@model` of its own, the card and lorebook read whole, a reply shown as it is written).

Longer ones, each run by the app's browser tests: [`memory.js`](../../e2e/fixtures/tools/memory.js) (a model call and a menu item), [`notepad.js`](../../e2e/fixtures/tools/notepad.js) (a page and its background), [`recall.js`](../../e2e/fixtures/tools/recall.js) (embeddings, a message action and the composer button).

## Checking and installing

1. Check the code against the API from the folder holding the file and `hazelle.d.ts`: `npx -p typescript tsc --noEmit --allowJs --checkJs --target es2022 --lib es2022,dom hazelle.d.ts plugin.js`. This proves the calls match the types. Only the import reads the header.
2. Import the file: 설정 → 플러그인 → 플러그인 가져오기, or drop the `.js` file anywhere in the app. A file is at most 8 MB. A refused file says why, and names the line when one line is at fault. Importing the same name and author again replaces the code and keeps the plugin's settings and data.
3. Run it in the app: the plugin's page → ⋯ → 테스트 runs a moment of the header, such as a menu item or a `tool` call, on a chat you pick, and lists each call the run made with its answer and each `console` line among them. The turn's stages can be picked too: `requesting` and `calling` run on the chat's next request, `replying` on the last reply's text, `showing` and `change` on the last message; `branch` cannot. The run reads what the installed plugin has stored (storage, chat data, saved files) and neither the chat nor that data changes: its storage writes last for the run only. Model calls are real only with its 모델 호출 switch on; network and embeddings are not called there. ⋯ → 코드 편집 has the same 테스트 beside the code, and holds up to 512 KB.

코드 편집 opens the plugin's one draft, and importing a file updates that draft too. A draft with edits you made in the app stays as it is, so its tests run those edits and its 적용 warns before replacing the imported code. Delete that draft (초안 삭제) to test the imported file.

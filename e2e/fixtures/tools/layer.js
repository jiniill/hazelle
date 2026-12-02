//@name hazelle-layer-probe
//@display-name 레이어 시험
//@api 3.0
//@version 1.0.0

/* global Risuai, document, setTimeout */

const root = await Risuai.getRootDocument();
const body = await root.querySelector('body');
const box = async (style) => {
  const made = await root.createElement('div');
  await made.setStyleAttribute(style);
  await body.appendChild(made);
  return made;
};
// Its sheet goes in what it finds as head, and styles a box of its own.
const sheet = await root.createElement('style');
await sheet.setTextContent('.probe-styled{height:37px}');
await (await root.querySelector('head')).appendChild(sheet);
const styled = await box('position:fixed;left:0;top:0;width:1px;visibility:hidden;pointer-events:none');
await styled.addClass('probe-styled');
// A box that takes input and scrolls nothing, with a button.
const panel = await box('position:fixed;right:24px;top:160px;width:180px;height:120px;background:#1d3557');
const button = await root.createElement('button');
await button.setStyleAttribute('display:block;width:100%;height:48px');
await button.setTextContent('layer button');
let pressed = 0;
await button.addEventListener('click', () => { void Risuai.alert(`layer pressed ${++pressed}`); });
await panel.appendChild(button);
// Where the app draws the chat's screen, its last row, the second node of that row its bot marked and its third paragraph, and which of
// those nodes a press on the chat's messages fell on: one notice, a minute's notices being few.
const tapped = [];
const where = await root.createElement('button');
await where.setStyleAttribute('display:block;width:100%;height:48px');
await where.setTextContent('layer where');
await where.addEventListener('click', async () => {
  const rect = async (node) => { const { left, top, width, height } = await node.getBoundingClientRect(); return [left, top, width, height].map(Math.round); };
  const screen = await root.querySelector('.default-chat-screen');
  // Risu's tree down to a row: main, the screen, each message's row in a box of its own, the newest first.
  const boxed = await Risuai.unwarpSafeArray(await root.querySelectorAll('main .default-chat-screen .chat-message-container[x-hashed]'));
  const order = await Promise.all(boxed.map(async (each) => (await each.querySelector(':scope > .risu-chat')).getAttribute('data-chat-index')));
  const row = boxed[0];
  const marks = await Risuai.unwarpSafeArray(await row.querySelectorAll('[data-probe]'));
  // A paragraph with no mark of its bot's is placed by its turn among the row's paragraphs.
  const lines = await Risuai.unwarpSafeArray(await row.querySelectorAll('.chattext p'));
  const unmarked = [lines.length, ...await rect(lines[2])];
  // A node of its own that shows nothing is kept on the screen as a mark; one that would show is refused.
  const mark = await root.createElement('span');
  await mark.setStyleAttribute('display:none');
  await mark.setAttribute('x-probe-mark', '1');
  await screen.appendChild(mark);
  const kept = (await screen.querySelector('[x-probe-mark]')) !== null;
  const shown = await screen.appendChild(await root.createElement('span')).then(() => 'taken', () => 'refused');
  // A chat panel is a box of its layer along the bottom of the chat's screen, found as Risu's is, until it is taken away.
  await Risuai.setChatPanel('<b>probe dock</b>', { id: 'probe-dock' });
  const docked = await root.querySelector('section[data-plugin-chat-panel="probe-dock"]');
  let dock = await rect(docked);
  for (let tries = 0; tries < 40 && dock[2] === 0; tries++) {
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    dock = await rect(docked);
  }
  await Risuai.setChatPanel(null, { id: 'probe-dock' });
  void Risuai.alert(`layer where ${JSON.stringify([await rect(screen), await rect(row), await rect(marks[1]), await screen.clientHeight(), unmarked, kept, shown, tapped, await styled.clientHeight(), dock, order])}`);
});
await panel.appendChild(where);
await root.addEventListener('click', async ({ clientX, clientY }) => {
  const marks = await Risuai.unwarpSafeArray(await root.querySelectorAll('.risu-chat [data-probe]'));
  for (const [at, mark] of marks.entries()) {
    const { left, top, right, bottom } = await mark.getBoundingClientRect();
    if (clientX >= left && clientX <= right && clientY >= top && clientY <= bottom) tapped.push(at);
  }
});
// A box that only shows, over the composer.
await box('position:fixed;left:0;right:0;bottom:0;height:140px;background:rgba(230,57,70,0.25);pointer-events:none');
await Risuai.registerButton({ name: '레이어 시험 열기' }, async () => {
  document.body.innerHTML = '<h1>layer probe page</h1><button id="shut">닫기</button>';
  document.getElementById('shut').onclick = () => { void Risuai.hideContainer(); };
  await Risuai.showContainer('fullscreen');
});

//@name hazelle-room-probe
//@display-name 상자 시험
//@api 3.0
//@version 1.0.0

/* global Risuai, setInterval */

const root = await Risuai.getRootDocument();
// Its sheet goes in what it finds as head and reaches its box through Risu's tree, as it would in Risu's page.
const sheet = await root.createElement('style');
await sheet.setTextContent('.risu-chat .chattext .room-probe{display:flex;align-items:center;height:64px;padding:0 8px}.risu-chat .chattext .room-probe button{height:40px}');
await (await root.querySelector('head')).appendChild(sheet);
// The newest row gets a box with a button in its text, once: a look from that text finds the box written there.
let writing = false;
setInterval(async () => {
  if (writing) return;
  writing = true;
  try {
    const text = await root.querySelector('.default-chat-screen .chat-message-container:first-child .risu-chat .chattext');
    if (!text || await text.querySelector('.room-probe')) return;
    const box = await root.createElement('div');
    await box.setClassName('room-probe');
    const button = await root.createElement('button');
    await button.setTextContent('room button');
    await box.appendChild(button);
    await text.appendChild(box);
  } finally {
    writing = false;
  }
}, 250);
// A press is matched to its button by Risu's tree and where the button is drawn, as Asset Maid finds its footer's.
let pressed = 0;
await root.addEventListener('click', async ({ clientX, clientY }) => {
  for (const button of await Risuai.unwarpSafeArray(await root.querySelectorAll('.default-chat-screen .risu-chat .chattext .room-probe button'))) {
    const { left, top, right, bottom } = await button.getBoundingClientRect();
    if (clientX >= left && clientX <= right && clientY >= top && clientY <= bottom) void Risuai.alert(`room pressed ${++pressed}`);
  }
});

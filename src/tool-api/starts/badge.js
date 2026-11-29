//@api 1
//@name start-badge
//@author hazelle
//@version 1.0.0
//@display-name 글자 수 배지
//@description 응답마다 글자 수를 배지로 달아요
//@action count 글자 수 세기

// 응답이 저장될 때마다 그 메시지 옆에 배지를 달아요.
hazelle.on('reply', (chat, reply) => count(chat, reply.index));

// 메시지 ⋯의 '글자 수 세기'를 누르면 그 메시지에도 달아요.
hazelle.on('action', (chat, item, message) => {
  if (item === 'count') return count(chat, message.index);
});

/** @param {Hazelle.Chat} chat @param {number} index */
async function count(chat, index) {
  const [message] = await chat.messages(index, index + 1);
  if (message) chat.badge(index, `${message.text.replace(/\s/g, '').length}자`);
}

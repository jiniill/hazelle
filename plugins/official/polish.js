//@api 1
//@name polish
//@author jiniill
//@version 1.0.0
//@display-name 문장 다듬기
//@description 보내기 전에 입력한 글을 보조 모델로 다듬어요
//@uses model
//@setting {"key":"tone","label":"다듬는 방향","type":"choice","options":["자연스럽게","묘사를 풍부하게","짧게"],"default":"자연스럽게","composer":true}
//@composer 다듬기
//@input polish 문장 다듬기

/** @type {Record<string, string>} */
const TONES = {
  자연스럽게: 'Fix awkward wording and typos, and change nothing else.',
  '묘사를 풍부하게': 'Add sensory detail and gesture to the narration, at most twice the length.',
  짧게: 'Cut it to what matters, at most half the length.',
};

// 입력창의 '다듬기'를 누르면 입력한 글과 함께 불려요. 답한 글이 입력창의 글을 대신하고, 되돌릴 수 있어요.
hazelle.on('input', async (chat, item, text) => {
  if (item !== 'polish' || !text.trim()) return;
  const { tone } = await hazelle.settings();
  const answer = await chat.model('aux', [
    { role: 'system', content: `Rewrite the user's roleplay message in the language it is written in. Keep its meaning, its speaker and every action. ${TONES[String(tone)]} Answer with the rewritten message only.` },
    { role: 'user', content: text },
  ]);
  if (answer.ok) return answer.text.trim();
  chat.say(`문장을 다듬지 못했어요: ${answer.reason}`, 'error');
});

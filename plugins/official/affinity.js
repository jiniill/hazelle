//@api 1
//@name affinity
//@author jiniill
//@version 1.0.0
//@display-name 호감도 배지
//@description 응답마다 캐릭터의 호감도가 어떻게 변했는지 읽어 배지로 보여 줘요
//@uses decide
//@setting {"key":"tell","label":"호감도를 프롬프트에 알려 주기","type":"switch","default":true}
//@menu reset 호감도 처음부터

// 응답 하나가 호감도를 움직인 정도, 낮은 쪽부터. 가운데가 '그대로'예요.
const RUBRIC = [
  'A break: the character is betrayed, deeply hurt or openly hostile toward the user.',
  'A little colder: annoyed, hurt or more guarded toward the user.',
  'No change in how the character feels about the user.',
  'A little warmer: pleased, amused or more at ease with the user.',
  'A turning point: the character is deeply moved, or trusts or loves the user far more than before.',
];
// 한 응답이 움직일 수 있는 가장 큰 점수.
const MOST = 10;
/** @type {Record<string, string>} */
const REFUSED = { 'no-model': '선택한 판단 모델이 없어요.', 'not-allowed': '모델 호출이 꺼져 있어요.', flood: '호출이 너무 잦아요.' };

// 판단 모델이 방금 주고받은 두 메시지를 읽고 변화를 매겨요. 값은 chat.state 에 있어서, 응답을 다시 생성하거나
// 분기하면 그 시점의 호감도로 돌아가요.
hazelle.on('reply', async (chat, reply) => {
  const messages = await chat.messages(Math.max(0, reply.index - 1), reply.index + 1);
  const exchange = messages.map(({ role, text }) => `${role === 'user' ? 'User' : 'Character'}: ${text}`).join('\n\n');
  const answer = await chat.decide(exchange, {
    change: { type: 'score', instructions: "How did the character's feelings toward the user change over this exchange?", criteria: RUBRIC },
  });
  if (!answer.ok) return chat.say(`호감도를 읽지 못했어요. ${REFUSED[answer.reason] ?? answer.reason}`, 'error');
  const decision = answer.answers.change;
  if (decision?.type !== 'score') return;
  const middle = (RUBRIC.length - 1) / 2;
  const moved = Math.round(((decision.score - middle) / middle) * MOST);
  const affinity = Number((await chat.state.get('affinity')) ?? 0) + moved;
  chat.state.set('affinity', affinity);
  chat.badge(reply.index, `♥${affinity}${moved > 0 ? ` ▲${moved}` : moved < 0 ? ` ▼${-moved}` : ''}`);
});

hazelle.on('prompt', async (chat) => {
  const { tell } = await hazelle.settings();
  const affinity = await chat.state.get('affinity');
  if (!tell || typeof affinity !== 'number') return null;
  return `[The character's affinity toward the user is ${affinity} points. 0 is neutral, and one reply moves it by at most ${MOST}.]`;
});

hazelle.on('menu', (chat, item) => {
  if (item !== 'reset') return;
  chat.state.set('affinity', 0);
  chat.say('호감도를 0으로 되돌렸어요.');
});

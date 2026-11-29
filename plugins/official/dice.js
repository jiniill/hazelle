//@api 1
//@name dice
//@author hazelle
//@version 1.0.0
//@display-name 주사위
//@description 판정이 필요할 때 모델이 지어내지 않고 진짜 주사위를 굴려요
//@tool {"name":"roll","description":"Rolls dice for a check, an attack or any outcome left to chance, and answers each die and the total. Call it instead of inventing a result.","parameters":{"type":"object","properties":{"count":{"type":"integer","description":"How many dice, 1 to 20."},"sides":{"type":"integer","description":"Sides of each die, 2 to 1000."},"reason":{"type":"string","description":"What the roll decides, in a few words."}},"required":["count","sides"]}}
//@menu last 마지막 굴림 보기

/** @param {unknown} value @param {number} least @param {number} most */
const within = (value, least, most) => Math.min(most, Math.max(least, Math.trunc(Number(value)) || least));

// 대화 모델이 응답을 쓰다가 roll 을 부르면 불려요. 답한 글이 모델에게 돌아가고, 모델은 그 결과로 응답을 이어 써요.
hazelle.on('tool', (chat, name, args) => {
  const count = within(args.count, 1, 20);
  const sides = within(args.sides, 2, 1000);
  const dice = Array.from({ length: count }, () => 1 + Math.floor(Math.random() * sides));
  const total = dice.reduce((sum, die) => sum + die, 0);
  const rolled = `${count}d${sides}: ${dice.join(', ')} (합 ${total})`;
  chat.state.set('last', typeof args.reason === 'string' && args.reason ? `${args.reason} · ${rolled}` : rolled);
  return `${count}d${sides} = [${dice.join(', ')}], total ${total}`;
});

hazelle.on('menu', async (chat, item) => {
  if (item === 'last') chat.say((await chat.state.get('last')) ?? '아직 굴린 주사위가 없어요.');
});

//@api 1
//@name start-state
//@author hazelle
//@version 1.0.0
//@display-name 응답 세기
//@description 채팅마다 응답 수를 세어 배지로 보여 줘요
//@menu reset 다시 세기

// chat.state 는 이 채팅의 이야기와 함께 저장돼요. 응답을 다시 생성하거나 분기하면 그 시점의 값으로 돌아가요.
hazelle.on('reply', async (chat, reply) => {
  const count = Number((await chat.state.get('count')) ?? 0) + 1;
  chat.state.set('count', count);
  chat.badge(reply.index, `${count}번째`);
});

// 채팅 ⋯의 '다시 세기'를 누르면 0부터 다시 세요.
hazelle.on('menu', (chat, item) => {
  if (item === 'reset') chat.state.set('count', 0);
});

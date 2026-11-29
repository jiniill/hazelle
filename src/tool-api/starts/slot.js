//@api 1
//@name start-slot
//@author hazelle
//@version 1.0.0
//@display-name 한마디 덧붙이기
//@description 요청마다 정해 둔 문구를 프롬프트에 넣어요
//@setting {"key":"note","label":"넣을 문구","type":"text","default":"장면 묘사는 세 문단을 넘기지 않는다."}

// 요청을 만들기 전마다 불려요. 답한 글은 프롬프트의 플러그인 자리에, 없으면 대화 기록 뒤에 들어가요.
// 기본 장기 기억을 대신하려면 헤더에 //@uses memory 를 적고 { memory: { text, through } } 로 답해요.
hazelle.on('prompt', async () => {
  const { note } = await hazelle.settings();
  return note ? String(note) : null;
});

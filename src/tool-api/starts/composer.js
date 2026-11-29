//@api 1
//@name start-composer
//@author hazelle
//@version 1.0.0
//@display-name 지문 감싸기
//@description 입력한 글을 지문 기호로 감싸요
//@setting {"key":"mark","label":"감싸는 기호","type":"choice","options":["*","()"],"default":"*","composer":true}
//@composer 지문
//@input wrap 지문으로 감싸기

// 입력창 옆 버튼의 항목을 누르면 입력한 글과 함께 불려요. 답한 글이 입력창의 글을 대신해요.
hazelle.on('input', async (chat, item, text) => {
  if (item !== 'wrap' || !text) return;
  const { mark } = await hazelle.settings();
  return mark === '()' ? `(${text})` : `*${text}*`;
});

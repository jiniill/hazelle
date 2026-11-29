//@api 1
//@name murmur
//@author hazelle
//@version 1.0.0
//@display-name 중얼이
//@description 응답마다 한마디 해요
//@menu hello 인사시키기

/* global hazelle */
hazelle.on('reply', (chat) => {
  chat.say('호감도가 조금 올랐어요.');
});

hazelle.on('menu', (chat, item) => {
  if (item === 'hello') chat.say('눌러서 나온 말이에요.');
});

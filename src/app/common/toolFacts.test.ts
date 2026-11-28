import { expect, it } from 'vitest';
import { toolFacts } from './toolFacts';

it("lists a plugin's uses with its consent card's sentence, and says when it asks for none", () => {
  const [version, author, uses] = toolFacts({ version: '1.2.0', author: 'jin', uses: ['network', 'draw'] });
  expect([version?.value, author?.value, uses?.value]).toEqual(['1.2.0', 'jin', '외부 연결 · 이미지 생성']);
  expect(uses?.notes).toEqual(['이 플러그인이 대화 내용을 앱 밖으로 보내고, 모델을 추가로 호출할 수 있어요']);
  expect(toolFacts({ version: '', author: 'jin', uses: [] })[2]).toEqual({ label: '권한', value: '권한 없음' });
});

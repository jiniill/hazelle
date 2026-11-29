import { expect, it } from 'vitest';
import { identityFacts, usesFact } from './toolFacts';

it("lists a plugin's uses with its consent card's sentence, and says when it asks for none", () => {
  expect(identityFacts({ version: '1.2.0', author: 'jin' }).map(({ value }) => value)).toEqual(['1.2.0', 'jin']);
  const uses = usesFact(['network', 'draw']);
  expect(uses.value).toBe('외부 연결 · 이미지 생성');
  expect(uses.notes).toEqual(['이 플러그인이 대화 내용을 앱 밖으로 보내고, 모델을 추가로 호출할 수 있어요']);
  expect(usesFact([])).toEqual({ label: '권한', value: '권한 없음' });
});

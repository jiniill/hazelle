import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { PluginCard, PluginShelf } from './PluginCard';

const card = <PluginCard name="주사위" line="진짜 주사위를 굴려요." place="background" placeLabel="화면 없음" tags={<i>권한 없음</i>} author="jiniill" official="공식" when="방금" act={<button type="button">받기</button>} onClick={() => {}} />;
const order = (html: string, ...words: string[]) => words.map((word) => html.indexOf(word));
const rising = (at: number[]) => at.every((each, index) => each >= 0 && (index === 0 || each > at[index - 1]!));

it("reads a listed row's name, place and operator's mark before its line, and what it asks and who made it after", () => {
  const html = renderToStaticMarkup(<PluginShelf label="플러그인">{card}</PluginShelf>);
  expect(rising(order(html, '주사위', '화면 없음', '공식', '진짜 주사위를', '권한 없음', 'jiniill', '방금', '받기'))).toBe(true);
  expect(html.match(/<svg/g)).toHaveLength(2);
});

it("stands a tile's place over its name and the operator's mark by its author, and a ranked row says no place", () => {
  const tile = renderToStaticMarkup(<PluginShelf label="새로 올라온" kind="tiles">{card}</PluginShelf>);
  expect(rising(order(tile, '화면 없음', '주사위', '진짜 주사위를', '받기', '권한 없음', 'jiniill', '공식'))).toBe(true);
  const row = renderToStaticMarkup(<PluginShelf label="인기" kind="rows">{card}</PluginShelf>);
  expect(row).not.toContain('화면 없음');
  expect(row).not.toContain('권한 없음');
  expect(rising(order(row, '주사위', '진짜 주사위를', 'jiniill', '공식'))).toBe(true);
});

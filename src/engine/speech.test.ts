import { describe, expect, it } from 'vitest';
import { markedSpeech, speechParts, speechRuns, speechText } from './speech';

describe('speechText', () => {
  it("reads the shown text without its markup, a styled box's rules or a picture", () => {
    const shown = '<style>.box{color:red}</style><div class="box"><b>민서</b>가 웃었다.</div>\n\n**"안녕?"** [링크](https://a.b) &amp; 끝\n![그림](x.png)\n---\n# 제목';
    expect(speechText(shown, null)).toBe('민서가 웃었다.\n"안녕?" 링크 & 끝\n제목');
  });

  it('skips a code block, fenced or drawn, with any quotes inside it', () => {
    const shown = '그가 웃었다.\n```\n[상태] "호감도 +1"\n```\n<pre><code>"로그"</code></pre>\n"가자."\n~~~\n"끝나지 않은 상자';
    expect(speechText(shown, null)).toBe('그가 웃었다.\n"가자."');
    expect(speechText(shown, ['dialogue'])).toBe('가자.');
  });

  it('reads only what stands in quotation marks when asked, a line each', () => {
    expect(speechText('그가 말했다. "가자." 그리고 “늦었어.”\n「여기야」 하고 손짓했다.', ['dialogue'])).toBe('가자.\n늦었어.\n여기야');
    expect(speechText('대사가 없다.', ['dialogue'])).toBe('');
  });

  it('ends a straight opening at a curly closer, as the screen does, so the narration between two such quotes is not read as dialogue', () => {
    expect(speechText('"가자!” 그가 말했다. "어서!”', ['dialogue'])).toBe('가자!\n어서!');
    expect(speechText('"가자!” 그가 말했다. "어서!”', ['narration'])).toBe('그가 말했다.');
    expect(speechText('“그가 "응"이랬어” 하고 웃었다.', ['dialogue'])).toBe('그가 "응"이랬어');
  });

  it("tells 속마음 from dialogue by the display's marks, the outermost naming the part, and reads the parts asked for", () => {
    const shown = '"가자." 그가 말했다. \'늦겠는데.\' ‘it’s fine’\n"그가 \'안녕\'이라고 했어", \'"가자"라더니\'';
    expect(speechText(shown, ['dialogue', 'thought'])).toBe("가자.\n늦겠는데.\nit’s fine\n그가 '안녕'이라고 했어\n\"가자\"라더니");
    expect(speechText(shown, ['thought'])).toBe('늦겠는데.\nit’s fine\n"가자"라더니');
    expect(speechText(shown, ['narration'])).toBe('그가 말했다.');
  });

  it("opens no 속마음 at an apostrophe or at a ' a space follows, as the screen does not", () => {
    expect(speechText("I don't know. The dogs' bowl 'is here'.", ['thought'])).toBe('is here');
    expect(speechText("'I don't know.' 그가 중얼거렸다.", ['thought'])).toBe("I don't know.");
    expect(speechText('"끝나지 않은 대사', ['dialogue'])).toBe('');
  });
});

describe('speechRuns', () => {
  it('gives each run of a part read with its part, without its marks, a line at a time', () => {
    const shown = '그가 말했다. "가자." \'늦겠는데.\'\n---\n“여기야” 하고 손짓했다.';
    expect(speechRuns(shown, ['narration', 'dialogue', 'thought'])).toEqual([
      { part: 'narration', text: '그가 말했다.' },
      { part: 'dialogue', text: '가자.' },
      { part: 'thought', text: '늦겠는데.' },
      { part: 'dialogue', text: '여기야' },
      { part: 'narration', text: '하고 손짓했다.' },
    ]);
    expect(speechRuns(shown, ['narration'])).toEqual([{ part: 'narration', text: '그가 말했다.' }, { part: 'narration', text: '하고 손짓했다.' }]);
  });
});

describe('markedSpeech', () => {
  it('keeps the whole text with its marks and numbers each run of dialogue or 속마음 kept, in the order speechRuns gives them', () => {
    const shown = '<b>민서</b>가 웃었다. "가자." \'늦겠어.\'\n---\n“여기야” 하고 손짓했다. "!"';
    expect(markedSpeech(shown, ['narration', 'dialogue', 'thought'])).toBe('민서가 웃었다. [1]"가자." [2]\'늦겠어.\'\n[3]“여기야” 하고 손짓했다. "!"');
    expect(markedSpeech(shown, ['dialogue'])).toBe('민서가 웃었다. [1]"가자." \'늦겠어.\'\n[2]“여기야” 하고 손짓했다. "!"');
    expect(speechRuns(shown, ['dialogue']).map(({ text }) => text)).toEqual(['가자.', '여기야']);
  });
});

// One voice's text, as the stretches it is read in.
const stretches = (text: string, most: number) => speechParts([{ voice: 'v', text }], most, 1).map((turns) => turns.map(({ text }) => text).join());

describe('speechParts', () => {
  it('starts small and lets each stretch grow, ending between paragraphs', () => {
    const paragraph = 'ㄱ'.repeat(100);
    const parts = stretches(Array(7).fill(paragraph).join('\n'), 5000);
    expect(parts.map((part) => part.split('\n').length)).toEqual([1, 2, 4]);
    expect(parts.join('\n')).toBe(Array(7).fill(paragraph).join('\n'));
  });

  it('cuts a paragraph longer than its stretch between sentences, else between words, else at the size', () => {
    const sentence = `${'가'.repeat(50)}다."`;
    const paragraph = Array(6).fill(sentence).join(' ');
    const parts = stretches(`${paragraph}\n끝.`, 5000);
    expect(parts).toEqual([[sentence, sentence].join(' '), [sentence, sentence, sentence, sentence].join(' ') + '\n끝.']);
    expect(stretches('가나 다라 마바사', 5)).toEqual(['가나 다라', '마바사']);
    expect(stretches('ㄱ'.repeat(25), 10)).toEqual(['ㄱ'.repeat(10), 'ㄱ'.repeat(10), 'ㄱ'.repeat(5)]);
  });

  it('ends a stretch where the voice changes for a provider of one voice a request, and holds both in one for a provider of two', () => {
    const turns = [
      { voice: 'narrator', text: '그가 웃었다.' },
      { voice: 'character', text: '가자.' },
      { voice: 'character', text: '늦겠어.' },
      { voice: 'narrator', text: '문이 열렸다.' },
    ];
    expect(speechParts(turns, 5000, 1)).toEqual([
      [{ voice: 'narrator', text: '그가 웃었다.' }],
      [{ voice: 'character', text: '가자.\n늦겠어.' }],
      [{ voice: 'narrator', text: '문이 열렸다.' }],
    ]);
    expect(speechParts(turns, 5000, 2)).toEqual([[{ voice: 'narrator', text: '그가 웃었다.' }, { voice: 'character', text: '가자.\n늦겠어.' }, { voice: 'narrator', text: '문이 열렸다.' }]]);
  });
});

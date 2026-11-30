import type { Voice, VoiceLabels } from '../../connectors/types';

type Words = Partial<Record<string, string>>;
const GENDERS: Words = { female: '여성', male: '남성', neutral: '중성' };
const ACCENTS: Words = { american: '미국', british: '영국', australian: '호주', canadian: '캐나다', irish: '아일랜드', scottish: '스코틀랜드', indian: '인도', swedish: '스웨덴' };
const AGES: Words = { young: '청년', middle_aged: '중년', old: '노년' };

// What a provider says of a voice, in the order 목소리's chips show it. A value not worded here is shown as the provider
// wrote it.
const WORDS: Record<keyof VoiceLabels, (value: string) => string | undefined> = {
  gender: (value) => GENDERS[value],
  accent: (value) => {
    const country = ACCENTS[value];
    return country && `${country} 억양`;
  },
  age: (value) => AGES[value],
};

export const voiceTags = ({ labels }: Pick<Voice, 'labels'>): string[] =>
  (Object.keys(WORDS) as (keyof VoiceLabels)[]).flatMap((field) => {
    const value = labels[field];
    return value === undefined ? [] : [WORDS[field](value) ?? value];
  });

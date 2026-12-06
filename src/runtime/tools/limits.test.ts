import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { LIMITS, RELAY_DAILY, type LimitName } from '../../tool-api/limits';

const shown = (name: string) => {
  if (name === 'relay.hosts') return String(RELAY_DAILY.hosts);
  if (name === 'relay.bytes') return `${RELAY_DAILY.bytes / 1e9} GB`;
  const { value } = LIMITS[name as LimitName];
  if (name.endsWith('Bytes')) return value % (1024 * 1024) === 0 ? `${value / 1024 / 1024} MB` : value % 1024 === 0 ? `${value / 1024} KB` : `${value.toLocaleString('en-US')} bytes`;
  if (name.endsWith('Ms')) return `${value / 1000} s`;
  return value.toLocaleString('en-US');
};
// Where each file states a limit, as it words it.
const STATED: Record<string, string[]> = {
  'src/tool-api/hazelle.d.ts': [
    'at most {modelPictures} in a call',
    'more than {modelPictureBytes} of base64',
    'at most {embedTexts} texts (code too-many-texts)',
    'at most {embedTokens} tokens (code text-too-long)',
    'flood: past {modelCallsAMinute} model',
    'past {accountCallsAMinute} of its own calls a minute',
    'one of 2 to {decideOptions} options',
    'a rubric of 2 to {decideLevels},',
    'more than {portraits},',
    '{rowBytes} of JSON, past which set throws too-large, a key {keyChars} characters',
    'in one chat {chatDataBytes}:',
    'questions: 1 to {decideQuestions},',
    'at most {decideIdChars} characters',
    'cut to {badgeChars} characters',
    'at most {keyChars} characters: a picture',
    'at most {pictureSlots} slots',
    'at most {noticesAMinute} a minute',
    'At most {undoablesAMinute} a minute',
    'cut to {progressChars} characters',
    "at most {storageValueBytes} of JSON and a tool's values {storageBytes}; one past {rowBytes}",
    'key past {keyChars} characters',
    '{deadlineMs} deadline',
    'past {actions} items or a label past {labelChars} characters',
    'past {layerBoxes} boxes',
  ],
  'src/tool-api/README.md': [
    'lines, 2 to {settingLines}',
    'at most {modelPictures} pictures, and past {modelPictureBytes} of them',
    'at most {embedTexts} texts of at most {embedTokens} tokens each',
    'at most {composerChars} characters',
    'at most {actions} of them, labels at most {labelChars} characters',
    'at most {models} of them, labels at most {labelChars} characters',
    'at most {toolNameChars} characters',
    'At most {undoablesAMinute} a minute',
    'limited to {writesAMinute} a minute',
    'at most {relay.hosts} hosts and {relay.bytes} a day',
    'A file is at most {fileBytes}',
    'holds up to {rowBytes}',
  ],
};
// A number said as a limit: after at most, up to, past, more than, limited to or cut to, or before a unit. The 상태창's
// 45% is a look, which its CSS owns.
const LIMIT = /\b(?:at most|up to|past|more than|limited to|cut to) \d[\d,]*|\d[\d,]* ?(?:KB|MB|GB|s deadline|characters|a minute|a day|items|slots|boxes|hosts|options)\b/g;

it.each(Object.entries(STATED))('states in %s every limit as the table holds it, and no number as a limit that the table does not hold', async (path, phrases) => {
  const text = await readFile(path, 'utf8');
  const covered: [number, number][] = [];
  for (const phrase of phrases) {
    const said = phrase.replace(/\{([\w.]+)\}/g, (_, name: string) => shown(name));
    expect(text, phrase).toContain(said);
    for (let at = text.indexOf(said); at !== -1; at = text.indexOf(said, at + 1)) covered.push([at, at + said.length]);
  }
  const loose = [...text.matchAll(LIMIT)].filter(({ index, 0: found }) => !covered.some(([from, to]) => index >= from && index + found.length <= to));
  expect(loose.map(({ 0: found }) => found)).toEqual([]);
});

it('hands a plugin the very names its declarations promise', async () => {
  const declared = (await readFile('src/tool-api/hazelle.d.ts', 'utf8')).match(/type ApiLimits = \{([^}]*)\}/)![1]!;
  expect([...declared.matchAll(/readonly (\w+): number/g)].map(([, name]) => name).sort()).toEqual(Object.keys(LIMITS).sort());
});

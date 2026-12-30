import { describe, expect, it } from 'vitest';
import { STARTER_PRESETS } from '../../model/settings';
import type { Reading } from '../ui';
import { backdropShades, DISPLAY_DEFAULT, effectiveEnterSends, firstLook, lookOf, modeIn, parseDisplay, parseReading, presetOf, savedPresets, wearing, wornLook } from './reading';

const FALLBACK: Reading = { font: 'serif', size: 17, leading: 'normal', width: 'normal', reply: 'follow' };
const STARTERS = savedPresets(STARTER_PRESETS).presets;

describe('stored reading settings', () => {
  it('keeps the known choices and starts each unknown or out-of-range field from the fallback', () => {
    const chosen: Reading = { font: 'nanum-pen', size: 21, leading: 'widest', width: 'widest', reply: 'stay' };
    expect(parseReading(JSON.stringify(chosen), FALLBACK)).toEqual(chosen);
    expect(parseReading(JSON.stringify({ font: 'mono', size: 22, leading: 'wide' }), FALLBACK)).toEqual({ ...FALLBACK, leading: 'wide' });
    expect(parseReading('null', FALLBACK)).toEqual(FALLBACK);
  });

  it('takes 가득 for 읽기 폭 alone: 줄 간격 has no such step', () => {
    expect(parseReading(JSON.stringify({ ...FALLBACK, leading: 'full', width: 'full' }), FALLBACK)).toEqual({ ...FALLBACK, width: 'full' });
  });

  it('reads reading settings stored before 응답이 올 때 as following the reply', () => {
    expect(parseReading(JSON.stringify({ font: 'sans', size: 17, leading: 'normal', width: 'normal' }), FALLBACK).reply).toBe('follow');
    expect(parseReading(JSON.stringify({ ...FALLBACK, reply: 'jump' }), FALLBACK).reply).toBe('follow');
  });
});

describe('stored display settings', () => {
  it('reads the mode a device saved as its theme, and no theme from it', () => {
    expect(parseDisplay(JSON.stringify({ theme: 'light' }), DISPLAY_DEFAULT)).toMatchObject({ mode: 'light', theme: 'base' });
  });

  it('reads a theme beside a mode, and starts one it does not know from the fallback', () => {
    expect(parseDisplay(JSON.stringify({ mode: 'light', theme: 'discord' }), DISPLAY_DEFAULT)).toMatchObject({ mode: 'light', theme: 'discord' });
    expect(parseDisplay(JSON.stringify({ mode: 'light', theme: 'toString' }), DISPLAY_DEFAULT).theme).toBe('base');
    expect(parseDisplay(JSON.stringify({ mode: 'light', theme: 'channel' }), DISPLAY_DEFAULT).theme).toBe('discord');
  });

  it('keeps a known mode, color picks and real switches, and starts anything else from the fallback', () => {
    const chosen = { theme: 'discord', arrivalToast: true, chimes: true, chimeSounds: { 'reply-started': 'tap', 'reply-received': 'off', translated: 'ding' }, mode: 'light', bg: 'blue', ink: 'soft', accent: 'rose', dialogue: 'plain', follow: { light: 'deleted-own', dark: 'sea', applied: 'dark' }, quotes: 'box', hideHeader: false, foldComposer: true, enterSendsChoice: false, hidePictures: true, pictureWidest: 60, wideFill: false, pictureSide: 'left', inlineIllustrations: true, portrait: true, stepButtons: true, scrubber: false, readingRail: false, toolsFollow: false, splitReplies: false, userStops: true, glide: true, glidePace: 'fastest', speechRate: 1.5, modes: { base: 'dark', slack: 'dark' } } as const;
    expect(parseDisplay(JSON.stringify(chosen), DISPLAY_DEFAULT)).toEqual(chosen);
    expect(parseDisplay(JSON.stringify({ arrivalToast: 'yes', chimes: 'yes', chimeSounds: { 'reply-started': 'bell', translated: 3 }, mode: 'sepia', bg: 'teal', accent: 3, quotes: 'bubble', follow: { light: 'study', dark: 3, applied: 'dark' }, hideHeader: 'no', enterSendsChoice: 0, enterSends: 0, hidePictures: 1, pictureWidest: 5, wideFill: 'no', pictureSide: 'top', inlineIllustrations: 'yes', portrait: 'yes', readingRail: 0, glide: 1, glidePace: 'slower', speechRate: 1.3 }), DISPLAY_DEFAULT)).toEqual(DISPLAY_DEFAULT);
  });
});

describe('a theme and its mode', () => {
  const worn = (stored: object) => parseDisplay(JSON.stringify(stored), DISPLAY_DEFAULT);

  it('reads a display saved before modes with none left, and drops a mode or a theme it does not know', () => {
    expect(worn({ theme: 'discord', mode: 'light' })).toMatchObject({ theme: 'discord', mode: 'light', modes: {} });
    expect(worn({ modes: { slack: 'sepia', toString: 'dark', claude: 'dark' } }).modes).toEqual({ claude: 'dark' });
  });

  it('takes a theme in the mode it states, and leaves the worn mode with the one taken off', () => {
    const base = worn({ theme: 'base', mode: 'dark' });
    expect(wearing(base, 'kakaotalk')).toEqual({ theme: 'kakaotalk', mode: 'light', modes: { base: 'dark' } });
    const back = wearing({ ...base, ...wearing(base, 'kakaotalk'), mode: 'dark' }, 'base');
    expect(back).toEqual({ theme: 'base', mode: 'dark', modes: { base: 'dark', kakaotalk: 'dark' } });
    expect(modeIn({ ...base, ...back }, 'kakaotalk')).toBe('dark');
  });

  it('keeps the mode of a theme that was worn before modes, and takes 기본 in the mode worn now where none was left', () => {
    const old = worn({ theme: 'discord', mode: 'light' });
    expect(modeIn(old, 'discord')).toBe('light');
    expect(wearing(old, 'base')).toMatchObject({ theme: 'base', mode: 'light', modes: { discord: 'light' } });
    expect(modeIn(old, 'slack')).toBe('light');
    expect(modeIn(worn({ theme: 'base', mode: 'light' }), 'discord')).toBe('dark');
  });

  it('resets to the mode the theme states and no colour picked, 기본 to the default mode', () => {
    expect(firstLook(FALLBACK, 'discord')).toMatchObject({ mode: 'dark', bg: DISPLAY_DEFAULT.bg, accent: DISPLAY_DEFAULT.accent, font: FALLBACK.font });
    expect(firstLook(FALLBACK, 'kakaotalk').mode).toBe('light');
    expect(firstLook(FALLBACK, 'base').mode).toBe(DISPLAY_DEFAULT.mode);
  });

  it('leaves the presets that follow the system as they are', () => {
    const follow = { light: 'paper', dark: 'sea', applied: 'dark' as const };
    const base = worn({ theme: 'base', mode: 'dark', follow });
    expect({ ...base, ...wearing(base, 'claude') }).toMatchObject({ mode: 'light', follow });
  });
});

describe('Enter로 보내기', () => {
  const choice = (stored: object) => parseDisplay(JSON.stringify(stored), DISPLAY_DEFAULT).enterSendsChoice;

  it('carries the old false over as a choice and reads the old true, which nobody had to pick, as none', () => {
    expect(choice({ enterSends: false })).toBe(false);
    expect(choice({ enterSends: true })).toBeNull();
    expect(choice({})).toBeNull();
  });

  it('keeps a choice stored in the new field, and drops the old field from what is saved next', () => {
    expect(choice({ enterSendsChoice: true })).toBe(true);
    expect(choice({ enterSendsChoice: false })).toBe(false);
    expect(parseDisplay(JSON.stringify({ enterSends: false }), DISPLAY_DEFAULT)).not.toHaveProperty('enterSends');
  });

  it('follows the pointer until a choice overrides it', () => {
    expect(effectiveEnterSends(null, false)).toBe(true);
    expect(effectiveEnterSends(null, true)).toBe(false);
    expect(effectiveEnterSends(true, true)).toBe(true);
    expect(effectiveEnterSends(false, false)).toBe(false);
  });
});

describe('the current preset', () => {
  it('is the one whose every look value matches, whatever 응답이 올 때 and the chrome switches say', () => {
    const list = STARTERS;
    expect(presetOf(list, { ...FALLBACK, reply: 'stay' }, { ...DISPLAY_DEFAULT, hideHeader: false })?.name).toBe('기본');
    expect(presetOf(list, FALLBACK, { ...DISPLAY_DEFAULT, mode: 'light' })?.name).toBe('밝은 서재');
    expect(presetOf(list, { ...FALLBACK, size: 16 }, DISPLAY_DEFAULT)).toBeUndefined();
    expect(presetOf(list, FALLBACK, { ...DISPLAY_DEFAULT, accent: 'blue' })).toBeUndefined();
  });
});

describe('saved presets', () => {
  it('reads every starter, 기본 being the default look that 기본값으로 되돌리기 wears', () => {
    expect(STARTERS).toHaveLength(STARTER_PRESETS.length);
    expect(STARTERS[0]!.look).toEqual(lookOf(FALLBACK, DISPLAY_DEFAULT));
  });

  it('reads each saved look, and counts one with a value this version does not know instead of showing it', () => {
    const look = lookOf(FALLBACK, { ...DISPLAY_DEFAULT, bg: 'green', accent: 'violet' });
    const read = savedPresets([
      { id: 'a', name: '숲', look },
      { id: 'b', name: '다음 버전', look: { ...look, bg: 'aurora' } },
    ]);
    expect(read).toEqual({ presets: [{ id: 'a', name: '숲', look }], unread: 1 });
    expect(presetOf(read.presets, FALLBACK, { ...DISPLAY_DEFAULT, bg: 'green', accent: 'violet' })?.name).toBe('숲');
  });

  it('reads a look saved at 가득, and counts one whose 줄 간격 is full as unknown', () => {
    const look = lookOf({ ...FALLBACK, width: 'full' }, DISPLAY_DEFAULT);
    expect(savedPresets([{ id: 'a', name: '가득', look }, { id: 'b', name: '줄', look: { ...look, leading: 'full' } }])).toEqual({ presets: [{ id: 'a', name: '가득', look }], unread: 1 });
  });

  it('reads a look saved before 대사 as the base dialogue', () => {
    const look = lookOf(FALLBACK, { ...DISPLAY_DEFAULT, bg: 'blue' });
    const before: Record<string, string | number> = { ...look };
    delete before.dialogue;
    expect(savedPresets([{ id: 'a', name: '밤', look: before }]).presets[0]?.look).toEqual(look);
  });
});

describe("a character's background shades", () => {
  it('reads a known step and takes the look backgrounds had before for one unset or unknown', () => {
    expect(backdropShades({ veil: 'low', blur: 'mid' })).toEqual({ veil: 'low', blur: 'mid' });
    expect(backdropShades({ veil: 'thick' })).toEqual({ veil: 'high', blur: 'none' });
    expect(backdropShades(undefined)).toEqual({ veil: 'high', blur: 'none' });
  });
});

describe("a character's look", () => {
  it("wears its preset's colors and 글꼴 over the device's size and spacing, and the device's own for none", () => {
    const study = STARTERS.find(({ id }) => id === 'study')!;
    const device: Reading = { ...FALLBACK, font: 'sans', size: 20, width: 'wide' };
    expect(wornLook(study, device, 'dark')).toEqual({ scheme: study.look, mode: 'light', reading: { ...device, font: 'serif' } });
    expect(wornLook(undefined, device, 'dark')).toEqual({ scheme: undefined, mode: 'dark', reading: device });
  });
});

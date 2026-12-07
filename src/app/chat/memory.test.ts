import { describe, expect, it } from 'vitest';
import type { Receipt } from '../../model/chat';
import type { Memory, MemoryRecord } from '../../model/memory';
import type { LogEntry } from '../../runtime/models/request-log';
import type { MemoryFailure } from '../../runtime/tasks/memory';
import { answeredCall, factGroups, lastChanges, MessagePositions, messagesSince, overNote, ownFailure, placeOf, spanOf, threadBoard } from './memory';

const source = (message: string) => ({ message, version: `${message}-v` });
const messages = ['a', 'b', 'c', 'd'].map((id) => ({ id }));

describe('a record in the memory panel', () => {
  it('names its messages by their place now, counting the deleted ones apart', () => {
    const index = new MessagePositions();
    const positions = index.read(messages);
    expect(spanOf([source('b'), source('c')], positions)).toEqual({ words: '메시지 2~3', there: ['b', 'c'] });
    expect(spanOf([source('x'), source('d')], positions)).toEqual({ words: '4번째 메시지 · 삭제된 메시지 1개', there: ['d'] });
    expect(spanOf([source('x'), source('y')], positions)).toEqual({ words: '삭제된 메시지 2개', there: [] });
    expect(index.read(messages)).toBe(positions);
    expect(index.read(messages.map(({ id }) => ({ id, text: 'streamed text', version: 'changed' })))).toBe(positions);
    const reordered = index.read([{ id: 'd' }, { id: 'b' }, { id: 'e' }]);
    expect(reordered).not.toBe(positions);
    expect(spanOf([source('b'), source('c'), source('d')], reordered)).toEqual({ words: '메시지 1~2 · 삭제된 메시지 1개', there: ['b', 'd'] });
    const replaced = index.read([{ id: 'd' }, { id: 'b' }, { id: 'c' }]);
    expect(replaced).not.toBe(reordered);
    expect(spanOf([source('e'), source('c')], replaced)).toEqual({ words: '3번째 메시지 · 삭제된 메시지 1개', there: ['c'] });
  });

  it('names what 이어가기 brought by the chat it came from and its messages there, a chapter of such by that alone', () => {
    const positions = new MessagePositions().read(messages);
    const written = { id: 'r', print: 'p', when: null, where: null, who: [], what: '', lines: [], outcome: '', receipt: null, at: 0 };
    const record = (carried: MemoryRecord['carried'], sources = [source('b')]): MemoryRecord => ({ ...written, sources, state: [], opens: [], closes: [], ...(carried && { carried }) });
    expect(placeOf(record(undefined), positions)).toEqual({ words: '2번째 메시지', there: ['b'] });
    expect(placeOf(record({ name: '등대', span: [3, 7] }, []), positions)).toEqual({ words: '등대 · 메시지 3~7', there: [] });
    expect(placeOf(record({ name: '등대', span: null }, []), positions)).toEqual({ words: '등대', there: [] });
    expect(placeOf({ ...written, sources: [], records: [{ id: 'r', at: 0 }] }, positions)).toEqual({ words: '이어온 기록', there: [] });
  });

  it('groups the state by whom it concerns, in first appearance order', () => {
    const fact = (about: string, field: string) => ({ about, field, value: '', record: null });
    expect(factGroups([fact('하나', '나이'), fact('둘', '사는 곳'), fact('하나', '말투')]).map(({ about, facts }) => [about, facts.map(({ field }) => field)])).toEqual([
      ['하나', ['나이', '말투']],
      ['둘', ['사는 곳']],
    ]);
  });
});

describe('the story board', () => {
  const written = { print: 'p', when: null, where: null, who: [], what: '', lines: [], outcome: '', receipt: null, at: 0 };
  const record = (id: string, over: Partial<MemoryRecord> = {}): MemoryRecord => ({ ...written, id, sources: [source(id)], state: [], opens: [], closes: [], ...over });
  const fact = (field: string, value: string, by: string | null) => ({ about: '미라', field, value, record: by });

  it('stands the open threads in the order they opened and lists what the records closed, latest first', () => {
    const records = [record('a', { opens: ['약속', '다리', '상처'] }), record('b', { closes: ['다리'], opens: ['소문'] }), record('c', { closes: ['상처', '품삯'] })];
    const thread = (id: string, text: string, opened: string | null) => ({ id, text, opened });
    const board = threadBoard({ records, threads: [thread('1', '직접', null), thread('2', '소문', 'b'), thread('3', '이어옴', 'elsewhere'), thread('4', '약속', 'a')] });
    expect(board.open.map(({ thread, record }) => [thread.text, record?.id ?? null])).toEqual([['이어옴', null], ['약속', 'a'], ['소문', 'b'], ['직접', null]]);
    expect(board.closed.map(({ text, opened, closed }) => [text, opened?.id ?? null, closed.id])).toEqual([['품삯', null, 'c'], ['상처', 'a', 'c'], ['다리', 'a', 'b']]);
  });

  it('leaves out a closed thread that is open again, by a record or by hand', () => {
    const records = [record('a', { opens: ['약속', '다리'] }), record('b', { closes: ['약속', '다리'] }), record('c', { opens: ['약속'] })];
    expect(threadBoard({ records, threads: [] }).closed.map(({ text }) => text)).toEqual(['다리']);
    expect(threadBoard({ records: records.slice(0, 2), threads: [{ id: '1', text: '다리', opened: 'a' }] }).closed.map(({ text }) => text)).toEqual(['약속']);
  });

  it('tells what the latest record changed, set anew and took away, and nothing of what the user wrote since', () => {
    const records = [
      record('a', { state: [{ about: '미라', field: '호칭', value: '레온 씨' }, { about: '미라', field: '부상', value: '왼팔 자상' }, { about: '미라', field: '위치', value: '야영지' }, { about: '미라', field: '말투', value: '존대' }] }),
      record('b', { state: [{ about: '미라', field: '호칭', value: '레온' }, { about: '미라', field: '부상', value: null }, { about: '미라', field: '아는 것', value: '반지' }, { about: '미라', field: '위치', value: '야영지' }, { about: '미라', field: '말투', value: '반말' }] }),
      record('c', { forgotten: true }),
    ];
    const state = [fact('호칭', '레온', 'b'), fact('아는 것', '반지', 'b'), fact('위치', '야영지', 'b'), fact('말투', '섞어 씀', null)];
    const changes = lastChanges({ records, chapters: [], threads: [], state })!;
    expect(changes.record.id).toBe('b');
    expect([...changes.set]).toEqual([['["미라","호칭"]', { was: '레온 씨' }], ['["미라","아는 것"]', { was: null }]]);
    expect(changes.gone).toEqual([{ about: '미라', field: '부상', was: '왼팔 자상' }]);
    expect(lastChanges({ records, chapters: [], threads: [], state: [...state, fact('부상', '다시 덧남', null)] })!.gone).toEqual([]);
    expect(lastChanges({ records: [], chapters: [], threads: [], state })).toBeNull();
    expect(factGroups(state, [...changes.gone, { about: '리안', field: '위치', was: null }]).map(({ about, facts, gone }) => [about, facts.length, gone.map(({ field }) => field)])).toEqual([['미라', 4, ['부상']], ['리안', 0, ['위치']]]);
  });

  it('counts the messages that came after a record', () => {
    const positions = new MessagePositions().read(messages);
    expect(messagesSince(record('b'), positions)).toBe(2);
    expect(messagesSince(record('d'), positions)).toBe(0);
    expect(messagesSince(record('x'), positions)).toBeNull();
  });
});

describe('the memory panel over the budget and after a failure', () => {
  it('counts the records the budget leaves out, offers raising 기록 only while the setting binds, and says nothing when no memory is sent', () => {
    const memory = { records: ['r1', 'r2', 'r3'].map((id) => ({ id }) as MemoryRecord), chapters: [], state: [], threads: [] } as Memory;
    const records = new Map([['r1', 'over'], ['r2', 'over'], ['r3', 'sent'], ['c1', 'over']] as const);
    const view = { records, slot: true, crowded: false, tokens: { budget: 25_000 }, setup: { budget: 25_000 } } as unknown as Parameters<typeof overNote>[1];
    expect(overNote(memory, view)).toMatch(/^기록 2개를 보내지 않아요\. .* 아래 '기록' 설정에서 한도를 늘릴 수 있어요\.$/);
    expect(overNote(memory, { ...view, tokens: { ...view.tokens, budget: 16_000 } })).not.toContain('한도를 늘릴');
    expect(overNote(memory, { ...view, slot: false })).toBeNull();
    expect(overNote(memory, { ...view, crowded: true })).toBeNull();
    expect(overNote(memory, { ...view, records: new Map() })).toBeNull();
  });

  it("names a failed job's call only while the request log holds that call's answer", () => {
    const receipt = { id: 'call' } as Receipt;
    const entry = (response: string | null) => ({ receipt, response }) as LogEntry;
    const invalid = { kind: 'invalid', receipt, reason: 'unreadable' } as MemoryFailure;
    expect(answeredCall(invalid, [entry('{"chapter": ')])).toBe('call');
    expect(answeredCall(invalid, [entry(null)])).toBeNull();
    expect(answeredCall(invalid, [])).toBeNull();
    expect(answeredCall({ kind: 'tokenizer' }, [entry('{')])).toBeNull();
  });

  it("leaves a refusal to the verdict's notice while the verdict stands, and says it as the job's once it is lifted", () => {
    const refused = { kind: 'unsaved', failure: { ok: false, error: 'bot-stuck' }, refused: true } as MemoryFailure;
    const silent = { ...refused, refused: false } as MemoryFailure;
    expect([ownFailure(refused, true), ownFailure(refused, false), ownFailure(silent, true), ownFailure(undefined, true)]).toEqual([undefined, refused, silent, undefined]);
  });
});

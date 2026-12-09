import { describe, expect, it } from 'vitest';
import type { Receipt } from '../../model/chat';
import type { Memory, MemoryRecord } from '../../model/memory';
import type { LogEntry } from '../../runtime/models/request-log';
import type { MemoryFailure } from '../../runtime/tasks/memory';
import { answeredCall, factGroups, lastChanges, MessagePositions, messagesSince, openThreads, overNote, ownFailure, placeOf, recordTags, spanOf } from './memory';

const source = (message: string) => ({ message, version: `${message}-v` });
const messages = ['a', 'b', 'c', 'd'].map((id) => ({ id }));

describe('a record in the memory panel', () => {
  it('names its messages by their place now, counting the deleted ones apart', () => {
    const index = new MessagePositions();
    const positions = index.read(messages);
    expect(spanOf([source('b'), source('c')], positions)).toEqual({ words: '2~3번째 메시지', there: ['b', 'c'] });
    expect(spanOf([source('x'), source('d')], positions)).toEqual({ words: '4번째 메시지 · 삭제된 메시지 1개', there: ['d'] });
    expect(spanOf([source('x'), source('y')], positions)).toEqual({ words: '삭제된 메시지 2개', there: [] });
    expect(index.read(messages)).toBe(positions);
    expect(index.read(messages.map(({ id }) => ({ id, text: 'streamed text', version: 'changed' })))).toBe(positions);
    const reordered = index.read([{ id: 'd' }, { id: 'b' }, { id: 'e' }]);
    expect(reordered).not.toBe(positions);
    expect(spanOf([source('b'), source('c'), source('d')], reordered)).toEqual({ words: '1~2번째 메시지 · 삭제된 메시지 1개', there: ['b', 'd'] });
    const replaced = index.read([{ id: 'd' }, { id: 'b' }, { id: 'c' }]);
    expect(replaced).not.toBe(reordered);
    expect(spanOf([source('e'), source('c')], replaced)).toEqual({ words: '3번째 메시지 · 삭제된 메시지 1개', there: ['c'] });
  });

  it('names what 이어가기 brought by the chat it came from and its messages there, a chapter of such by that alone', () => {
    const positions = new MessagePositions().read(messages);
    const written = { id: 'r', print: 'p', when: null, where: null, who: [], what: '', lines: [], outcome: '', receipt: null, at: 0 };
    const record = (carried: MemoryRecord['carried'], sources = [source('b')]): MemoryRecord => ({ ...written, sources, state: [], opens: [], closes: [], ...(carried && { carried }) });
    expect(placeOf(record(undefined), positions)).toEqual({ words: '2번째 메시지', there: ['b'] });
    expect(placeOf(record({ name: '등대', span: [3, 7] }, []), positions)).toEqual({ words: '등대 · 3~7번째 메시지', there: [] });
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

describe('the document', () => {
  const written = { print: 'p', when: null, where: null, who: [], what: '', lines: [], outcome: '', receipt: null, at: 0 };
  const record = (id: string, over: Partial<MemoryRecord> = {}): MemoryRecord => ({ ...written, id, sources: [source(id)], state: [], opens: [], closes: [], ...over });
  const fact = (field: string, value: string, by: string | null) => ({ about: '미라', field, value, record: by });

  it('stands the open threads in the order they opened, one brought from another chat first and the user\'s own last', () => {
    const records = [record('a'), record('b')];
    const thread = (id: string, text: string, opened: string | null) => ({ id, text, opened });
    const open = openThreads({ records, threads: [thread('1', '직접', null), thread('2', '소문', 'b'), thread('3', '이어옴', 'elsewhere'), thread('4', '약속', 'a')] });
    expect(open.map(({ text }) => text)).toEqual(['이어옴', '약속', '소문', '직접']);
  });

  it('tells what a fact held before the latest record changed it, and nothing of a new one or of what the user wrote since', () => {
    const records = [
      record('a', { state: [{ about: '미라', field: '호칭', value: '레온 씨' }, { about: '미라', field: '부상', value: '왼팔 자상' }, { about: '미라', field: '위치', value: '야영지' }, { about: '미라', field: '말투', value: '존대' }] }),
      record('b', { state: [{ about: '미라', field: '호칭', value: '레온' }, { about: '미라', field: '부상', value: null }, { about: '미라', field: '아는 것', value: '반지' }, { about: '미라', field: '위치', value: '야영지' }, { about: '미라', field: '말투', value: '반말' }] }),
      record('c', { forgotten: true }),
    ];
    const state = [fact('호칭', '레온', 'b'), fact('아는 것', '반지', 'b'), fact('위치', '야영지', 'b'), fact('말투', '섞어 씀', null)];
    const changes = lastChanges({ records, state })!;
    expect(changes.record.id).toBe('b');
    expect([...changes.was]).toEqual([['["미라","호칭"]', '레온 씨']]);
    expect(lastChanges({ records: [], state })).toBeNull();
  });

  it('counts the messages that came after a record', () => {
    const positions = new MessagePositions().read(messages);
    expect(messagesSince(record('b'), positions)).toBe(2);
    expect(messagesSince(record('d'), positions)).toBe(0);
    expect(messagesSince(record('x'), positions)).toBeNull();
  });

  it('says what kind a record is and how it stands in a request', () => {
    const view = { records: new Map([['a', 'sent'], ['b', 'over'], ['k', 'sent']] as const), stale: new Map([['a', 'changed']] as const) } as unknown as Parameters<typeof recordTags>[1];
    expect(recordTags(record('a', { pinned: true, recalled: true }), view)).toEqual(['고정', '원문 전송', '원문 바뀜']);
    expect(recordTags(record('b', { sources: [], carried: { name: '등대', span: null } }), view)).toEqual(['이어온 기록', '한도 넘음']);
    expect(recordTags({ ...written, id: 'k', sources: [], records: [{ id: 'a', at: 0 }] }, view)).toEqual(['챕터']);
    expect(recordTags(record('a'), null)).toEqual([]);
  });
});

describe('the memory panel over the budget and after a failure', () => {
  it('counts the records the budget leaves out, offers raising 기록 only while the setting binds, and says nothing when no memory is sent', () => {
    const memory = { records: ['r1', 'r2', 'r3'].map((id) => ({ id }) as MemoryRecord), chapters: [], state: [], threads: [] } as Memory;
    const records = new Map([['r1', 'over'], ['r2', 'over'], ['r3', 'sent'], ['c1', 'over']] as const);
    const view = { records, slot: true, crowded: false, tokens: { budget: 25_000 }, setup: { budget: 25_000 } } as unknown as Parameters<typeof overNote>[1];
    expect(overNote(memory, view)).toMatch(/^기록 2개를 보내지 않아요\. .* 설정의 '기록'에서 한도를 늘릴 수 있어요\.$/);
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

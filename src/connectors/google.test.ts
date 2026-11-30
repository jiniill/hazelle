import { expect, it } from 'vitest';
import { toBase64 } from '../base64';
import { google } from './google';

it("reads Gemini speech as the last audio of the model's output, a WAV unless named otherwise, and nothing from an answer without one", () => {
  const speaks = google.speaks!;
  const model = speaks.models[0]!;
  const request = speaks.request({ model, turns: [{ speaker: 'character', voice: 'Kore', text: '안녕' }] });
  expect(JSON.parse(request.body as string)).toEqual({ model: model.id, input: [{ type: 'user_input', content: [{ type: 'text', text: '안녕' }] }], response_format: { type: 'audio' }, generation_config: { speech_config: [{ voice: 'Kore' }] } });
  const answer = (content: unknown[]) => new TextEncoder().encode(JSON.stringify({ steps: [{ type: 'user_input', content: [] }, { type: 'model_output', content }] }));
  const audio = (bytes: number[], mime?: string) => ({ type: 'audio', data: toBase64(new Uint8Array(bytes)), ...(mime && { mime_type: mime }) });
  expect(speaks.parse(answer([audio([1]), audio([2, 3])]), 'application/json')).toEqual({ bytes: new Uint8Array([2, 3]), type: 'audio/wav' });
  expect(speaks.parse(answer([audio([4], 'audio/mpeg')]), 'application/json')?.type).toBe('audio/mpeg');
  expect(speaks.parse(answer([{ type: 'text', text: '못 읽어요' }]), 'application/json')).toBeNull();
  expect(speaks.parse(answer([audio([])]), 'application/json')).toBeNull();
});

it('reads two voices in one request, each turn marked with its speaker, as a live call took them', () => {
  const speaks = google.speaks!;
  const model = speaks.models[0]!;
  const turns = [
    { speaker: 'narrator', voice: 'Charon', text: '그가 웃었다.' },
    { speaker: 'character', voice: 'Kore', text: '가자.' },
    { speaker: 'narrator', voice: 'Charon', text: '문이 열렸다.' },
  ] as const;
  const body = JSON.parse(speaks.request({ model, turns: [...turns] }).body as string);
  expect(speaks.speakers).toBe(2);
  expect(body).toEqual({
    model: model.id,
    input: [{ type: 'user_input', content: turns.map(({ speaker, text }) => ({ type: 'text', text, annotations: [{ type: 'speech_metadata', speaker }] })) }],
    response_format: { type: 'audio' },
    generation_config: { speech_config: { speakers: [{ speaker: 'narrator', voice: 'Charon' }, { speaker: 'character', voice: 'Kore' }] } },
  });
});

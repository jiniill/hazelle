import { KEY_PAGES } from './key-pages';
import { bareModel, inputUsage } from './chat-completions';
import { decisionsOf } from './decide';
import { streamError } from './errors';
import { gemini, googleSearch } from './gemini';
import type { BatchAnswer, Batches, ConnectionType, DecideQuestion, Decides, Model, Speaks, SpeechTurn, Spoken, Voice } from './types';
import { count, jsonObject, list } from './values';
import { fromBase64 } from '../base64';
import { isRecord } from '../record';

// Inline batch operation; match state suffixes because guide/reference use JOB_STATE_/BATCH_STATE_
// (ai.google.dev/api/batch-api, 2026-10-12).
const batches: Batches = {
  submit: (endpoint, model, request, key) => ({
    url: `${endpoint.baseUrl}/models/${model.id}:batchGenerateContent`,
    method: 'POST',
    headers: request.headers,
    body: JSON.stringify({ batch: { display_name: key, input_config: { requests: { requests: [{ request: JSON.parse(request.body!), metadata: { key } }] } } } }),
  }),
  submitted: (payload) => (isRecord(payload) && typeof payload.name === 'string' && payload.name.startsWith('batches/') ? payload.name : null),
  check: (endpoint, batch) => ({ url: `${endpoint.baseUrl}/${batch}`, method: 'GET', headers: {}, body: null }),
  ended: (payload) => (isRecord(payload) && typeof payload.name === 'string' ? payload.done === true : null),
  results: (endpoint, batch) => ({ url: `${endpoint.baseUrl}/${batch}`, method: 'GET', headers: {}, body: null }),
  answer(body: string) {
    const payload = jsonObject(body);
    return payload?.done === true ? answerOf(payload) : null;
  },
  cancel: (endpoint, batch) => ({ url: `${endpoint.baseUrl}/${batch}:cancel`, method: 'POST', headers: {}, body: null }),
};

// A batch of one request has one inline answer, whatever its key.
function answerOf(operation: Record<string, unknown>): BatchAnswer | null {
  const response = isRecord(operation.response) ? operation.response : {};
  const inlined = isRecord(response.inlinedResponses) ? response.inlinedResponses : {};
  const [first] = list(inlined.inlinedResponses);
  if (isRecord(first) && first.response !== undefined) return { kind: 'reply', payload: first.response };
  if (isRecord(first) && first.error !== undefined) return { kind: 'failed', detail: streamError(first.error) };
  if (operation.error !== undefined) return { kind: 'failed', detail: streamError(operation.error) };
  const state = isRecord(operation.metadata) && typeof operation.metadata.state === 'string' ? operation.metadata.state : '';
  if (state.endsWith('_CANCELLED')) return { kind: 'canceled' };
  if (state.endsWith('_EXPIRED')) return { kind: 'expired' };
  return null;
}

// The Decisions API names a noul's two criteria in words of its own.
const asked = (question: DecideQuestion) =>
  question.type === 'noul' && question.criteria ? { ...question, criteria: { true_description: question.criteria.true, false_description: question.criteria.false } } : question;

// POST /decisions, as it answered a live call on 2026-11-24 (aistudio.google.com/docs/decisions-api): in beta, text
// input only here, and its usage counts input alone.
const decides: Decides = {
  request: (endpoint, model, input, questions) => ({
    url: `${endpoint.baseUrl}/decisions`,
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: model.id, input, questions: Object.fromEntries(Object.entries(questions).map(([id, question]) => [id, asked(question)])) }),
  }),
  parse(payload, questions) {
    const answers = isRecord(payload) ? decisionsOf(payload.answers, questions) : null;
    if (!isRecord(payload) || !answers) return null;
    const usage = isRecord(payload.usage) ? payload.usage : {};
    return { answers, usage: inputUsage(count(usage.total_input_tokens)), raw: usage };
  },
};

// Its speech models, as its models page lists them (aistudio.google.com/docs/models, 2026-11-25); the earlier previews end
// on 2026-12-18.
const SPEECH_MODELS: Model[] = [
  { id: 'gemini-3.8-flash-tts', name: 'Gemini 3.8 Flash TTS' },
  { id: 'gemini-3.8-flash-lite-tts', name: 'Gemini 3.8 Flash-Lite TTS' },
].map(({ id, name }) => ({ ...bareModel(id), name, input: ['text'], output: ['audio'] }));

// The prebuilt voices of its speech page (aistudio.google.com/docs/speech-generation, 2026-11-25).
const VOICES: Voice[] = [
  'Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Leda', 'Orus', 'Aoede', 'Callirrhoe', 'Autonoe', 'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina',
  'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar', 'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi', 'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat',
].map((name) => ({ id: name, name, labels: {}, preview: null }));

// The Interactions API's answer (same page): the last audio item of the model's output, base64, a WAV file unless asked
// otherwise.
function spokenIn(body: Uint8Array<ArrayBuffer>): Spoken | null {
  const payload = jsonObject(new TextDecoder().decode(body));
  const audio = list(payload?.steps)
    .filter((step) => isRecord(step) && step.type === 'model_output')
    .flatMap((step) => list((step as Record<string, unknown>).content))
    .filter((item): item is Record<string, unknown> => isRecord(item) && item.type === 'audio' && typeof item.data === 'string')
    .at(-1);
  if (!audio) return null;
  const bytes = fromBase64(audio.data as string);
  return bytes.byteLength ? { bytes, type: typeof audio.mime_type === 'string' ? audio.mime_type : 'audio/wav' } : null;
}

// Two voices are two speakers, each turn's text marked with its speaker, as a live call took them on 2026-11-30; one
// voice is the single voice's form. One voice's turns next to each other are one, so one turn is one voice, and a
// speaker is one voice.
function spoken(turns: SpeechTurn[]) {
  if (turns.length === 1) return { content: [{ type: 'text', text: turns[0]!.text }], config: [{ voice: turns[0]!.voice }] };
  return {
    content: turns.map(({ speaker, text }) => ({ type: 'text', text, annotations: [{ type: 'speech_metadata', speaker }] })),
    config: { speakers: [...new Map(turns.map(({ speaker, voice }) => [speaker, voice]))].map(([speaker, voice]) => ({ speaker, voice })) },
  };
}

const speaks: Speaks = {
  models: SPEECH_MODELS,
  // 8,192 input tokens; a Korean character can take more than one.
  most: () => 4_000,
  voices: VOICES,
  speakers: 2,
  request: ({ model, turns }) => {
    const { content, config } = spoken(turns);
    return {
      url: 'https://generativelanguage.googleapis.com/v1beta/interactions',
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: model.id, input: [{ type: 'user_input', content }], response_format: { type: 'audio' }, generation_config: { speech_config: config } }),
    };
  },
  authHeaders: gemini.authHeaders,
  parse: spokenIn,
};

export const google: ConnectionType = {
  browser: {},
  id: 'google',
  label: 'Google',
  group: 'maker',
  major: true,
  description: 'Gemini API로 Gemini를 써요.',
  keyPage: KEY_PAGES.google,
  endpoint: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta', protocol: 'gemini' },
  detect: { key: /^AIza[0-9A-Za-z_-]{35}$/, host: 'generativelanguage.googleapis.com' },
  // Half-rate batch input/output; keep unspecified cache discounts at full price to err high.
  // Model eligibility is unknown (Gemini pricing, 2026-10-12).
  discount: { lane: 'batch', batches, accepted: null, rates: { input: 0.5, output: 0.5, cacheRead: 1, cacheWrite: 1 } },
  decides,
  speaks,
  webSearch: googleSearch,
};

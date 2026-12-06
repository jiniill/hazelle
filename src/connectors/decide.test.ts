import { expect, it } from 'vitest';
import { fitsRole } from './assignment';
import { isQuestions } from './decide';
import recorded from './fixtures/gemini-decisions.json';
import { catalogRequest, decideAnswer, decideRequest, decideRoute, parseCatalog, resolveConnection, servesRole, type Route } from './registry';
import type { Connection, DecideQuestion } from './types';

const connection = (type: string): Connection => ({ type, label: type, baseUrl: null, protocol: null, accounts: [{ id: 'key', secret: 'key' }], turns: null, starred: [] });
const google = resolveConnection(connection('google')) as Route;
const [model] = parseCatalog(google, { models: [recorded.model] })!;

const questions: Record<string, DecideQuestion> = {
  mira_present: { type: 'noul', instructions: 'Is Mira physically present in this scene?' },
  king_present: { type: 'noul', instructions: 'Is the king physically present in this scene?', criteria: { true: 'The king is in the tavern.', false: 'The king is not in the tavern.' } },
  tam_mood: { type: 'choice', instructions: "What is Tam's mood?", criteria: { happy: 'Pleased to see her.', annoyed: 'Irritated or resentful.', afraid: 'Frightened.' } },
  tension: { type: 'score', instructions: 'How tense is the scene?', criteria: ['Calm.', 'Slightly tense.', 'Openly hostile.'] },
};

it('takes questions within the bounds both decision APIs share, and no others', () => {
  expect(isQuestions(questions)).toBe(true);
  const noul = questions.mira_present!;
  const refused: unknown[] = [
    {},
    { 'bad id': noul },
    { ['a'.repeat(65)]: noul },
    { q: { type: 'noul', instructions: '' } },
    { q: { type: 'noul', instructions: 'x', criteria: { true: 'yes' } } },
    { q: { type: 'choice', instructions: 'x', criteria: { only: 'one' } } },
    { q: { type: 'score', instructions: 'x', criteria: Array(11).fill('level') } },
    { q: { type: 'box', instructions: 'x' } },
    Object.fromEntries(Array.from({ length: 1001 }, (_, index) => [`q${index}`, noul])),
  ];
  for (const each of refused) expect(isQuestions(each)).toBe(false);
});

it('lists a Gemini model that only decides as a decision model, which Google serves and Vertex AI does not', () => {
  expect(model).toMatchObject({ id: 'gemini-decision-1', name: 'Gemini Decision 1', output: ['decision'], contextLength: 262144 });
  expect(fitsRole(model!, 'decide')).toBe(true);
  expect(fitsRole(model!, 'aux')).toBe(false);
  expect(decideRoute(connection('google'), model!)).not.toBeNull();
  expect(servesRole(connection('google'), model!, 'decide')).toBe(true);
  expect(servesRole(connection('openai'), model!, 'decide')).toBe(false);
  expect(servesRole(connection('openai'), model!, 'aux')).toBe(true);
});

it('asks Gemini with its own words for a noul’s criteria and reads a live answer, each score level in the rubric’s order', () => {
  const request = decideRequest(google, connection('google'), model!, '비 오는 밤.', questions);
  expect(request).toMatchObject({ url: 'https://generativelanguage.googleapis.com/v1beta/decisions', method: 'POST' });
  expect(JSON.parse(request.body!)).toEqual({
    model: 'gemini-decision-1',
    input: '비 오는 밤.',
    questions: { ...questions, king_present: { ...questions.king_present, criteria: { true_description: 'The king is in the tavern.', false_description: 'The king is not in the tavern.' } } },
  });
  expect(decideAnswer(google, model!, recorded.answer, questions)).toEqual({
    answers: {
      mira_present: { type: 'noul', noul: 0.99 },
      king_present: { type: 'noul', noul: 0.04740241190870961 },
      tam_mood: { type: 'choice', choice: 'annoyed', probabilities: { happy: 0.005640038493941186, annoyed: 0.9900114921780002, afraid: 0.004348469328058593 } },
      tension: { type: 'score', score: 0.999646879475506, probabilities: [0.16060717403265387, 0.6791387724591861, 0.16025405350816] },
    },
    usage: { inputTokens: 352, cachedInputTokens: null, cacheWriteInputTokens: null, outputTokens: 0, reasoningTokens: null },
    cost: null,
  });
});

// System One's answer in the shape of TypeSafe's OpenAPI: a confidence beside each, a score's legend, its levels keyed.
const systemOneAnswers = {
  mira_present: { type: 'noul', noul: 0.2 },
  king_present: { type: 'noul', noul: 0.18 },
  tam_mood: { type: 'choice', choice: 'annoyed', confidence: 0.33, probabilities: { happy: 0.14, annoyed: 0.55, afraid: 0.31 } },
  tension: { type: 'score', score: 0.43, confidence: 0.36, legend: { 0: 'Calm.', 1: 'Slightly tense.', 2: 'Openly hostile.' }, probabilities: { 0: 0.57, 1: 0.43, 2: 0 } },
};
const decided = {
  mira_present: { type: 'noul', noul: 0.2 },
  king_present: { type: 'noul', noul: 0.18 },
  tam_mood: { type: 'choice', choice: 'annoyed', probabilities: { happy: 0.14, annoyed: 0.55, afraid: 0.31 } },
  tension: { type: 'score', score: 0.43, probabilities: [0.57, 0.43, 0] },
};

it('lists every TypeSafe model as a decision model the server calls, asks System One with the input as state and the questions as asked, and counts the tokens its answers took', () => {
  const typesafe = resolveConnection(connection('typesafe')) as Route;
  expect(typesafe.type!.browser).toBe(false);
  expect(catalogRequest(typesafe).url).toBe('https://api.typesafe.ai/v1/models');
  const [jev] = parseCatalog(typesafe, { models: [{ name: 'jev-latest', description: 'The latest Jev.', release_date: '2026-10-22T02:00:00+00:00' }] })!;
  expect(jev).toMatchObject({ id: 'jev-latest', output: ['decision'] });
  expect(parseCatalog(typesafe, { data: [{ id: 'jev-latest' }] })).toBeNull();
  expect(servesRole(connection('typesafe'), jev!, 'decide')).toBe(true);
  expect(servesRole(connection('typesafe'), jev!, 'embed')).toBe(false);
  const request = decideRequest(typesafe, connection('typesafe'), jev!, '비 오는 밤.', questions);
  expect(request).toMatchObject({ url: 'https://api.typesafe.ai/v1/systemone', method: 'POST' });
  expect(JSON.parse(request.body!)).toEqual({ model: 'jev-latest', state: '비 오는 밤.', questions });
  expect(decideAnswer(typesafe, jev!, { model: 'jev-1.14.0', answers: systemOneAnswers, usage: { input_tokens: 452, output_tokens: 96 } }, questions)).toEqual({
    answers: decided,
    usage: { inputTokens: 452, cachedInputTokens: null, cacheWriteInputTokens: null, outputTokens: 96, reasoningTokens: null },
    cost: null,
  });
  expect(decideAnswer(typesafe, jev!, { answers: { ...systemOneAnswers, tension: { type: 'refusal' } }, usage: {} }, questions)).toBeNull();
});

it('sends TypeSafe the long-context header only from a connection that turned it on', () => {
  const typesafe = resolveConnection(connection('typesafe')) as Route;
  const [jev] = parseCatalog(typesafe, { models: [{ name: 'jev-latest' }] })!;
  const header = (from: Connection) => decideRequest(typesafe, from, jev!, '비 오는 밤.', questions).headers['TypeSafe-Danger-Zone-Long-Context'];
  expect(header(connection('typesafe'))).toBeUndefined();
  expect(header({ ...connection('typesafe'), longContext: true })).toBe('true');
});

it('asks OpenRouter for the models that embed and decide beside those that write, lists as a decision model only one its decisions call serves, and takes the cost its answer reports', () => {
  const openRouter = resolveConnection(connection('openrouter')) as Route;
  expect(catalogRequest(openRouter).url).toBe('https://openrouter.ai/api/v1/models?output_modalities=text,embeddings,decisions');
  const listed = (id: string, endpoints: string[]) => ({ id, name: id, architecture: { input_modalities: ['text'], output_modalities: ['decisions'] }, pricing: { prompt: '0.000000042', completion: '0' }, endpoints });
  const [jev, extracts] = parseCatalog(openRouter, { data: [listed('typesafe/jev-1.14', ['/api/alpha/decisions']), listed('cloudflare/clairic', ['/api/alpha/extractions'])] })!;
  expect(jev!.output).toEqual(['decision']);
  expect(servesRole(connection('openrouter'), jev!, 'decide')).toBe(true);
  expect(fitsRole(extracts!, 'decide')).toBe(false);
  const request = decideRequest(openRouter, connection('openrouter'), jev!, '비 오는 밤.', questions);
  expect(request.url).toBe('https://openrouter.ai/api/alpha/decisions');
  expect(JSON.parse(request.body!)).toEqual({ model: 'typesafe/jev-1.14', state: '비 오는 밤.', questions });
  expect(decideAnswer(openRouter, jev!, { answers: systemOneAnswers, usage: { input_tokens: 476, output_tokens: 70, cost: 0.000019992 } }, questions)).toMatchObject({
    answers: decided,
    usage: { inputTokens: 476, outputTokens: 70 },
    cost: { unit: 'usd', amount: 0.000019992, source: 'reported' },
  });
});

it('refuses an answer that leaves a question out or answers it as another kind', () => {
  const { answers } = recorded.answer;
  expect(decideAnswer(google, model!, { answers: { ...answers, tension: undefined } }, questions)).toBeNull();
  expect(decideAnswer(google, model!, { answers: { ...answers, mira_present: answers.tam_mood } }, questions)).toBeNull();
  expect(decideAnswer(google, model!, { answers: { ...answers, tam_mood: { ...answers.tam_mood, choice: 'asleep' } } }, questions)).toBeNull();
  expect(decideAnswer(google, model!, { error: { code: 'invalid_request' } }, questions)).toBeNull();
});

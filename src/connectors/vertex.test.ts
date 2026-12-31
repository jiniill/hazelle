import type { ModelSettings } from './settings';
import { describe, expect, it } from 'vitest';
import { bareModel } from './chat-completions';
import { batchLane, catalogRequest, detect, embedAnswer, embedRequests, embedRoute, modelSettings, parseCatalog, resolveConnection, withCredential, type Route } from './registry';
import { prepareChat } from './preparation';
import { decodeStream } from './stream';
import type { Connection } from './types';
import { vertex } from './vertex';

const pem = (der: ArrayBuffer) => `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...new Uint8Array(der))).replace(/.{64}/g, '$&\n')}\n-----END PRIVATE KEY-----\n`;
const fromBase64url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));
const decoded = (part: string) => JSON.parse(new TextDecoder().decode(fromBase64url(part))) as Record<string, unknown>;

const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const key = {
  type: 'service_account',
  project_id: 'test-project',
  private_key_id: 'key-id',
  private_key: pem(await crypto.subtle.exportKey('pkcs8', pair.privateKey)),
  client_email: 'bot@test-project.iam.gserviceaccount.com',
  client_id: '1',
  token_uri: 'https://oauth2.googleapis.com/token',
};
const secret = JSON.stringify(key, null, 2);
const connection: Connection = { type: 'vertex', label: 'Vertex AI', baseUrl: null, protocol: null, accounts: [{ id: 'key', secret }], turns: null, starred: [] };

describe('Vertex AI', () => {
  it('signs an RS256 assertion with the key and trades it for an access token', async () => {
    const request = await vertex.exchange!.request(secret);
    expect(request).toMatchObject({ url: key.token_uri, method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    const form = new URLSearchParams(request.body!);
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
    const [header, claims, signature] = form.get('assertion')!.split('.') as [string, string, string];
    expect(decoded(header)).toEqual({ alg: 'RS256', typ: 'JWT', kid: 'key-id' });
    const { iat, exp, ...rest } = decoded(claims);
    expect(rest).toEqual({ iss: key.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform', aud: key.token_uri });
    expect(exp).toBe((iat as number) + 3600);
    expect(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', pair.publicKey, fromBase64url(signature), new TextEncoder().encode(`${header}.${claims}`))).toBe(true);

    const before = Date.now();
    expect(vertex.exchange!.parse({ access_token: 'token', expires_in: 3599, token_type: 'Bearer' })!.expiresAt).toBeGreaterThanOrEqual(before + 3_599_000);
    expect(vertex.exchange!.parse({ error: 'invalid_grant' })).toBeNull();
    await expect(vertex.exchange!.request(JSON.stringify({ ...key, private_key: '-----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY-----\n' }))).rejects.toThrow('unreadable-key');
  });

  it('joins separately typed values into a key, its project read from the email and its \\n letters made line breaks', async () => {
    const join = vertex.keyForm!.parts!.join;
    const typed = { project: '', email: key.client_email, key: key.private_key.replace(/\n/g, '\\n') };
    expect(join({ ...typed, key: '' })).toBe('');
    const joined = join(typed);
    expect(detect(joined)).toMatchObject({ kind: 'key', type: { id: 'vertex' } });
    expect(vertex.endpointFor!(joined)!.baseUrl).toContain('/projects/test-project/');
    const [header, claims, signature] = new URLSearchParams((await vertex.exchange!.request(joined)).body!).get('assertion')!.split('.') as [string, string, string];
    expect(decoded(header)).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', pair.publicKey, fromBase64url(signature), new TextEncoder().encode(`${header}.${claims}`))).toBe(true);
  });

  it('is found by its key and sends replies to the project the key names', () => {
    expect(detect(secret)).toMatchObject({ kind: 'key', type: { id: 'vertex' } });
    const route = resolveConnection(connection) as Route;
    expect(route.endpoint).toEqual({ baseUrl: 'https://aiplatform.googleapis.com/v1/projects/test-project/locations/global/publishers/google', protocol: 'gemini' });
    const model = parseCatalog(route, { publisherModels: [{ name: 'publishers/google/models/gemini-2.5-flash' }] })![0]!;
    const request = withCredential(route, prepareChat(route, { model, messages: [{ role: 'user', content: '안녕' }], settings: {} }).request, 'token');
    expect(request.url).toBe('https://aiplatform.googleapis.com/v1/projects/test-project/locations/global/publishers/google/models/gemini-2.5-flash:streamGenerateContent?alt=sse');
    expect(request.headers.authorization).toBe('Bearer token');
    expect(resolveConnection({ ...connection, accounts: [{ id: 'key', secret: '{"type": "service_account"}' }] })).toBeNull();
  });

  it('serves a connection at the location it names, the half-price lane at the global one alone', () => {
    const model = bareModel('gemini-3.8-flash');
    const at = (location?: string) => resolveConnection({ ...connection, ...(location && { location }) }) as Route | null;
    expect(at('us')!.endpoint.baseUrl).toBe('https://aiplatform.us.rep.googleapis.com/v1/projects/test-project/locations/us/publishers/google');
    expect(at('eu')!.endpoint.baseUrl).toBe('https://aiplatform.eu.rep.googleapis.com/v1/projects/test-project/locations/eu/publishers/google');
    expect(at('global')).toEqual(at());
    expect(at('us-central1')).toBeNull();
    expect(modelSettings(connection, model)!.discount).toBeNull();
    expect(modelSettings({ ...connection, location: 'us' }, model)!.discount).toBe(false);
    expect(prepareChat(at('us')!, { model, messages: [{ role: 'user', content: '안녕' }], settings: { discount: true } }).request.headers).not.toHaveProperty('x-vertex-ai-llm-shared-request-type');
    expect(prepareChat(at()!, { model, messages: [{ role: 'user', content: '안녕' }], settings: { discount: true } }).request.headers).toHaveProperty('x-vertex-ai-llm-shared-request-type', 'flex');
  });

  it('embeds one text a request through embedContent, the purpose of Gemini Embedding 2 written before the text', () => {
    const route = resolveConnection(connection) as Route;
    const model = parseCatalog(route, { publisherModels: [{ name: 'publishers/google/models/gemini-embedding-2' }] })![0]!;
    const url = 'https://aiplatform.googleapis.com/v1/projects/test-project/locations/global/publishers/google/models/gemini-embedding-2:embedContent';
    expect(embedRequests(embedRoute(connection, model)!, model, ['밤', '아침'], 'document').map(({ request, count }) => [request.url, JSON.parse(request.body!), count])).toEqual([
      [url, { content: { parts: [{ text: 'title: none | text: 밤' }] } }, 1],
      [url, { content: { parts: [{ text: 'title: none | text: 아침' }] } }, 1],
    ]);
    expect(embedAnswer(route, model, { embedding: { values: [0.1, 0.2] }, usageMetadata: { promptTokenCount: 3 } }, 1)).toEqual({
      vectors: [[0.1, 0.2]],
      usage: { inputTokens: 3, cachedInputTokens: null, cacheWriteInputTokens: null, outputTokens: 0, reasoningTokens: null },
      cost: null,
    });
    expect(embedAnswer(route, model, { embeddings: [{ values: [0.1, 0.2] }] }, 1)).toBeNull();
  });

  it('lists the publisher models outside the project, every entry by its last name segment and nothing more', () => {
    const route = resolveConnection(connection) as Route;
    expect(catalogRequest(route).url).toBe('https://aiplatform.googleapis.com/v1beta1/publishers/google/models?pageSize=300');
    const models = parseCatalog(route, { publisherModels: [{ name: 'publishers/google/models/gemini-3.5-flash', launchStage: 'GA' }, { name: 'publishers/google/models/gemini-2.5-flash-tts' }, { versionId: '001' }] });
    expect(models!.map(({ id, name, input, output, contextLength }) => [id, name, input, output, contextLength])).toEqual([
      ['gemini-3.5-flash', 'gemini-3.5-flash', null, null, null],
      ['gemini-2.5-flash-tts', 'gemini-2.5-flash-tts', null, null, null],
    ]);
    expect(parseCatalog(route, { models: [] })).toBeNull();
  });

  it('asks for Flex with both headers only on the discount lane, and halves only a reply Flex served', async () => {
    const route = resolveConnection(connection) as Route;
    const [model] = parseCatalog(route, { publisherModels: [{ name: 'publishers/google/models/gemini-3-flash-preview' }] })!;
    const asked = (settings: { discount?: true }) => withCredential(route, prepareChat(route, { model: model!, messages: [{ role: 'user', content: '안녕' }], settings }).request, 'token').headers;
    expect(asked({ discount: true })).toMatchObject({ 'x-vertex-ai-llm-request-type': 'shared', 'x-vertex-ai-llm-shared-request-type': 'flex', authorization: 'Bearer token' });
    expect(Object.keys(asked({})).filter((name) => name.startsWith('x-vertex-ai-'))).toEqual([]);

    const priced = { ...model!, price: { input: 2, output: 8, cacheRead: null, cacheWrite: null, tiers: [] } };
    const reply = (trafficType: string) =>
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '안녕' }], role: 'model' }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1_000_000, candidatesTokenCount: 1_000_000, trafficType } }), { headers: { 'content-type': 'application/json' } });
    const flex = await decodeStream(route, priced, reply('ON_DEMAND_FLEX'), new AbortController().signal, () => {});
    expect(flex).toMatchObject({ discount: 'tier', cost: { amount: (2 + 8) / 2 } });
    const standard = await decodeStream(route, priced, reply('ON_DEMAND'), new AbortController().signal, () => {});
    expect(standard.discount).toBeUndefined();
    expect(standard.cost).toMatchObject({ amount: 2 + 8 });
  });
});

describe('Vertex Deferred', () => {
  const route = resolveConnection(connection) as Route;
  const model = { ...bareModel('gemini-4-neon'), price: { input: 2, output: 10, cacheRead: 0.2, cacheWrite: null, tiers: [] } };
  const messages = [{ role: 'system', content: '간결하게' }, { role: 'user', content: '안녕' }, { role: 'assistant', content: '반가워' }, { role: 'user', content: '오늘은?' }] as const;
  const asked = { model, messages: [...messages], settings: { discount: 'deferred' as const } };
  const batches = batchLane(route, asked)!;
  if (batches.results) throw new Error('expected inline results');
  const url = 'https://aiplatform.googleapis.com/v1/projects/test-project/locations/global/interactions';
  const submit = (settings: ModelSettings) => batches.submit(route.endpoint, model, prepareChat(route, { ...asked, settings: { ...asked.settings, ...settings } }).request, 'call');

  it('requires a separate opt-in on global and never carries the Flex headers', () => {
    expect(batchLane(route, { ...asked, settings: { discount: true } })).toBeNull();
    expect(batchLane(resolveConnection({ ...connection, location: 'eu' }) as Route, asked)).toBeNull();
    expect(modelSettings(connection, model)?.deferred).toBe(true);
    expect(modelSettings({ ...connection, location: 'us' }, model)?.deferred).toBeUndefined();
    const sent = submit({ reasoning: { kind: 'level', level: 'low' }, maxOutput: 512, topP: 0.8, stop: ['END'] });
    expect(sent.url).toBe(url);
    expect(sent.headers).toEqual({ 'content-type': 'application/json' });
    expect(JSON.parse(sent.body!)).toEqual({
      model: model.id, background: true, store: true, service_tier: 'deferred', system_instruction: '간결하게',
      input: [
        { type: 'user_input', content: [{ type: 'text', text: '안녕' }] },
        { type: 'model_output', content: [{ type: 'text', text: '반가워' }] },
        { type: 'user_input', content: [{ type: 'text', text: '오늘은?' }] },
      ],
      generation_config: { thinking_level: 'low', thinking_summaries: 'auto', max_output_tokens: 512, top_p: 0.8, stop_sequences: ['END'] },
    });
    expect(() => submit({ topK: 5 })).toThrow('deferred-options');
    expect(() => submit({ extra: 'service_tier=standard' })).toThrow('deferred-options');
  });

  it('checks, cancels and reports asynchronous errors in the provider’s spelling', () => {
    expect(batches.submitted({ id: 'job', status: 'queued' })).toBe('job');
    expect(batches.check(route.endpoint, 'job')).toMatchObject({ method: 'GET', url: `${url}/job` });
    expect(batches.cancel(route.endpoint, 'job')).toMatchObject({ method: 'POST', url: `${url}/job/cancel` });
    expect(batches.ended({ status: 'queued' })).toBe(false);
    expect(batches.ended({ status: 'in_progress' })).toBe(false);
    expect(batches.ended({ status: 'unknown' })).toBeNull();
    expect(batches.answer({ status: 'cancelled' })).toEqual({ kind: 'canceled' });
    expect(batches.answer({ status: 'failed', errors: [{ message: 'invalid input' }] })).toEqual({ kind: 'failed', detail: 'invalid input' });
  });

  it('reads every new output and prices the reported tier including thought and cached tokens', async () => {
    const step = (text: string) => ({ type: 'model_output', content: [{ type: 'text', text }] });
    const result = {
      id: 'job', status: 'incomplete', service_tier: 'deferred',
      steps: [step('old'), { type: 'user_input' }, { type: 'thought', summary: [{ type: 'text', text: 'thinking' }] }, step('one'), step('two')],
      usage: { total_input_tokens: 100, total_cached_tokens: 50, total_output_tokens: 20, total_thought_tokens: 10 },
    };
    const read = async (tier: string) => {
      const answer = batches.answer({ ...result, service_tier: tier });
      if (answer?.kind !== 'reply') throw new Error('missing answer');
      const chunks: string[] = [];
      const outcome = await decodeStream(route, model, Response.json(answer.payload), new AbortController().signal, (phase, text) => chunks.push(phase + text), {}, true);
      return { outcome, chunks };
    };
    const { outcome, chunks } = await read('deferred');
    expect(chunks).toEqual(['reasoningthinking', 'textone', 'texttwo']);
    expect(outcome).toMatchObject({ state: 'cut', cut: 'length', discount: 'deferred', cost: { amount: 205 / 1_000_000 }, usage: { inputTokens: 100, cachedInputTokens: 50, outputTokens: 30, reasoningTokens: 10 } });
    expect((await read('standard')).outcome.discount).toBeUndefined();
  });
});

import { describe, expect, it } from 'vitest';
import documented from './fixtures/web-search.json';
import { bareModel } from './chat-completions';
import { ConnectorError, type ChatRequest, type Model, type Phase, type ToolDef } from './types';
import { parseCatalog, resolveConnection, searchesWeb, type Route } from './registry';
import { prepareChat } from './preparation';
import { decodeStream } from './stream';

const route = (type: string) => resolveConnection({ type, label: type, baseUrl: null, protocol: null, accounts: [{ id: 'key', secret: type === 'vertex' ? JSON.stringify({ type: 'service_account', project_id: 'p', client_email: 'a@p.iam.gserviceaccount.com', private_key: 'k', token_uri: 'https://oauth2.googleapis.com/token' }) : 'key' }], turns: null, starred: [] }) as Route;

const anthropic = route('anthropic');
const [opus, haiku, unlisted] = parseCatalog(anthropic, documented.anthropic.models)!.map((model) => ({ ...model, maxOutput: 1000 })) as [Model, Model, Model];
const plain = { ...bareModel('model'), maxOutput: 1000 };
const weather: ToolDef = { name: 'get_weather', description: '날씨', parameters: { type: 'object', properties: {} } };

const body = (on: Route, request: Omit<ChatRequest, 'messages' | 'settings'>) => JSON.parse(prepareChat(on, { messages: [{ role: 'user', content: '오늘 뉴스 알려 줘' }], settings: {}, ...request }).request.body!) as { tools?: unknown[] };
const refusal = (on: Route, request: Omit<ChatRequest, 'messages' | 'settings'>) => {
  try {
    body(on, request);
    return null;
  } catch (error) {
    return error instanceof ConnectorError ? error.code : 'threw';
  }
};

async function decode(on: Route, payload: unknown, media = 'application/json') {
  const parts: [Phase, string][] = [];
  const text = media === 'application/json' ? JSON.stringify(payload) : (payload as unknown[]).map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');
  const outcome = await decodeStream(on, plain, new Response(text, { headers: { 'content-type': media } }), new AbortController().signal, (phase, chunk) => parts.push([phase, chunk]));
  return { outcome, text: parts.filter(([phase]) => phase === 'text').map(([, chunk]) => chunk).join('') };
}

describe("the provider's own web search", () => {
  it('goes as each provider documents its tool, after the function tools', () => {
    expect(body(anthropic, { model: opus, webSearch: true }).tools).toEqual([{ type: 'web_search_20250305', name: 'web_search' }]);
    expect(body(anthropic, { model: opus, tools: [weather], webSearch: true }).tools).toEqual([{ name: 'get_weather', description: '날씨', input_schema: weather.parameters }, { type: 'web_search_20250305', name: 'web_search' }]);
    expect(body(route('google'), { model: plain, webSearch: true }).tools).toEqual([{ googleSearch: {} }]);
    expect(body(route('vertex'), { model: plain, webSearch: true }).tools).toEqual([{ googleSearch: {} }]);
    expect(body(route('openai'), { model: plain, tools: [weather], webSearch: true }).tools).toEqual([{ type: 'function', name: 'get_weather', description: '날씨', parameters: weather.parameters, strict: false }, { type: 'web_search' }]);
    expect(body(route('openrouter'), { model: plain, tools: [weather], webSearch: true }).tools).toEqual([{ type: 'function', function: weather }, { type: 'openrouter:web_search' }]);
    expect('tools' in body(anthropic, { model: opus })).toBe(false);
  });

  it('is known only where a catalog says, and a type without one searches for no model', () => {
    expect([opus, haiku, unlisted].map((model) => searchesWeb(anthropic, model))).toEqual([true, false, null]);
    expect(searchesWeb(route('google'), plain)).toBeNull();
    expect(searchesWeb(route('vertex'), plain)).toBeNull();
    expect(searchesWeb(route('openai'), plain)).toBeNull();
    expect([true, false, null].map((tools) => searchesWeb(route('openrouter'), { ...plain, tools }))).toEqual([true, null, null]);
    expect(['xai', 'vercel', 'perplexity', 'groq', 'mistral'].map((type) => searchesWeb(route(type), plain))).toEqual([false, false, false, false, false]);
  });

  it('is refused before sending where it cannot go, never sent without', () => {
    expect(refusal(route('xai'), { model: plain, webSearch: true })).toBe('web-search-unsupported');
    expect(refusal(anthropic, { model: haiku, webSearch: true })).toBe('web-search-unsupported');
    expect(refusal(anthropic, { model: unlisted, webSearch: true })).toBeNull();
    // Google takes its search and function tools in one request only by a preview this app does not speak.
    expect(refusal(route('google'), { model: plain, tools: [weather], webSearch: true })).toBe('web-search-with-tools');
    expect(refusal(route('vertex'), { model: plain, tools: [weather], webSearch: true })).toBe('web-search-with-tools');
    expect(refusal(route('google'), { model: plain, tools: [weather] })).toBeNull();
  });
});

describe('what a search leaves in a reply', () => {
  it("reads Anthropic's query, cited pages and billed searches from a stream and from a whole reply", async () => {
    const streamed = await decode(anthropic, documented.anthropic.stream, 'text/event-stream');
    expect(streamed.text).toBe("I'll check the current weather in New York City for you.Here's the current weather information for New York City: mostly sunny, 72°F.");
    expect(streamed.outcome).toMatchObject({ state: 'done', cut: null, finishReason: 'end_turn', calls: [] });
    expect(streamed.outcome.webSearch).toEqual({ queries: ['weather NYC today'], sources: [{ url: 'https://world-weather.info/forecast/usa/new_york/may-2025/', title: 'Weather in New York City in May 2025 (New York) - detailed Weather Forecast for a month' }], billed: 1 });
    const whole = await decode(anthropic, documented.anthropic.message);
    expect(whole.outcome.webSearch).toEqual({ queries: ['claude shannon birth date'], sources: [{ url: 'https://en.wikipedia.org/wiki/Claude_Shannon', title: 'Claude Shannon - Wikipedia' }], billed: 1 });
  });

  it("sends Anthropic's search blocks back whole with the client call that followed them", async () => {
    const [start, ...rest] = documented.anthropic.stream;
    const searching = rest.slice(0, 17);
    const { outcome } = await decode(anthropic, [
      start,
      ...searching,
      { type: 'content_block_start', index: 3, content_block: { type: 'tool_use', id: 'toolu_1', name: 'get_weather', input: {} } },
      { type: 'content_block_stop', index: 3 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 40, server_tool_use: { web_search_requests: 1 } } },
      { type: 'message_stop' },
    ], 'text/event-stream');
    const [call] = outcome.calls;
    const said = "I'll check the current weather in New York City for you.";
    const sent = JSON.parse(prepareChat(anthropic, {
      model: opus,
      messages: [{ role: 'user', content: '뉴욕 날씨' }, { role: 'assistant', content: said, calls: [call!] }, { role: 'user', content: '', results: [{ id: 'toolu_1', name: 'get_weather', text: '맑음' }] }],
      settings: {},
      tools: [weather],
      webSearch: true,
    }).request.body!) as { messages: { content: unknown }[] };
    const result = documented.anthropic.stream[16] as { content_block: unknown };
    expect(sent.messages[1]!.content).toEqual([
      { type: 'text', text: said },
      { type: 'server_tool_use', id: 'srvtoolu_014hJH82Qum7Td6UV8gDXThB', name: 'web_search', input: { query: 'weather NYC today' } },
      result.content_block,
      { type: 'tool_use', id: 'toolu_1', name: 'get_weather', input: {} },
    ]);
    expect(sent.messages[2]!.content).toEqual([{ type: 'tool_result', tool_use_id: 'toolu_1', content: '맑음' }]);
  });

  it("reads a turn Anthropic's own tool loop paused as cut, not as a reply that ended", async () => {
    const { outcome } = await decode(anthropic, { ...documented.anthropic.message, stop_reason: 'pause_turn' });
    expect(outcome).toMatchObject({ state: 'cut', cut: 'length', finishReason: 'pause_turn' });
  });

  it("reads Google's grounding from a whole reply and from a stream, each query and page once", async () => {
    const found = { queries: ['UEFA Euro 2024 winner', 'who won euro 2024'], sources: [{ url: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/aljazeera', title: 'aljazeera.com' }, { url: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/uefa', title: 'uefa.com' }] };
    for (const type of ['google', 'vertex']) {
      expect((await decode(route(type), documented.gemini.response)).outcome.webSearch).toEqual(found);
      expect((await decode(route(type), [documented.gemini.response, documented.gemini.response], 'text/event-stream')).outcome.webSearch).toEqual(found);
    }
  });

  it("reads OpenAI's search calls and URL citations from a whole reply and from a stream", async () => {
    const source = { url: 'https://example.com/ai-news', title: 'AI news of the day' };
    const whole = await decode(route('openai'), documented.responses.response);
    expect(whole.outcome.webSearch).toEqual({ queries: ['latest news about AI'], sources: [source] });
    const streamed = await decode(route('openai'), documented.responses.events, 'text/event-stream');
    expect(streamed.text).toBe('On March 6, 2025, several news...');
    expect(streamed.outcome).toMatchObject({ state: 'done', calls: [] });
    expect(streamed.outcome.webSearch).toEqual({ queries: ['latest news about AI', 'AI news today'], sources: [source] });
  });

  it("reads OpenRouter's citations and counted searchesWeb, whose charge is in the cost it reports", async () => {
    const { completion } = documented.openrouter;
    const source = { url: 'https://www.example.com/web-search-result', title: 'Title of the web search result' };
    const whole = await decode(route('openrouter'), completion);
    expect(whole.outcome.webSearch).toEqual({ queries: [], sources: [source], billed: 2 });
    expect(whole.outcome.cost).toEqual({ unit: 'usd', amount: 0.0214, source: 'reported' });
    const { message, finish_reason } = completion.choices[0]!;
    const streamed = await decode(route('openrouter'), [
      { id: completion.id, choices: [{ index: 0, delta: { role: 'assistant', content: message.content } }] },
      { id: completion.id, choices: [{ index: 0, delta: { annotations: message.annotations }, finish_reason }] },
      { id: completion.id, choices: [], usage: completion.usage },
      '[DONE]',
    ], 'text/event-stream');
    expect(streamed.outcome.webSearch).toEqual({ queries: [], sources: [source], billed: 2 });
  });

  it('says nothing of a search for a reply that made none', async () => {
    const { outcome } = await decode(anthropic, { type: 'message', id: 'msg_1', content: [{ type: 'text', text: '안녕' }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 2, server_tool_use: { web_search_requests: 0 } } });
    expect('webSearch' in outcome).toBe(false);
  });
});

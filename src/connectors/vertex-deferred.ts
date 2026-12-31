import { isRecord } from '../record';
import { sseData } from './sse';
import { streamError } from './errors';
import { ConnectorError, type Batches, type Endpoint } from './types';
import { jsonObject, list } from './values';

const interactions = ({ baseUrl }: Endpoint) => baseUrl.replace(/\/publishers\/google$/, '/interactions');
const read: Batches['check'] = (endpoint, id) => ({ url: `${interactions(endpoint)}/${encodeURIComponent(id)}`, method: 'GET', headers: {}, body: null });

function unsupported(): never {
  throw new ConnectorError('deferred-options');
}

// Wiring and extra parameters still speak generateContent. Never silently discard an override during conversion.
function fields(value: unknown, names: string[]) {
  if (!isRecord(value) || Object.keys(value).some((key) => !names.includes(key))) unsupported();
  return value;
}

function part(value: unknown) {
  if (isRecord(value) && typeof value.text === 'string') {
    fields(value, ['text']);
    return { type: 'text', text: value.text };
  }
  const raw = fields(value, ['inlineData', 'mediaResolution']);
  const { data, mimeType } = fields(raw.inlineData, ['data', 'mimeType']);
  if (typeof data !== 'string' || typeof mimeType !== 'string') unsupported();
  const type = mimeType === 'application/pdf' ? 'document' : 'image';
  if (type === 'image' && !mimeType.startsWith('image/')) unsupported();
  // Interactions documents have no resolution field. Only the PDF packer's fixed low setting may be omitted.
  if (raw.mediaResolution !== undefined && (type !== 'document' || fields(raw.mediaResolution, ['level']).level !== 'MEDIA_RESOLUTION_LOW')) unsupported();
  return { type, mime_type: mimeType, data };
}

function generation(value: unknown) {
  const config = fields(value, ['maxOutputTokens', 'temperature', 'topP', 'seed', 'stopSequences', 'thinkingConfig']);
  const thinking = fields(config.thinkingConfig ?? {}, ['thinkingLevel', 'includeThoughts', 'thinkingBudget']);
  if (thinking.thinkingBudget !== undefined && thinking.thinkingBudget !== -1) throw new ConnectorError('deferred-thinking');
  return {
    max_output_tokens: config.maxOutputTokens,
    temperature: config.temperature,
    top_p: config.topP,
    seed: config.seed,
    stop_sequences: config.stopSequences,
    thinking_level: thinking.thinkingLevel,
    thinking_summaries: thinking.includeThoughts ? 'auto' : 'none',
  };
}

function inputStep(value: unknown) {
  const { role, parts } = fields(value, ['role', 'parts']);
  if ((role !== 'user' && role !== 'model') || !Array.isArray(parts)) unsupported();
  return { type: role === 'user' ? 'user_input' : 'model_output', content: parts.map(part) };
}

function output(steps: unknown[]) {
  // GET echoes the entire conversation, including old model_output steps. A reply can span several new ones.
  const last = steps.findLastIndex((step) => isRecord(step) && step.type === 'user_input');
  if (last < 0) return null;
  const parts: { text: string; thought?: true }[] = [];
  for (const step of steps.slice(last + 1)) {
    if (!isRecord(step)) return null;
    const thought = step.type === 'thought';
    if (!thought && step.type !== 'model_output') return null;
    for (const item of list(thought ? step.summary : step.content)) {
      if (!isRecord(item) || item.type !== 'text' || typeof item.text !== 'string') return null;
      parts.push({ text: item.text, ...(thought && { thought: true as const }) });
    }
  }
  return parts;
}

export const deferred: Batches = {
  submit(endpoint, model, request) {
    const body = fields(jsonObject(request.body!), ['systemInstruction', 'contents', 'generationConfig']);
    const input = list(body.contents).map(inputStep);
    if (input.at(-1)?.type !== 'user_input') throw new ConnectorError('deferred-last-user');
    const system = body.systemInstruction === undefined ? undefined : fields(body.systemInstruction, ['parts']);
    const system_instruction = system && list(system.parts).map((item) => {
      const { text } = fields(item, ['text']);
      return typeof text === 'string' ? text : unsupported();
    }).join('\n\n');
    return {
      url: interactions(endpoint),
      method: 'POST',
      headers: request.headers,
      body: JSON.stringify({ model: model.id, service_tier: 'deferred', background: true, store: true, system_instruction, input, generation_config: generation(body.generationConfig ?? {}) }),
    };
  },
  submitted: (payload) => isRecord(payload) && typeof payload.id === 'string' && payload.id ? payload.id : null,
  check: read,
  ended(payload) {
    if (!isRecord(payload)) return null;
    switch (payload.status) {
      case 'queued':
      case 'in_progress':
        return false;
      case 'completed':
      case 'incomplete':
      case 'requires_continuation':
      case 'cancelled':
      case 'failed':
        return true;
      default:
        return null;
    }
  },
  results: null,
  answer(data: unknown) {
    if (!isRecord(data)) return null;
    if (data.status === 'cancelled') return { kind: 'canceled' };
    if (data.status === 'failed') return { kind: 'failed', detail: streamError(list(data.errors)[0] ?? data.error ?? data.status) };
    if (data.status !== 'completed' && data.status !== 'incomplete' && data.status !== 'requires_continuation') return null;
    const parts = output(list(data.steps));
    if (!parts) return null;
    return { kind: 'reply', payload: completed(data, parts) };
  },
  running: (data) => isRecord(data) && data.status === 'in_progress',
  events,
  cancel: (endpoint, id) => ({ url: `${read(endpoint, id).url}/cancel`, method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }),
};

function completed(data: Record<string, unknown>, parts: unknown[], tier = data.service_tier) {
  const usage = isRecord(data.usage) ? data.usage : {};
  return {
    responseId: data.id,
    candidates: [{ content: { parts }, finishReason: data.status === 'completed' ? 'STOP' : 'MAX_TOKENS' }],
    usageMetadata: {
      trafficType: tier,
      promptTokenCount: usage.total_input_tokens,
      cachedContentTokenCount: usage.total_cached_tokens,
      candidatesTokenCount: usage.total_output_tokens,
      thoughtsTokenCount: usage.total_thought_tokens,
    },
  };
}

// Keep one Gemini decoder across attachments. A missing terminal hands the same interaction back to polling.
async function* events(endpoint: Endpoint, batch: string, open: (request: ReturnType<typeof read>) => Promise<Response | null>) {
  const request = read(endpoint, batch);
  const seen = new Set<string>();
  let cursor: string | null = null;
  let tier: unknown;
  let resumable = true;
  for (let attempt = 0; attempt < 2; attempt++) {
    const after = cursor ? '&last_event_id=' + encodeURIComponent(cursor) : '';
    const response = await open({ ...request, url: request.url + '?stream=true' + after });
    if (!response) return;
    try {
      for await (const data of sseData(response)) {
        const event = jsonObject(data);
        if (!event) break;
        const interaction = isRecord(event.interaction) ? event.interaction : null;
        if (interaction?.id && interaction.id !== batch) return;
        tier = interaction?.service_tier ?? tier;
        if (event.event_type === 'interaction.completed') {
          if (interaction && isRecord(interaction.usage) && (interaction.status === 'completed' || interaction.status === 'incomplete' || interaction.status === 'requires_continuation')) {
            yield completed(interaction, [], tier);
          }
          return;
        }
        if (event.event_type === 'error' || event.event_type === 'interaction.failed' || event.event_type === 'interaction.cancelled') return;
        if (typeof event.event_id === 'string' && event.event_id) {
          if (seen.has(event.event_id)) continue;
          cursor = event.event_id;
          seen.add(cursor);
          resumable = true;
        }
        if (event.event_type !== 'step.delta' || !isRecord(event.delta)) continue;
        const delta = event.delta;
        const thought = delta.type === 'thought_summary';
        const text = thought && isRecord(delta.content) ? delta.content.text : delta.type === 'text' ? delta.text : null;
        if (typeof text !== 'string' || !text) continue;
        if (!event.event_id) resumable = false;
        yield { candidates: [{ content: { parts: [{ text, thought }] } }] };
      }
    } catch {
      // A dropped GET leaves the generation running at Google.
    }
    if (!resumable) return;
  }
}

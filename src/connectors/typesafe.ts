import { bareModel, inputUsage } from './chat-completions';
import { decisionsOf } from './decide';
import type { ConnectionType, Decides, Endpoint } from './types';
import { count } from './values';
import { isRecord } from '../record';

// TypeSafe's System One call, which OpenRouter's decisions endpoint serves in the same words (api.typesafe.ai/openapi.json
// and openrouter.ai/openapi.json, 2026-11-29): the input goes as state, a noul's criteria as they are asked, and the
// usage counts the tokens the answers took too.
export const systemOne = (url: (endpoint: Endpoint) => string): Decides => ({
  request: (endpoint, model, input, questions) => ({
    url: url(endpoint),
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: model.id, state: input, questions }),
  }),
  parse(payload, questions) {
    const answers = isRecord(payload) ? decisionsOf(payload.answers, questions) : null;
    if (!isRecord(payload) || !answers) return null;
    const usage = isRecord(payload.usage) ? payload.usage : {};
    return { answers, usage: { ...inputUsage(count(usage.input_tokens)), outputTokens: count(usage.output_tokens) }, raw: usage };
  },
});

// Its API is the System One call alone (the same OpenAPI), so every model it lists decides; the list tells nothing
// else of one. A request reads 64k tokens, 262k with the long-context header, which its documentation advises against
// sending by default (slower, less accurate). Its preflight refuses a browser's origin, and models.dev lists no price
// for it.
export const typesafe: ConnectionType = {
  browser: false,
  id: 'typesafe',
  label: 'TypeSafe AI',
  group: 'maker',
  description: '플러그인이 쓰는 판단 모델 Jev예요.',
  keyPage: 'https://console.typesafe.ai/keys',
  endpoint: { baseUrl: 'https://api.typesafe.ai/v1', protocol: 'chat-completions' },
  detect: { key: null, host: 'api.typesafe.ai' },
  longContext: {
    label: '긴 입력 허용',
    help: '요청 하나에 넣을 수 있는 입력을 64k에서 262k 토큰으로 늘려요. 느려지고 덜 정확해질 수 있어서 TypeSafe는 필요할 때만 켜라고 안내해요.',
    headers: { 'TypeSafe-Danger-Zone-Long-Context': 'true' },
  },
  parseModels: (payload) =>
    isRecord(payload) && Array.isArray(payload.models)
      ? payload.models.flatMap((raw) => (isRecord(raw) && typeof raw.name === 'string' && raw.name ? [{ ...bareModel(raw.name), output: ['decision' as const] }] : []))
      : null,
  embeds: null,
  decides: systemOne((endpoint) => `${endpoint.baseUrl}/systemone`),
};

import { bareModel, chatCompletions, listedSettings } from './chat-completions';
import { effortLevels, type ReasoningTakes } from './settings';
import { statedPrice } from './pricing';
import { systemOne } from './typesafe';
import type { ConnectionType, Host, Meter, MeterReset, Model } from './types';
import { amount, count, list, modalities, modelEntries, perMillion } from './values';
import { isRecord } from '../record';
import { HOSTED } from '../contracts/installation';

const APP = 'Hazelle';

// mandatory: reasoning cannot be turned off. supports_max_tokens: a token budget can be asked for.
function reasoningTakes(raw: Record<string, unknown>): ReasoningTakes {
  const efforts = effortLevels(raw.supported_efforts);
  return {
    off: raw.mandatory === true ? false : raw.mandatory === false || efforts?.none ? true : null,
    levels: efforts?.levels ?? null,
    budget: typeof raw.supports_max_tokens === 'boolean' ? raw.supports_max_tokens && { min: null, max: null } : null,
    adaptive: null,
  };
}

const RESETS: Partial<Record<string, MeterReset>> = { daily: 'daily', weekly: 'weekly', monthly: 'monthly' };

// GET /key describes the key, not the account: the account's credits need a management key, which
// cannot call models, so they are not read. Days and months are UTC ones.
function meters(payload: unknown): Meter[] | null {
  if (!isRecord(payload) || !isRecord(payload.data)) return null;
  const { data } = payload;
  const found: Meter[] = [];
  const limit = amount(data.limit);
  const remaining = amount(data.limit_remaining);
  if (limit !== null && remaining !== null) {
    const resets = typeof data.limit_reset === 'string' ? (RESETS[data.limit_reset] ?? null) : null;
    found.push({ kind: 'left', label: '이 키 한도', unit: 'usd', amount: remaining, limit, resets });
  }
  for (const [field, label] of [['usage_monthly', '이번 달 사용 금액'], ['usage', '총 사용 금액']] as const) {
    const spent = amount(data[field]);
    if (spent !== null) found.push({ kind: 'spent', label, unit: 'usd', amount: spent });
  }
  const free = isRecord(data.free_model_daily_requests) ? data.free_model_daily_requests : {};
  const freeLeft = count(free.remaining);
  const freeLimit = count(free.limit);
  if (freeLeft !== null && freeLimit !== null) found.push({ kind: 'left', label: '무료 모델 요청', unit: 'requests', amount: freeLeft, limit: freeLimit, resets: 'daily', free: true });
  return found;
}

const DECISIONS = '/api/alpha/decisions';

// Names read "Anthropic: Claude Opus 5.5"; the id already carries the maker, so the prefix is dropped. A model whose
// output is decisions decides only where its endpoints list the decisions call: one that lists extractions alone
// fills fields, which nothing here asks for.
export function openRouterModels(payload: unknown): Model[] | null {
  return (
    modelEntries(payload)?.map((raw) => {
      const architecture = isRecord(raw.architecture) ? raw.architecture : {};
      const topProvider = isRecord(raw.top_provider) ? raw.top_provider : {};
      const parameters = Array.isArray(raw.supported_parameters) ? raw.supported_parameters : null;
      // A router's price is "-1": it depends on the model picked, so it is left unpriced.
      const pricing = isRecord(raw.pricing) ? raw.pricing : {};
      const name = typeof raw.name === 'string' && raw.name ? raw.name.replace(/^[^:]+:\s+(?=\S)/, '') : raw.id;
      return {
        ...bareModel(raw.id),
        name,
        input: modalities(architecture.input_modalities),
        output: modalities(architecture.output_modalities)?.filter((each) => each !== 'decision' || list(raw.endpoints).includes(DECISIONS)) ?? null,
        contextLength: count(raw.context_length),
        maxOutput: count(topProvider.max_completion_tokens),
        reasoning: parameters ? parameters.includes('reasoning') : null,
        tools: parameters ? parameters.includes('tools') : null,
        takes: { settings: parameters && listedSettings(parameters), reasoning: isRecord(raw.reasoning) ? reasoningTakes(raw.reasoning) : null },
        price: statedPrice(perMillion(pricing.prompt), perMillion(pricing.completion), perMillion(pricing.input_cache_read), perMillion(pricing.input_cache_write)),
      };
    }) ?? null
  );
}

// A tier row (service_tier flex or priority) is not a host of its own: the request's service_tier opts into it, so a
// flex row marks the host its tag extends.
export function openRouterHosts(payload: unknown): Host[] | null {
  if (!isRecord(payload) || !isRecord(payload.data) || !Array.isArray(payload.data.endpoints)) return null;
  const rows = payload.data.endpoints.filter(isRecord).filter((row) => typeof row.tag === 'string');
  const flex = rows.filter((row) => row.service_tier === 'flex').map((row) => row.tag as string);
  return rows
    .filter((row) => typeof row.service_tier !== 'string')
    .map((row) => {
      const id = row.tag as string;
      const pricing = isRecord(row.pricing) ? row.pricing : {};
      return {
        id,
        name: typeof row.provider_name === 'string' ? row.provider_name : id,
        price: statedPrice(perMillion(pricing.prompt), perMillion(pricing.completion), perMillion(pricing.input_cache_read), perMillion(pricing.input_cache_write)) ?? null,
        discount: flex.some((tag) => tag.startsWith(`${id}/`)),
      };
    });
}

export const openRouter: ConnectionType = {
  browser: {},
  id: 'openrouter',
  label: 'OpenRouter',
  group: 'gateway',
  major: true,
  description: '여러 회사의 모델을 키 하나로 써요.',
  keyPage: 'https://openrouter.ai/settings/keys',
  endpoint: { baseUrl: 'https://openrouter.ai/api/v1', protocol: 'chat-completions' },
  detect: { key: /^sk-or-/, host: 'openrouter.ai' },

  // Asked for no output, the list holds the models that write text alone (openrouter.ai/openapi.json, 2026-11-29).
  listModels: (endpoint) => ({ url: `${endpoint.baseUrl}/models?output_modalities=text,embeddings,decisions`, method: 'GET', headers: {}, body: null }),
  parseModels: openRouterModels,

  // The code runs out 10 minutes after the page hands it over.
  grant: {
    site: 'openrouter.ai',
    page: (challenge, state, back) => `https://openrouter.ai/auth?${new URLSearchParams({ callback_url: back, code_challenge: challenge, code_challenge_method: 'S256', state, key_label: APP })}`,
    exchange: (code, verifier) => ({ url: 'https://openrouter.ai/api/v1/auth/keys', method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }) }),
    parse: (payload) => (isRecord(payload) && typeof payload.key === 'string' && payload.key ? payload.key : null),
  },

  // App attribution (openrouter.ai/docs/app-attribution): the address is the app's identity there, so a self-host
  // names hazelle.app too and never its own.
  headers: (secret) => ({ ...chatCompletions.authHeaders(secret), 'HTTP-Referer': HOSTED, 'X-OpenRouter-Title': APP, 'X-OpenRouter-Categories': 'roleplay' }),

  reasoningBudget: (tokens) => ({ reasoning: { max_tokens: tokens } }),

  // Models that cache by cache points read it; the provider is left to say whether the others ignore it.
  cachePoints: () => ({ mark: { kind: 'part' }, accepted: null }),

  // OpenRouter reports what the call cost, in US dollars, with the final usage.
  cost: ({ facts }) => (typeof facts.rawUsage.cost === 'number' && Number.isFinite(facts.rawUsage.cost) ? { unit: 'usd', amount: facts.rawUsage.cost, source: 'reported' } : null),

  // service_tier flex goes to a flex row of a provider the account allows, the picked host's when there is one, which
  // is refused where that host has none; the reply names the tier that served it, and its cost is the one reported.
  // Asked of a model whose flex row was out of reach, it was served at the standard tier (live, 2026-11-13).
  discount: {
    lane: 'tier',
    fields: { service_tier: 'flex' },
    served: 'flex',
    busy: () => false,
    accepted: null,
    rates: { input: 0.5, output: 0.5, cacheRead: 0.5, cacheWrite: 0.5 },
  },

  // Without allow_fallbacks the router sends a call the picked host cannot take to another.
  hosts: {
    request: (model) => ({ url: `https://openrouter.ai/api/v1/models/${model}/endpoints`, method: 'GET', headers: {}, body: null }),
    parse: openRouterHosts,
    fields: (host) => ({ provider: { order: [host], allow_fallbacks: false } }),
  },

  // The web search server tool (openrouter.ai/docs/guides/features/server-tools/web-search, 2026-11-29), which goes
  // with the request's own tools: the gateway runs the search with the model's provider's own where it has one, Exa
  // otherwise, and its charge is in the cost the reply reports. The model calls it as a tool, so it is known to work
  // only where the catalog lists tools.
  webSearch: {
    tool: { type: 'openrouter:web_search' },
    accepted: ({ tools }) => tools || null,
    withTools: true,
    billed: (raw) => count(isRecord(raw.server_tool_use_details) ? raw.server_tool_use_details.web_search_requests : null),
  },

  // In alpha, outside /api/v1; its usage reports the cost as a reply's does.
  decides: systemOne(() => `https://openrouter.ai${DECISIONS}`),

  meters: [{
    request: (secret) => ({ url: 'https://openrouter.ai/api/v1/key', method: 'GET', headers: { authorization: `Bearer ${secret}` }, body: null }),
    parse: meters,
  }],
  usagePage: 'https://openrouter.ai/activity',
};

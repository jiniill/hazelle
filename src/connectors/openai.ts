import { KEY_PAGES } from './key-pages';
import type { ConnectionType } from './types';

export const openai: ConnectionType = {
  browser: {},
  id: 'openai',
  label: 'OpenAI',
  group: 'maker',
  major: true,
  description: 'OpenAI API로 GPT를 써요.',
  keyPage: KEY_PAGES.openai,
  // Not chat completions: there GPT-5.6 refuses function tools while reasoning is on (live, 2026-10-29).
  endpoint: { baseUrl: 'https://api.openai.com/v1', protocol: 'responses' },
  detect: { key: /^sk-proj-/, host: 'api.openai.com' },
  // Flex halves all rates, including cache. Model eligibility stays unknown; price only the reported tier.
  // Capacity and account limits both use 429; distinguish their codes (OpenAI flex/pricing guides, 2026-10-12).
  // Unverified against a live refusal.
  discount: {
    lane: 'tier',
    fields: { service_tier: 'flex' },
    served: 'flex',
    busy: (status, code) => status === 429 && code !== 'rate_limit_exceeded' && code !== 'insufficient_quota',
    accepted: null,
    rates: { input: 0.5, output: 0.5, cacheRead: 0.5, cacheWrite: 0.5 },
  },
  // The Responses API's web search tool (developers.openai.com/api/docs/guides/tools-web-search, 2026-11-29), which goes
  // with function tools. The model list says nothing of which models take it, and a reply names no charge for it.
  webSearch: { tool: { type: 'web_search' }, accepted: () => null, withTools: true },
};

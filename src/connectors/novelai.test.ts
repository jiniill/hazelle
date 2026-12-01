import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { novelai } from './novelai';
import { detect, modelSettings, resolveConnection, resolveModel } from './registry';
import { ConnectorError, type Connection, type Model, type PictureRequest } from './types';

const connection: Connection = { type: 'novelai', label: 'NovelAI', baseUrl: null, protocol: null, accounts: [{ id: 'key', secret: 'pst-key' }], turns: null, starred: [] };
const [v5, medium, , v45] = novelai.models!;

const picture = (model: Model): PictureRequest => ({
  model,
  prompt: '2girls, classroom',
  negative: 'lowres',
  characters: [
    { prompt: 'girl, red hair', negative: 'hat', center: { x: 0.2468, y: 0.5 } },
    { prompt: 'girl, black hair', negative: '', center: { x: 0.81, y: 0.33 } },
  ],
  width: 832,
  height: 1216,
  seed: 42,
  steps: null,
  scale: null,
  rescale: null,
  sampler: null,
});
const sent = (model: Model) => JSON.parse(novelai.draws!.request(picture(model)).body!) as { model: string; parameters: Record<string, unknown> };

describe('NovelAI', () => {
  it('is a type that only draws: its fixed list needs no fetch, and no chat request is built for it', () => {
    const resolved = resolveConnection(connection)!;
    expect(resolved).toMatchObject({ codec: null, models: novelai.models });
    expect(() => resolveModel(resolved, v5!)).toThrow(new ConnectorError('image-only'));
    expect(modelSettings(connection, v5!)).toBeNull();
    expect(detect('pst-abc123')).toMatchObject({ kind: 'key', type: novelai });
  });

  it('sends V5 the multi-character caption with free centers and no SMEA keys', () => {
    const request = novelai.draws!.request(picture(v5!));
    expect(request).toMatchObject({ url: 'https://image.novelai.net/ai/generate-image', method: 'POST' });
    const { model, parameters } = sent(v5!);
    expect(model).toBe('nai-diffusion-5-full');
    expect(parameters).toMatchObject({ params_version: 4, scale: 7, steps: 28, n_samples: 1, seed: 42, width: 832, height: 1216, uc: 'lowres' });
    expect(parameters).not.toHaveProperty('sm');
    expect(parameters.v4_prompt).toEqual({
      caption: {
        base_caption: '2girls, classroom',
        char_captions: [
          { char_caption: 'girl, red hair', centers: [{ x: 0.247, y: 0.5 }] },
          { char_caption: 'girl, black hair', centers: [{ x: 0.81, y: 0.33 }] },
        ],
      },
      use_coords: true,
      use_order: true,
    });
    expect(parameters.v4_negative_prompt).toEqual({
      caption: {
        base_caption: 'lowres',
        char_captions: [
          { char_caption: 'hat', centers: [{ x: 0.247, y: 0.5 }] },
          { char_caption: '', centers: [{ x: 0.81, y: 0.33 }] },
        ],
      },
    });
  });

  it('sends V4.5 its own body, its centers on the 5×5 grid, and refuses more characters than it takes', () => {
    const { model, parameters } = sent(v45!);
    expect(model).toBe('nai-diffusion-4-5-full');
    expect(parameters).toMatchObject({ params_version: 3, scale: 5, steps: 28, sm: false, sm_dyn: false });
    expect((parameters.v4_prompt as { caption: { char_captions: { centers: unknown }[] } }).caption.char_captions.map(({ centers }) => centers)).toEqual([[{ x: 0.3, y: 0.5 }], [{ x: 0.9, y: 0.3 }]]);
    const crowd = { ...picture(v45!), characters: Array.from({ length: 7 }, () => picture(v45!).characters[0]!) };
    expect(() => novelai.draws!.request(crowd)).toThrow(new ConnectorError('too-many-characters'));
  });

  it("leaves unplaced figures to the model, with use_coords off and the middle as each one's center", () => {
    const { v4_prompt, v4_negative_prompt } = JSON.parse(novelai.draws!.request({ ...picture(v5!), unplaced: true }).body!).parameters as Record<string, { use_coords?: boolean; caption: { char_captions: { char_caption: string; centers: unknown }[] } }>;
    expect(v4_prompt!.use_coords).toBe(false);
    expect(v4_prompt!.caption.char_captions).toEqual([{ char_caption: 'girl, red hair', centers: [{ x: 0.5, y: 0.5 }] }, { char_caption: 'girl, black hair', centers: [{ x: 0.5, y: 0.5 }] }]);
    expect(v4_negative_prompt!.caption.char_captions.map(({ char_caption }) => char_caption)).toEqual(['hat', '']);
  });

  it("sends a request's options over its own values, and refuses one the request's other fields set", () => {
    const optioned = { ...picture(v45!), options: { noise_schedule: 'exponential', skip_cfg_above_sigma: 19 } };
    expect(JSON.parse(novelai.draws!.request(optioned).body!).parameters).toMatchObject({ noise_schedule: 'exponential', skip_cfg_above_sigma: 19, dynamic_thresholding: false, steps: 28 });
    expect(sent(v45!).parameters).toMatchObject({ noise_schedule: 'karras' });
    for (const name of ['steps', 'n_samples', 'v4_prompt', 'uc']) expect(() => novelai.draws!.request({ ...picture(v45!), options: { [name]: 2 } })).toThrow(new ConnectorError('owned-option'));
  });

  it('reads the PNG out of the ZIP it answers, and no picture out of anything else', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const zipped = zipSync({ 'image_0.png': png });
    expect(await novelai.draws!.parse(new Uint8Array(zipped), 'application/x-zip-compressed')).toEqual({ bytes: png, type: 'image/png' });
    expect(await novelai.draws!.parse(strToU8('{"statusCode":402,"message":"Not enough Anlas"}'), 'application/json')).toBeNull();
  });

  it("sends a picture's own steps, guidance, rescale and sampler, and refuses a sampler it does not know", () => {
    const own = { ...picture(v45!), steps: 23, scale: 6.5, rescale: 0.2, sampler: 'k_dpmpp_2m' };
    expect(JSON.parse(novelai.draws!.request(own).body!).parameters).toMatchObject({ steps: 23, scale: 6.5, cfg_rescale: 0.2, sampler: 'k_dpmpp_2m' });
    expect(sent(v45!).parameters).toMatchObject({ steps: 28, scale: 5, cfg_rescale: 0, sampler: 'k_euler_ancestral' });
    expect(() => novelai.draws!.request({ ...own, sampler: 'ddim' })).toThrow(new ConnectorError('unknown-sampler'));
  });

  it('draws Effort Medium as a model of its own with its fixed steps, sampler and rescale whatever is asked, at the guidance and negative asked', () => {
    const { fits, request, free } = novelai.draws!;
    const asked = { ...picture(medium!), steps: 40, scale: 5, rescale: 0.5, sampler: 'k_euler' };
    const fitted = fits!(asked);
    expect(fitted).toEqual({ ...asked, steps: 14, rescale: 0, sampler: 'k_euler_ancestral' });
    const { model, parameters } = JSON.parse(request(fitted).body!) as { model: string; parameters: Record<string, unknown> };
    expect(model).toBe('nai-diffusion-5-full-medium');
    expect(parameters).toMatchObject({ params_version: 4, steps: 14, scale: 5, cfg_rescale: 0, sampler: 'k_euler_ancestral', uc: 'lowres' });
    expect(free!.costs({ tier: 3, active: true, usage: { percent: 12, isNegative: false } }, fitted)).toBeNull();
    expect(fits!({ ...picture(v5!), steps: 40 })).toMatchObject({ steps: 40, sampler: null });
  });

  it('tells how many characters each model places', () => {
    const { mostCharacters } = novelai.draws!;
    expect([v5!, medium!, v45!].map(mostCharacters)).toEqual([32, 32, 6]);
    expect(mostCharacters({ ...v5!, id: 'nai-diffusion-9' })).toBeNull();
  });

  it('calls a picture free only on Opus, inside the free size, and for V5 only while its allowance lasts, naming what costs', () => {
    const { costs } = novelai.draws!.free!;
    const opus = { tier: 3, active: true, usage: { percent: 12, isNegative: false } };
    expect(costs(opus, picture(v5!))).toBeNull();
    expect(costs({ ...opus, usage: { percent: 0, isNegative: false } }, picture(v5!))).toBe('allowance');
    expect(costs({ ...opus, usage: { percent: -3, isNegative: true } }, picture(v5!))).toBe('allowance');
    expect(costs({ tier: 3, active: true }, picture(v5!))).toBe('unknown');
    expect(costs({ ...opus, usage: { percent: 0, isNegative: false } }, picture(v45!))).toBeNull();
    expect(costs({ ...opus, tier: 2 }, picture(v5!))).toBe('plan');
    expect(costs({ ...opus, tier: 2 }, { ...picture(v5!), width: 1024, height: 1536 })).toBe('plan');
    expect(costs(opus, { ...picture(v5!), width: 1024, height: 1536 })).toBe('size');
    expect(costs(opus, { ...picture(v5!), steps: 29 })).toBe('steps');
    expect(costs(opus, { ...picture(v5!), options: { noise_schedule: 'native', prefer_brownian: false } })).toBeNull();
    expect(costs(opus, { ...picture(v5!), options: { noise_schedule: 'native', reference_strength_multiple: [0.6] } })).toBe('options');
  });

  it('reads the V5 usage limit and Anlas from the subscription, and names the tier', () => {
    const { parse, plan } = novelai.meters![0]!;
    const opus = { tier: 3, active: true, trainingStepsLeft: { fixedTrainingStepsLeft: 1000, purchasedTrainingSteps: 250 }, usage: { percent: 42.5, isNegative: false, timeUntilNextPercent: 7888 } };
    expect(parse(opus)).toEqual([
      { kind: 'left', label: 'V5 무료 사용량', unit: 'percent', amount: 42.5, limit: 100, resets: null },
      { kind: 'left', label: 'Anlas', unit: 'credit', amount: 1250, limit: null, resets: null },
    ]);
    expect(plan!(opus)).toBe('Opus');
    expect(parse({ ...opus, usage: { percent: -3, isNegative: true, timeUntilNextPercent: 7888 } })![0]).toMatchObject({ amount: 0 });
    expect(parse({ tier: 1, active: true, trainingStepsLeft: { fixedTrainingStepsLeft: 0, purchasedTrainingSteps: 0 } })).toEqual([{ kind: 'left', label: 'Anlas', unit: 'credit', amount: 0, limit: null, resets: null }]);
  });
});

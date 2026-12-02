import { describe, expect, it } from 'vitest';
import { elevenlabs } from './elevenlabs';
import { detect, resolveConnection, resolveModel } from './registry';
import { ConnectorError, type Connection } from './types';

const connection: Connection = { type: 'elevenlabs', label: 'ElevenLabs', baseUrl: null, protocol: null, accounts: [{ id: 'key', secret: 'sk_key' }], turns: null, starred: [] };
const speaks = elevenlabs.speaks!;
const voices = speaks.voices as Exclude<typeof speaks.voices, readonly unknown[]>;
const [v3] = speaks.models;

describe('ElevenLabs', () => {
  it('only speaks: its models are its own list, and no chat request is built for it', () => {
    const resolved = resolveConnection(connection)!;
    expect(resolved).toMatchObject({ codec: null, models: speaks.models });
    expect(() => resolveModel(resolved, v3!)).toThrow(new ConnectorError('image-only'));
    expect(detect(`sk_${'0a'.repeat(24)}`)).toMatchObject({ kind: 'key', type: elevenlabs });
  });

  it('reads a voice with its model as 64 kbps MP3, the key in its own header', () => {
    const request = speaks.request({ model: v3!, turns: [{ speaker: 'character', voice: 'abc/1', text: '안녕' }] });
    expect(request).toMatchObject({ url: 'https://api.elevenlabs.io/v1/text-to-speech/abc%2F1?output_format=mp3_44100_64', method: 'POST' });
    expect(JSON.parse(request.body!)).toEqual({ text: '안녕', model_id: 'eleven_v3' });
    expect(speaks.authHeaders('sk_key')).toEqual({ 'xi-api-key': 'sk_key' });
    expect(speaks.most(v3!)).toBe(5000);
  });

  it('keeps Eleven v3 the first, and gives each model its own most', () => {
    expect(speaks.models.map((model) => [model.id, speaks.most(model)])).toEqual([
      ['eleven_v3', 5_000],
      ['eleven_v4', 100_000],
      ['eleven_v4_turbo', 100_000],
      ['eleven_v3_conversational', 5_000],
      ['eleven_multilingual_v2', 10_000],
      ['eleven_flash_v2_5', 40_000],
    ]);
  });

  it("takes an audio answer as MP3 and anything else as no audio", () => {
    const bytes = new Uint8Array([1, 2, 3]);
    expect(speaks.parse(bytes, 'audio/mpeg')).toEqual({ bytes, type: 'audio/mpeg' });
    expect(speaks.parse(bytes, 'application/json')).toBeNull();
    expect(speaks.parse(new Uint8Array(), 'audio/mpeg')).toBeNull();
  });

  it("lists the account's voices a page at a time, each with the labels 목소리 shows and its sample's address", () => {
    expect(voices.request('sk_key', null).url).toBe('https://api.elevenlabs.io/v2/voices?page_size=100');
    expect(voices.request('sk_key', 'n/1').url).toBe('https://api.elevenlabs.io/v2/voices?page_size=100&next_page_token=n%2F1');
    expect(voices.parse({
      voices: [
        { voice_id: 'a', name: '아린', description: '밝은 목소리', labels: { gender: 'female', use_case: 'narration' }, preview_url: 'https://storage.googleapis.com/a.mp3' },
        { voice_id: 'b', name: 'Bella', labels: { gender: 'female', accent: 'american', age: 'middle_aged', language: 'en', descriptive: 'warm' }, preview_url: null },
        { voice_id: 'c', name: 'Plain', labels: { gender: '', age: 3 }, preview_url: '' },
        { name: 'no id' },
      ],
      has_more: true,
      next_page_token: 'next',
    })).toEqual({
      voices: [
        { id: 'a', name: '아린', labels: { gender: 'female' }, preview: 'https://storage.googleapis.com/a.mp3' },
        { id: 'b', name: 'Bella', labels: { gender: 'female', accent: 'american', age: 'middle_aged' }, preview: null },
        { id: 'c', name: 'Plain', labels: {}, preview: null },
      ],
      next: 'next',
    });
    expect(voices.parse({ voices: [], has_more: false, next_page_token: 'stale' })).toEqual({ voices: [], next: null });
    expect(voices.parse({})).toBeNull();
  });

  it("meters the period's characters left, until the reset it names unless that is past", () => {
    const [meter] = elevenlabs.meters!;
    const reset = Math.floor(Date.now() / 1000) + 86_400;
    expect(meter!.parse({ character_count: 1200, character_limit: 30000, next_character_count_reset_unix: reset, tier: 'creator' })).toEqual([
      { kind: 'left', label: '크레딧', unit: 'credit', amount: 28800, limit: 30000, resets: { at: reset * 1000 } },
    ]);
    expect(meter!.parse({ character_count: 54, character_limit: 10000, next_character_count_reset_unix: 1_744_459_160, tier: 'free' })).toEqual([
      { kind: 'left', label: '크레딧', unit: 'credit', amount: 9946, limit: 10000, resets: null },
    ]);
    expect(meter!.plan!({ tier: 'creator' })).toBe('creator');
  });
});

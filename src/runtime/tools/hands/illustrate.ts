import type { Costs, Picture, PictureRequest } from '../../../connectors/types';
import { PICTURE_SIZES, pictureSize, pictureTags } from '../../../engine/illustrate';
import type { Chat } from '../../../model/chat';
import type { Rung } from '../../../model/illustration';
import type { Block, IllustratePrompt, PictureSettings, PictureTags } from '../../../model/prompt';
import { illustrationPrompt } from '../../library/prompts';
import type { ReplyError } from '../../models/generate';
import { providerCause } from '../../models/relay';
import type { ObjectStore } from '../../store/store';
import { chatIllustrate } from '../../tasks/features';
import { imageRoute } from '../../tasks/illustrate';
import type { Ledger } from '../ledger';

export const illustrateLedger = {
  auto: true, spend: true, ladder: true, pov: true, comic: true, model: true, prompt: true,
  sceneModel: "writes the app's own scenes, which a holder replaces",
  own: 'where the settings are kept, not what they are',
} satisfies Ledger<ReturnType<typeof chatIllustrate>>;
export const rungLedger = { from: true, count: true } satisfies Ledger<Rung>;
export const promptLedger = {
  name: true, tags: true, picture: true, blocks: true,
  task: 'always illustrate',
  toggles: 'opened: its text alone',
  origin: "a copy's stamp",
} satisfies Ledger<IllustratePrompt>;
export const tagsLedger = { artist: true, quality: true, negative: true } satisfies Ledger<PictureTags>;
export const settingsLedger = { size: true, steps: true, scale: true, rescale: true, sampler: true, seed: true } satisfies Ledger<PictureSettings>;
export const blockLedger = {
  name: true, kind: true, role: true, text: true, slot: true, wrapper: true, count: true, translations: true,
  id: 'a stored id',
  cache: "a cache point of the app's own call",
  mark: "a conversation prompt's alone",
  range: "a conversation prompt's alone",
} satisfies Ledger<Block>;
export const sentLedger = {
  width: true, height: true, steps: true, scale: true, rescale: true, sampler: true, seed: true,
  model: 'Setup illustrate model',
  prompt: "the request's own", negative: "the request's own", characters: "the request's own", unplaced: "the request's own", options: "the request's own",
} satisfies Ledger<PictureRequest>;

const blockOf = (block: Block): Hazelle.PromptBlock =>
  block.kind === 'text'
    ? { name: block.name, role: block.role, text: block.text }
    : { name: block.name, role: 'role' in block ? block.role : null, slot: block.slot, wrapper: 'wrapper' in block ? block.wrapper : null, ...(block.slot === 'recent' && { count: block.count, translations: block.translations ?? true }) };

const settingsOf = (picture: PictureSettings | undefined): Hazelle.PictureSettings => ({
  size: pictureSize(picture), steps: picture?.steps ?? null, scale: picture?.scale ?? null, rescale: picture?.rescale ?? null, sampler: picture?.sampler ?? null, seed: picture?.seed ?? null,
});

// The chat's 삽화 (Setup illustrate), as its popover shows it and the built-in reads it.
export function illustrateOf(store: Pick<ObjectStore, 'get' | 'list'>, chat: Chat): Hazelle.IllustrateSetup {
  const { auto, spend, ladder, pov, comic, model, prompt } = chatIllustrate(store, chat);
  const image = imageRoute(store, model);
  const chosen = illustrationPrompt(store, prompt);
  const held = chosen.kind === 'missing' ? null : chosen.prompt.value;
  const tags = held && pictureTags(held);
  return {
    auto, note: chat.illustrateNote ?? '', pov, comic,
    model: 'kind' in image ? null : { type: image.connection.value.type, id: image.model.id, name: image.model.name, samplers: image.draws.samplers.map(({ id, label }) => ({ id, label })) },
    characters: 'kind' in image ? null : image.draws.mostCharacters(image.model),
    ladder: ladder.map(({ from, count }) => ({ from, count })),
    spend,
    picture: settingsOf(held?.picture),
    sizes: PICTURE_SIZES,
    prompt: held && tags && { name: held.name, tags: { artist: tags.artist, quality: tags.quality, negative: tags.negative }, blocks: held.blocks.map(blockOf) },
  };
}

export const drawnOf = ({ type, bytes, sent }: Picture & { sent: PictureRequest }): Hazelle.DrawAnswer => ({
  ok: true, type, bytes, sent: { width: sent.width, height: sent.height, steps: sent.steps, scale: sent.scale, rescale: sent.rescale, sampler: sent.sampler, seed: sent.seed },
});

export const costlyOf = (why: Costs): Hazelle.DrawAnswer => ({ ok: false, reason: 'costs', why });

// Why a picture was not drawn, as the app's own failure notice tells it (app/common/failure describeReplyError): code
// where the app, its relay or the model's connection refused it, cause where the provider failed it or none reached it.
export function undrawnOf(error: Exclude<ReplyError, { kind: 'stopped' }> | { kind: 'not-a-picture' }): Hazelle.DrawAnswer {
  switch (error.kind) {
    case 'refused':
    case 'relay':
    case 'app':
      return { ok: false, reason: 'failed', code: error.code };
    case 'no-token':
    case 'pool':
      return { ok: false, reason: 'failed', code: error.kind };
    case 'provider':
      return 'status' in error ? { ok: false, reason: 'failed', cause: providerCause(error.status), status: error.status } : { ok: false, reason: 'failed', cause: 'refused' };
    case 'offline':
    case 'network':
      return { ok: false, reason: 'failed', cause: 'offline' };
    case 'bad-event':
    case 'not-a-picture':
      return { ok: false, reason: 'failed', cause: 'not-a-picture' };
  }
}

import type { ModelRef } from '../connectors/assignment';
import type { FileRef } from '../vault/files';

// What of a message a reading may take: the narration, the dialogue, the 속마음 (engine/speech tells them apart).
export type SpeechPart = 'narration' | 'dialogue' | 'thought';

// 음성 (design §6.19). Character.ownSpeech replaces the shared switches; runtime/library/characters speechSwitches
// resolves absent fields. auto defaults off. parts: the ones read, in the order above, where not every one is; absent,
// the whole message. model: the 음성 모델, absent for the first one; model.model is the id of one of its type's speech
// models. voice: the voice picked on a connection, name as the provider named it then. as: what is read in place of the
// message as shown; absent, its translation where one is shown, else its text.
export type SpeechSwitches = { auto?: boolean; parts?: SpeechPart[]; as?: SpeechAs; model?: ModelRef; voice?: VoicePick };
// original: the text, over a translation shown. language: what would be read, put into that language first by the
// chat's translator, a call each reading; language is a translation's (app/common/languages name).
export type SpeechAs = { kind: 'original' } | { kind: 'language'; language: string };
export type VoicePick = { connection: string; id: string; name: string };
// What a reading goes out with. 음성 만들기 (도구) keeps its own (Settings.toolSpeech), never a chat's.
export type SpeechPick = Pick<SpeechSwitches, 'model' | 'voice'>;

// A message version read once, in one file: its shown text or its translation, put into a language first where into
// names one. Read again only on 다시 만들기.
export type Speech = { message: string; version: string; of: 'text' | 'translation'; into?: string; file: FileRef; type: string; size: number; at: number };

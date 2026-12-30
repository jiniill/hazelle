// The receipt and translation have separate chimes. Only reply-ready drives the arrival dot and optional toast,
// after automatic translation has either saved its result or left the original to read.
export type Cue = 'reply-started' | 'reply-received' | 'translated';
export type Moment = Cue | 'reply-ready' | 'reply-failed';

type Listener = (moment: Moment, chat: string) => void;

export class Cues {
  private readonly listeners = new Set<Listener>();

  readonly subscribe = (listener: Listener) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  emit(moment: Moment, chat: string) {
    for (const listener of this.listeners) listener(moment, chat);
  }
}

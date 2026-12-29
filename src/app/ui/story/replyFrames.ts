// A tab can keep receiving text without animation frames. Both pacing and ink must let the text through
// on the timer, or on the first frame back if the timer was suspended too.
export const REPLY_FRAME_LIMIT = 250;

export function replyFrames(step: (now: number, since: number) => boolean, stalled: () => void) {
  let last = performance.now();
  let timer = setTimeout(check, REPLY_FRAME_LIMIT);
  let frame = requestAnimationFrame(function tick(now) {
    const since = now - last;
    if (since >= REPLY_FRAME_LIMIT) return finish();
    last = now;
    if (step(now, since)) frame = requestAnimationFrame(tick);
    else clearTimeout(timer);
  });

  function check() {
    const left = REPLY_FRAME_LIMIT - (performance.now() - last);
    if (left > 0) timer = setTimeout(check, left);
    else finish();
  }

  function cancel() {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
  }

  function finish() {
    cancel();
    stalled();
  }

  return cancel;
}

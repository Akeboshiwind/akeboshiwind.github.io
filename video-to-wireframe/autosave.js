// Saves `delay` ms after the last touch, or at once on a flush, and never runs two saves at once:
// a flush during a save runs another once it ends.

export function autosaver({ save, delay, timers, onChange }) {
  let timer = null;
  let saving = false;
  let again = false;
  let error = null;
  let waiters = [];

  function begin() {
    saving = true;
    again = false;
    onChange({ saving, error });
    Promise.resolve().then(save).then(() => end(null), (e) => end(e instanceof Error ? e.message : String(e)));
  }

  function end(reason) {
    saving = false;
    error = reason;
    if (again) return begin();
    onChange({ saving, error });
    const done = waiters;
    waiters = [];
    for (const resolve of done) resolve();
  }

  function flush() {
    timers.clearTimeout(timer);
    timer = null;
    const done = new Promise((resolve) => waiters.push(resolve));
    if (saving) again = true;
    else begin();
    return done;
  }

  function touch() {
    timers.clearTimeout(timer);
    timer = timers.setTimeout(flush, delay);
  }

  return { touch, flush };
}

export const saveStatus = ({ saving, error }, dirty) =>
  saving ? "saving" : !dirty ? "saved" : error !== null ? "failed" : "unsaved";

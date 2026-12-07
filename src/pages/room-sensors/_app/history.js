/**
 * The plans an edit can be undone back to and redone forward to, around the `present` one.
 * A gesture — a slider's drag, say — is any value its edits share, and is undone as one step;
 * `gesture` is the one that made the latest step, while it can still carry that step on.
 */

export const start = (present) => ({ past: [], present, future: [], gesture: null });

/** The history after an edit to `next`, made as part of `gesture` where one is given. */
export const record = (history, next, gesture = null) => {
  if (next === history.present) return history;
  if (gesture !== null && gesture === history.gesture) return { ...history, present: next };
  return { past: [...history.past, history.present], present: next, future: [], gesture };
};

export const undo = (history) =>
  history.past.length === 0
    ? history
    : { past: history.past.slice(0, -1), present: history.past.at(-1), future: [history.present, ...history.future], gesture: null };

export const redo = (history) =>
  history.future.length === 0
    ? history
    : { past: [...history.past, history.present], present: history.future[0], future: history.future.slice(1), gesture: null };

// Undo history as a log of reversible changes from a base value: the present is the base with the first
// `cursor` entries applied, and undo and redo move the cursor, applying an entry's ops one way or the other.

import { diff, forward, inverse } from "./patch.js";

export const start = (present) => ({ base: present, log: [], cursor: 0, present });

/**
 * The history with `next` recorded after `from`'s present, as one entry named `label`, dropping what could
 * have been redone. A drag records each move from the history before it began, so the drag is one entry.
 * Recording a value equal to the present gives `from` back.
 */
export function record(from, next, label) {
  if (typeof label !== "string" || label === "") throw new TypeError("an edit needs a label");
  const ops = diff(from.present, next);
  if (ops.length === 0) return from;
  return { ...from, log: [...from.log.slice(0, from.cursor), { label, ops }], cursor: from.cursor + 1, present: next };
}

export const undo = (h) => (h.cursor === 0 ? h
  : { ...h, cursor: h.cursor - 1, present: inverse(h.present, h.log[h.cursor - 1].ops) });

export const redo = (h) => (h.cursor === h.log.length ? h
  : { ...h, cursor: h.cursor + 1, present: forward(h.present, h.log[h.cursor].ops) });

/** The label of the entry an undo would undo, or null at the base. */
export const undoable = (h) => h.log[h.cursor - 1]?.label ?? null;

/** The label of the entry a redo would redo, or null at the end. */
export const redoable = (h) => h.log[h.cursor]?.label ?? null;

/** The history kept as `{base, log, cursor}`, its present derived again from the base. */
export function restore({ base, log, cursor }) {
  if (!(Array.isArray(log) && Number.isInteger(cursor) && cursor >= 0 && cursor <= log.length)) {
    throw new Error(`a kept history's cursor ${cursor} is outside its log of ${log?.length}`);
  }
  return { base, log, cursor, present: log.slice(0, cursor).reduce((p, e) => forward(p, e.ops), base) };
}

/**
 * The history with its oldest entries folded into its base, leaving the last `keep`, and never what could be
 * redone. The present is unchanged; undo now stops at the new base, so what was folded can't be undone.
 */
export function compact(h, { keep }) {
  const k = Math.min(Math.max(0, h.log.length - keep), h.cursor);
  if (k === 0) return h;
  return { base: h.log.slice(0, k).reduce((p, e) => forward(p, e.ops), h.base), log: h.log.slice(k), cursor: h.cursor - k, present: h.present };
}

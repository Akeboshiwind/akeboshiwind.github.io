// The curator's own marks on the recording's timeline: [{ id, track, label, start, end? }], frame indexes.
// A point has no end; a range's end is after its start. The export leaves them out.

import { only } from "./keys.js";

const fail = (msg) => { throw new Error(msg); };

function text(v, what) {
  if (typeof v !== "string" || v.trim() === "") fail(`${what}: empty`);
  return v.trim();
}

function frameOf(v, count, what) {
  if (!Number.isInteger(v) || v < 0 || v >= count) fail(`${what} ${JSON.stringify(v)}, outside 0–${count - 1}`);
  return v;
}

function parseAnnotation(a, count) {
  only(a, ["id", "track", "label", "start", "end"], "annotation");
  const id = text(a.id, "annotation id");
  const start = frameOf(a.start, count, `annotation ${id}: start`);
  const span = { start };
  if (a.end !== undefined) {
    span.end = frameOf(a.end, count, `annotation ${id}: end`);
    if (span.end <= start) fail(`annotation ${id}: end ${span.end} is not after its start ${start}`);
  }
  return { id, track: text(a.track, `track of annotation ${id}`), label: text(a.label, `label of annotation ${id}`), ...span };
}

export function parseAnnotations(v, count) {
  if (!Array.isArray(v)) fail("annotations: not a list");
  const list = v.map((a) => parseAnnotation(a, count));
  list.forEach((a, i) => { if (list.findIndex((b) => b.id === a.id) !== i) fail(`annotation id twice: ${a.id}`); });
  return list;
}

export const tracks = (list) => [...new Set(list.map((a) => a.track))];

// dir 1 is the next, -1 the previous, in the order of start, then of the list. From the selected annotation
// where it starts on the frame, so annotations sharing a start are each visited; otherwise from the frame.
export function stepAnnotation(list, { frame, selected }, dir) {
  const order = list.map((a, i) => ({ a, i })).sort((x, y) => x.a.start - y.a.start || x.i - y.i).map((x) => x.a);
  const at = order.findIndex((a) => a.id === selected && a.start === frame);
  if (at !== -1) return order[at + dir] ?? null;
  return (dir > 0 ? order.find((a) => a.start > frame) : order.findLast((a) => a.start < frame)) ?? null;
}

export const markPoint = (frame) => ({ kind: "point", start: frame });

const rangeOf = (draft) => (draft?.kind === "range" ? draft : { kind: "range", start: null, end: null });

export const markIn = (draft, frame) => ({ ...rangeOf(draft), start: frame });

export const markOut = (draft, frame) => ({ ...rangeOf(draft), end: frame });

export function draftSpan(draft) {
  if (draft?.kind === "point") return { start: draft.start };
  if (draft?.kind === "range" && draft.start !== null && draft.end !== null) return { start: draft.start, end: draft.end };
  return null;
}

// It never reads pixels: images are only drawn, and crops are coordinates.

import {
  addScreen, addCrop, moveCrop, addHotspot, ownWithin, moveItems, deleteItems,
  copyItems, pasteItems, linksElsewhere,
  deleteScreen, deleteCrop, reorderCrop, deleteHotspot, items, itemAt,
  moveItem, resizeItem, recropCrop, setInherit, setHidden, hiddenHere, withGhosts, moved, ownItem, atOwner, screenBox, screenSpace, setPlace, placeOf, renameScreen, duplicateScreen,
  addVariant, renameVariant, deleteVariant, setVariantHome, setVariantSwitch, screenPath, formatPath, variantGroups, treeOrder, gotoTargets, setGoto,
  addAnnotation, editAnnotation, deleteAnnotation,
} from "./project.js";
import { tracks, stepAnnotation, markIn, markOut, markPoint, draftSpan } from "./annotations.js";
import { treeRows, parentChoices, newScreenPlace } from "./tree.js";
import { handleAt, moveRect, resizeRect, enclose } from "./rect.js";
import { start, record, undo, redo, undoable, redoable } from "./history.js";
import { shuttle, playhead, clampFrame, formatTime } from "./scrub.js";
import { placeCrop } from "./place.js";
import { renderScreen, present, screenVariant, resolve } from "./render.js";
import { autosaver, saveStatus } from "./autosave.js";
import { GROUPS, shortcutFor, unhandled, keyLabel, isMac } from "./shortcuts.js";
import { DEFAULT_SPLIT, splitAt, parseSplit, splitFr } from "./split.js";
import { viewScale, zoomStep } from "./zoom.js";
import { rulerTicks, usedFrames } from "./timeline.js";
import { logged, earlier } from "./messages.js";
import { frameImages } from "./images.js";
import { startPage } from "./start.js";
import { collapsedKey } from "./store.js";
import { saveProjectFile, readProjectFile, checkFits, wantsFile } from "./projectfile.js";

const $ = (id) => document.getElementById(id);
// How near an edge a press grabs a resize handle, in px of the view.
const HANDLE = 10;
const AUTOSAVE = 2000;
const TOAST = 4000;
const SPLIT = "wireframe.split";
const HIDDEN = "wireframe.hidden";
const SIDEBARS = ["tree", "inspector"];

const S = {
  ws: null,
  images: null,
  history: null,
  saved: null,
  autosave: null,
  saveState: { saving: false, error: null },
  get project() { return this.history.present; },
  frame: 0,
  rate: 0,
  playing: null,        // { start, t0 } while rate ≠ 0
  screen: null,
  crop: null,           // [x, y, w, h] on the current frame
  // Items of the selected screen, as itemAt names them: one of any kind, or two or more of the screen's own crops and
  // hotspots, which move and delete together.
  selection: [],
  get selected() { return this.selection.length === 1 ? this.selection[0] : null; },
  set selected(item) { this.selection = item ? [item] : []; },
  lasso: null,
  clip: null,           // what was last copied, as copyItems makes it: in this page alone, never the system clipboard, which other apps read
  pending: null,        // a rect drawn on the screen, waiting for what the hotspot does
  held: null,           // { origin, k }: the screen view's mapping while a drag on it is held
  mode: "move",
  preview: null,        // the open preview, as present() returns it
  opening: null,        // a token for the preview being opened, which opening it again replaces
  area: "frame",
  collapsed: new Set(), // ids of screens whose children the list hides; kept in localStorage, not the project
  defaulted: null,      // the new-screen place last defaulted, so a choice the user made stays until the selection changes
  annotation: null,     // the selected annotation's id
  draft: null,          // a new annotation being marked, as annotations.js's markIn, markOut and markPoint make it
  lastTrack: null,      // the track of the last annotation added, which the next one's form starts with
  helpReturn: null,
  expanded: null,       // "screen" or "source": the view filling the window
  hidden: new Set(),    // the sidebars hidden, of SIDEBARS; kept in localStorage
  split: DEFAULT_SPLIT,
  zoom: null,           // the screen view's scale picked with − and +, or null to fit its width
  labels: false,
  used: null,
  filter: "",
  variantMenu: null,
  messages: [],
  toast: null,
};

// A crop whose frame's image is still being made draws blank, and is drawn again once it is ready.
const BLANK = "data:,";
const imageFor = (crop) => {
  const [x, y, w, h] = crop.src;
  return { url: S.images.url(crop.frame) ?? BLANK, x, y, w, h };
};
const currentScreen = () => S.project.screens.find((s) => s.id === S.screen) ?? null;
const switchArea = () => S.project.variantSwitch ?? null;
const variantOf = (screen) => screenVariant(S.project.screens, screen.id);
const variantLabel = (id) => (id === null ? "(no variant)" : S.project.variants.find((x) => x.id === id).name);
const pathOf = (id, short = false) => formatPath(screenPath(S.project, id), { short });
const boxOf = (screen) => screenBox(S.project, screen);
const spaceOf = (screen) => screenSpace(S.project, screen);
const isDirty = () => S.history !== S.saved;
const shown = (screen) => resolve(S.project.screens, screen.id);
const canvas = (screen) => withGhosts(S.project.screens, screen.id);
const inheritedSelected = () => S.selected?.owner !== undefined;
const selectedCrop = () => (S.selected?.kind === "layer" && !inheritedSelected() ? S.selected.index : null);

const resizable = (item) => ["hotspot", "switch"].includes(item?.kind) && item.owner === undefined;

const sameItem = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const grouped = () => S.selection.length > 1;

// The selection's rects on the screen, leaving out any item that isn't shown there.
const selectedBoxes = (screen) => items(canvas(screen), switchArea())
  .filter((x) => S.selection.some((item) => sameItem(x.item, item))).map((x) => x.rect);

const selectedBox = (screen) => (S.selected ? selectedBoxes(screen)[0] ?? null : null);

const inside = ([x, y, w, h], [px, py]) => px >= x && px < x + w && py >= y && py < y + h;

const cropItem = (index) => ({ kind: "layer", index });
const NOUN = { layer: "crop", hotspot: "hotspot", switch: "variant switch" };

const cropRect = (c) => [...c.at, c.src[2], c.src[3]];

function status(text, refused = false) {
  $("status").textContent = text;
  $("status").classList.toggle("dirty", refused || isDirty());
  if (text) S.messages = logged(S.messages, { text, refused });
  drawLog();
}

function refuse(reason) {
  status(`✗ ${reason}`, true);
  $("toast-text").textContent = reason;
  $("toast").hidden = false;
  clearTimeout(S.toast);
  S.toast = setTimeout(() => { $("toast").hidden = true; }, TOAST);
}

function drawLog() {
  const n = earlier(S.messages, $("status").textContent !== "");
  $("log-open").hidden = n === 0;
  $("log-open").textContent = `⌄ ${n} earlier`;
  $("log").replaceChildren(...S.messages.toReversed().map(({ text, refused }) =>
    Object.assign(document.createElement("li"), { textContent: text, className: refused ? "refused" : "" })));
}

function showLog(open) {
  $("log").hidden = !open;
  $("log-open").setAttribute("aria-expanded", String(open));
}

const SAVE_TEXT = { saving: "Saving", saved: "Saved", unsaved: "Unsaved", failed: "Failed" };

function showSave() {
  const state = saveStatus(S.saveState, isDirty());
  const el = $("save-state");
  el.dataset.state = state;
  el.textContent = SAVE_TEXT[state];
  el.title = state === "failed" ? S.saveState.error : "";
  $("save-retry").hidden = state !== "failed";
}

function savedOrFailed(state) {
  S.saveState = state;
  showSave();
  if (!state.saving && state.error !== null) refuse(`save failed: ${state.error}`);
}

function edited() {
  S.autosave.touch();
  showSave();
  showNudge();
}

function showNudge() {
  $("nudge").hidden = !wantsFile(S.history, S.ws.store.filedAt(), Date.now());
}

const stem = (name) => name.replace(/\.[^.]*$/, "") || name;

async function saveFile() {
  const how = await saveProjectFile(S.project, `${stem(S.ws.name)}.project.json`);
  if (how === "cancelled") return;
  S.ws.store.filed();
  showNudge();
  status(`saved project file ${stem(S.ws.name)}.project.json`);
}

// A project file replaces the project as one edit, so undo takes it back and no history is lost.
function openFile({ project, name }) {
  checkFits(project, S.ws.frames, name);
  S.selected = null;
  S.pending = null;
  edit("open project file", project);
  if (!currentScreen()) S.screen = S.project.screens[0]?.id ?? null;
  if (!selectedAnnotation()) S.annotation = null;
  drawScreens();
  drawScreen();
  status(`opened ${name}`);
}

// A drag passes the history from before it began, so the whole drag is one undo step.
function edit(label, next, from = S.history) {
  S.history = record(from, next, label);
  status("");
  edited();
  drawScreens();
  drawScreen();
  drawAnnotations();
}

const UNDO = { move: undo, next: undoable, verb: "undo", done: "undone" };
const REDO = { move: redo, next: redoable, verb: "redo", done: "redone" };

// Selections are positions in the project, so they may not survive a step through history.
function stepHistory({ move, next, verb, done }) {
  const label = next(S.history);
  if (label === null) return status(`nothing to ${verb}`);
  S.history = move(S.history);
  S.selected = null;
  S.pending = null;
  if (!currentScreen()) S.screen = S.project.screens[0]?.id ?? null;
  if (!selectedAnnotation()) S.annotation = null;
  status(`${done}: ${label}`);
  edited();
  drawScreens();
  drawScreen();
  drawAnnotations();
}

let redrawing = false;

function redrawImages() {
  if (redrawing) return;
  redrawing = true;
  requestAnimationFrame(() => {
    redrawing = false;
    drawScreen();
  });
}

function guard(fn) {
  try { fn(); } catch (e) { refuse(e.message); }
}


const view = { asked: 0, drawn: 0, abort: null };

function showImage(n) {
  view.abort?.abort();
  const abort = view.abort = new AbortController();
  const ticket = ++view.asked;
  return S.ws.frames.frame(n, { signal: abort.signal }).then((bitmap) => {
    if (ticket < view.drawn) return false;
    view.drawn = ticket;
    $("frame").getContext("2d").drawImage(bitmap, 0, 0);
    return true;
  }, (e) => {
    if (e.name !== "AbortError") refuse(`can't show frame ${n}: ${e.message}`);
    return false;
  });
}

function seek(n) {
  S.frame = clampFrame(n, S.project.video.count);
  showImage(S.frame);
  drawFrameState();
}

function drawFrameState() {
  drawWhere();
  drawSource();
  drawFromFrame();
}

function setRate(rate) {
  S.rate = rate;
  S.playing = rate === 0 ? null : { start: S.frame, t0: performance.now() };
  $("rate").textContent = rate === 0 ? "" : `▶ ${rate > 0 ? "" : "◀ "}${Math.abs(rate)}×`;
  if (rate !== 0) requestAnimationFrame(tick);
}

// Shows the playhead's frame only once it is drawn, so the frame number always
// names the image on screen; a slow frame drops frames rather than lagging.
function tick(now) {
  const playing = S.playing;
  if (!playing) return;
  const { video } = S.project;
  const target = playhead({ ...playing, rate: S.rate, ms: now - playing.t0, fps: video.fps, count: video.count });
  if (!playing.showing) {
    playing.showing = true;
    showImage(target).then((drawn) => {
      playing.showing = false;
      if (!drawn || S.playing !== playing) return;
      S.frame = target;
      drawFrameState();
    });
  }
  const atEnd = (S.rate > 0 && target === video.count - 1) || (S.rate < 0 && target === 0);
  if (atEnd && S.frame === target) setRate(0);
  else requestAnimationFrame(tick);
}

const atFrame = (n) => `${(n / S.project.video.count) * 100}%`;

function drawWhere() {
  const { fps, count } = S.project.video;
  $("timecode").textContent = formatTime(S.frame, fps);
  $("where").textContent = `frame ${S.frame} / ${count - 1}`;
  $("playhead").style.left = $("playhead-grab").style.left = atFrame(S.frame);
  for (const thumb of $("film").children) thumb.classList.toggle("current", Number(thumb.dataset.frame) === S.frame);
}

function drawRuler() {
  const { count, fps } = S.project.video;
  const { major, minor } = rulerTicks({ count, fps, width: $("timeline").clientWidth, gap: 64 });
  const mark = (cls, frame) => {
    const el = Object.assign(document.createElement("div"), { className: cls });
    el.style.left = atFrame(frame);
    return el;
  };
  $("ruler").replaceChildren(
    ...major.map(({ frame, label }) => {
      const el = mark("ruler-major", frame);
      el.append(Object.assign(document.createElement("span"), { textContent: label }));
      return el;
    }),
    ...minor.map((frame) => mark("ruler-minor", frame)));
}

function setupTimeline() {
  const tl = $("timeline");
  const { count } = S.project.video;
  const frameAt = (x) => {
    const r = tl.getBoundingClientRect();
    return Math.round(((x - r.left) / r.width) * (count - 1));
  };
  tl.addEventListener("pointerdown", (e) => {
    setRate(0);
    const grab = $("playhead-grab").getBoundingClientRect();
    const grabbed = e.target.id === "playhead-grab";
    const by = grabbed ? e.clientX - (grab.left + grab.width / 2) : 0;
    if (!grabbed) seek(frameAt(e.clientX));
    const move = (ev) => seek(frameAt(ev.clientX - by));
    tl.addEventListener("pointermove", move);
    tl.addEventListener("pointerup", () => tl.removeEventListener("pointermove", move), { once: true });
    tl.setPointerCapture(e.pointerId);
  });
  const seekTo = (e) => {
    const mark = e.target.closest("[data-frame]");
    if (!mark) return;
    const n = Number(mark.dataset.frame);
    if (mark.matches(".thumb, .used-mark.here")) highlightCropsFrom(n);
    else showFrame(n);
  };
  $("used").addEventListener("click", seekTo);
  $("film").addEventListener("click", seekTo);
}

function showFrame(n) {
  setRate(0);
  seek(n);
}

function highlightCropsFrom(n) {
  showFrame(n);
  S.selection = [];
  drawScreen();
  const top = currentScreen().layers.filter((c) => c.frame === n).map(cropRect).sort((a, b) => a[1] - b[1]);
  if (top.length) reveal([top[0]]);
}

function reveal(boxes) {
  const stage = $("screen-view");
  const [x, y, w, h] = enclose(boxes);
  const k = Number(stage.dataset.k);
  const view = stage.getBoundingClientRect(), content = stage.querySelector(".content").getBoundingClientRect();
  // start and size in px of the view's scrolled content, along one axis.
  const into = (start, size, scroll, client) => {
    if (start >= scroll && start + size <= scroll + client) return scroll;
    return size <= client ? start + size / 2 - client / 2 : start;
  };
  stage.scrollLeft = into(content.left - view.left + stage.scrollLeft + (x - Number(stage.dataset.ox)) * k, w * k, stage.scrollLeft, stage.clientWidth);
  stage.scrollTop = into(content.top - view.top + stage.scrollTop + (y - Number(stage.dataset.oy)) * k, h * k, stage.scrollTop, stage.clientHeight);
}

function showSelectedInVideo() {
  const src = selectedSource();
  if (!src) return refuse("select one of this screen's own crops first");
  showFrame(src.frame);
}

function drawUsed() {
  const used = usedFrames(S.project.screens, S.screen);
  const key = JSON.stringify(used);
  if (key === S.used) return;
  S.used = key;
  const { fps } = S.project.video;
  $("used").replaceChildren(...used.map(({ frame, here }) => {
    const mark = Object.assign(document.createElement("div"), {
      className: here ? "used-mark here" : "used-mark", title: `frame ${frame}: a crop on ${here ? "this screen" : "another screen"}` });
    mark.style.left = atFrame(frame);
    mark.dataset.frame = frame;
    return mark;
  }));
  $("film").replaceChildren(...used.filter((u) => u.here).map(({ frame }) => {
    const thumb = Object.assign(document.createElement("button"), { className: "thumb", title: `frame ${frame} · ${formatTime(frame, fps)}` });
    thumb.dataset.frame = frame;
    const img = Object.assign(document.createElement("img"), { alt: "", decoding: "async", draggable: false });
    S.images.get(frame).then((url) => { img.src = url; }, () => {});
    thumb.append(img, Object.assign(document.createElement("span"), { textContent: `f ${frame}` }));
    return thumb;
  }));
  drawWhere();
}

const selectedAnnotation = () => S.project.annotations.find((a) => a.id === S.annotation) ?? null;

function spanText({ start, end }) {
  const { fps } = S.project.video;
  return end === undefined ? `frame ${start} · ${formatTime(start, fps)}`
    : `frames ${start}–${end} · ${formatTime(start, fps)}–${formatTime(end, fps)}`;
}

function annotationMark(a) {
  const el = document.createElement("div");
  el.className = a.end === undefined ? "tick" : "band";
  el.dataset.annotation = a.id;
  el.textContent = a.label;
  el.title = `${a.label}: ${spanText(a)}`;
  el.style.left = atFrame(a.start);
  if (a.end !== undefined) el.style.width = atFrame(a.end - a.start);
  el.classList.toggle("selected", a.id === S.annotation);
  el.addEventListener("click", () => selectAnnotation(a.id));
  return el;
}

function drawAnnotations() {
  const list = S.project.annotations;
  $("lanes").replaceChildren(...tracks(list).map((track) => {
    const row = Object.assign(document.createElement("div"), { className: "track-row" });
    const name = Object.assign(document.createElement("span"), { className: "lane-name", textContent: track, title: track });
    const lane = Object.assign(document.createElement("div"), { className: "lane" });
    lane.dataset.track = track;
    lane.append(...list.filter((a) => a.track === track).map(annotationMark));
    row.append(name, lane);
    return row;
  }));
  $("tracks").replaceChildren(...tracks(list).map((t) => new Option(t)));
  const marked = [S.draft?.start, S.draft?.end].filter((n) => n !== null && n !== undefined);
  $("draft-marks").replaceChildren(...marked.map((n) => {
    const el = document.createElement("div");
    el.style.left = atFrame(n);
    return el;
  }));
  const inout = $("inout");
  inout.hidden = marked.length < 2;
  if (marked.length === 2) Object.assign(inout.style, { left: atFrame(Math.min(...marked)), width: atFrame(Math.abs(marked[1] - marked[0])) });
  const span = draftSpan(S.draft);
  $("new-annotation").hidden = !span;
  $("new-annotation-span").textContent = span ? `New annotation: ${spanText(span)}` : "";
  const a = selectedAnnotation();
  $("annotation-edit").hidden = !a;
  if (!a) return;
  $("annotation-span").textContent = spanText(a);
  for (const [id, key] of [["annotation-track", "track"], ["annotation-label", "label"]]) {
    if (document.activeElement !== $(id)) $(id).value = a[key];
  }
}

function selectAnnotation(id) {
  S.annotation = id;
  setRate(0);
  seek(selectedAnnotation().start);
  drawAnnotations();
}

function stepToAnnotation(dir) {
  const a = stepAnnotation(S.project.annotations, { frame: S.frame, selected: S.annotation }, dir);
  if (a) selectAnnotation(a.id);
  else status(`no annotation ${dir > 0 ? "after" : "before"} frame ${S.frame}`);
}

function mark(draft) {
  S.draft = draft;
  drawAnnotations();
  if (!draftSpan(draft)) return status(draft.start === null ? `out at frame ${draft.end}: I marks the in` : `in at frame ${draft.start}: O marks the out`);
  const form = $("new-annotation").elements;
  form.track.value = S.lastTrack ?? tracks(S.project.annotations)[0] ?? "";
  form.label.value = "";
  (form.track.value ? form.label : form.track).focus();
}

function cancelDraft() {
  S.draft = null;
  document.activeElement?.blur();
  drawAnnotations();
}

function editSelectedAnnotation(changes) {
  if (S.annotation) guard(() => edit("edit annotation", editAnnotation(S.project, S.annotation, changes)));
}

function annotationField(id, key) {
  const field = $(id);
  field.addEventListener("change", () => {
    if (field.value.trim() !== selectedAnnotation()?.[key]) editSelectedAnnotation({ [key]: field.value });
    field.value = selectedAnnotation()?.[key] ?? "";
  });
  field.addEventListener("keydown", (e) => {
    if (e.key === "Escape") field.value = selectedAnnotation()?.[key] ?? "";
    if (e.key === "Enter" || e.key === "Escape") field.blur();
  });
}

function setupAnnotations() {
  const form = $("new-annotation");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const { track, label } = form.elements;
    guard(() => {
      const { project, id } = addAnnotation(S.project, { track: track.value, label: label.value, ...draftSpan(S.draft) });
      S.lastTrack = track.value.trim();
      S.annotation = id;
      S.draft = null;
      document.activeElement?.blur();
      edit("add annotation", project);
    });
  });
  form.addEventListener("keydown", (e) => { if (e.key === "Escape") cancelDraft(); });
  $("new-annotation-cancel").addEventListener("click", cancelDraft);
  annotationField("annotation-track", "track");
  annotationField("annotation-label", "label");
  $("annotation-in").addEventListener("click", () => editSelectedAnnotation({ start: S.frame }));
  $("annotation-out").addEventListener("click", () => editSelectedAnnotation({ end: S.frame }));
  $("annotation-delete").addEventListener("click", () => {
    if (!S.annotation) return;
    guard(() => edit("delete annotation", deleteAnnotation(S.project, S.annotation)));
  });
}


function fit(stage, [w, h], k) {
  const spare = stage.clientWidth - w * k;
  Object.assign(stage.querySelector(".content").style,
    { width: `${w}px`, height: `${h}px`, transform: `scale(${k})`, left: `${Math.max(0, Math.floor(spare / 2))}px` });
  Object.assign(stage.querySelector(".sizer").style, { height: `${h * k}px`, width: spare < 0 ? `${w * k}px` : "" });
  stage.dataset.k = k;
  stage.style.setProperty("--inv", String(1 / k));
}

// The screen view's content starts at its box's top left, which drawScreen keeps in data-ox and data-oy.
function toNatural(stage, e) {
  const r = stage.querySelector(".content").getBoundingClientRect();
  const { k, ox = 0, oy = 0 } = stage.dataset;
  return [(e.clientX - r.left) / Number(k) + Number(ox), (e.clientY - r.top) / Number(k) + Number(oy)];
}

function rectBetween([x0, y0], [x1, y1], [w, h]) {
  const cx = (v, max) => Math.round(Math.min(Math.max(v, 0), max));
  const l = cx(Math.min(x0, x1), w), t = cx(Math.min(y0, y1), h);
  const r = cx(Math.max(x0, x1), w), b = cx(Math.max(y0, y1), h);
  return [l, t, r - l, b - t];
}

function onDrag(stage, onDown, onMove, onUp = () => {}) {
  stage.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const start = toNatural(stage, e);
    if (onDown(start, e) === false) return;
    stage.setPointerCapture(e.pointerId);
    const move = (ev) => onMove(start, toNatural(stage, ev));
    stage.addEventListener("pointermove", move);
    stage.addEventListener("pointerup", (ev) => {
      stage.removeEventListener("pointermove", move);
      onUp(start, toNatural(stage, ev));
    }, { once: true });
  });
}

function placeBox(el, [x, y, w, h]) {
  Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
}

// A mark is what an overlay draws: a box, { cls, rect, image? }; a tag, { cls, text, title, at, item }, item naming
// the hotspot it labels as items() does; or a handle, { cls, at }. A tag and a handle are sized in px of the view.
function paintMark({ cls, rect, image, text, title, at, item }) {
  const el = document.createElement("div");
  el.className = cls;
  if (rect) placeBox(el, rect);
  else Object.assign(el.style, { left: `${at[0]}px`, top: `${at[1]}px` });
  if (image) Object.assign(el.style, { backgroundImage: `url("${image.url}")`, backgroundPosition: `${-image.x}px ${-image.y}px` });
  if (text !== undefined) Object.assign(el, { textContent: text, title });
  if (item) el.dataset.item = JSON.stringify(item);
  return el;
}

const handleMarks = ([x, y, w, h]) => [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1]]
  .map(([hx, hy]) => ({ cls: "handle", at: [x + hx * w, y + hy * h] }));


// The box the frame view's handles adjust: the crop being drawn, or else the selected crop's src on its own frame.
function frameBox() {
  if (S.crop) return { rect: S.crop, crop: null };
  const src = selectedSource();
  return src?.frame === S.frame ? { rect: src.src, crop: selectedCrop() } : null;
}

function drawCrop() {
  const el = $("crop");
  el.hidden = !S.crop;
  if (S.crop) placeBox(el, S.crop);
  const box = frameBox();
  $("frame-handles").replaceChildren(...(box ? handleMarks(box.rect).map(paintMark) : []));
  $("crop-info").textContent = S.crop ? `crop [${S.crop.join(", ")}] of frame ${S.frame}`
    : box ? `re-crop the selected crop: src [${box.rect.join(", ")}] of frame ${S.frame}`
    : $("sources").children.length ? "Click a crop's outline to select it, drag elsewhere to cut a new crop, or Alt-drag to cut one over them."
    : "Drag on the frame to select a crop.";
}

const frameBounds = () => [0, 0, ...S.project.video.size];

function recrop(index, handle, by, from = S.history) {
  guard(() => edit("recrop", recropCrop(from.present, S.screen, index, handle, by), from));
}

function setupFrame() {
  const stage = $("frame-view");
  const size = S.project.video.size;
  let grab = null;
  const list = $("frame-crops");
  list.addEventListener("click", (e) => {
    const row = e.target.closest("[data-crop]");
    if (row) pickCrop(Number(row.dataset.crop));
  });
  list.addEventListener("pointerover", (e) => hoverCrop(e.target.closest("[data-crop]")?.dataset.crop));
  list.addEventListener("pointerleave", () => hoverCrop(undefined));
  onDrag(stage,
    (p, e) => {
      setRate(0);
      const box = e.altKey ? null : frameBox();
      const handle = box && handleAt(box.rect, p, HANDLE / Number(stage.dataset.k));
      grab = box && (handle || inside(box.rect, p)) ? { ...box, handle, before: S.history, moved: false } : null;
      if (grab) return;
      const hits = e.altKey ? [] : cropsAt(p);
      if (hits.length) { pickCrop(hits[0], hits); return false; }
      S.crop = null;
      drawCrop();
    },
    (a, b) => {
      const by = [b[0] - a[0], b[1] - a[1]];
      if (grab) {
        if (!grab.moved && !by[0] && !by[1]) return;
        grab.moved = true;
      }
      if (grab && grab.crop !== null) return recrop(grab.crop, grab.handle, by, grab.before);
      S.crop = !grab ? rectBetween(a, b, size)
        : grab.handle ? resizeRect(grab.rect, grab.handle, by, frameBounds())
        : moveRect(grab.rect, by, frameBounds());
      drawCrop();
    },
    (a) => {
      if (grab && grab.crop !== null && !grab.moved && !grab.handle) {
        const hits = cropsAt(a);
        if (hits.length > 1) pickCrop(hits[(hits.indexOf(grab.crop) + 1) % hits.length], hits);
        return;
      }
      if (!grab && S.crop && (S.crop[2] < 2 || S.crop[3] < 2)) S.crop = null;
      drawCrop();
    });
}

// The screen's own crops cut from this frame whose src holds p, smallest first, then the one painted on top, so
// repeated clicks at one point reach every crop there, stacked or identical.
function cropsAt(p) {
  const layers = currentScreen()?.layers ?? [];
  const area = (i) => layers[i].src[2] * layers[i].src[3];
  return layers.flatMap((c, i) => (c.frame === S.frame && inside(c.src, p) ? [i] : []))
    .sort((i, j) => area(i) - area(j) || j - i);
}

function pickCrop(index, hits = [index]) {
  S.selected = cropItem(index);
  S.crop = null;
  drawScreen();
  reveal([cropRect(currentScreen().layers[index])]);
  if (hits.length > 1) status(`crop ${hits.indexOf(index) + 1} of ${hits.length} here`);
}

function nudgeFrameBox(by) {
  const box = frameBox();
  if (box && box.crop !== null) recrop(box.crop, null, by);
  else if (box) { S.crop = moveRect(box.rect, by, frameBounds()); drawCrop(); }
}

function addCurrentCrop() {
  if (!S.crop) return refuse("select a crop on the frame first");
  if (!S.screen) return refuse("create or select a screen first");
  guard(() => {
    const { scrollTop, dataset: { k, ox, oy } } = $("screen-view");
    const at = placeCrop(S.crop, { scrollTop, k: Number(k), origin: [Number(ox), Number(oy)] });
    edit("add crop", addCrop(S.project, S.screen, { frame: S.frame, src: S.crop, at }));
    S.selected = cropItem(currentScreen().layers.length - 1);
    S.crop = null;
    drawCrop();
    focusArea("screen");
    drawScreen();
  });
}


function selectedSource() {
  const index = selectedCrop();
  return index === null ? null : currentScreen().layers[index];
}

function cropMark(cls, rect, index) {
  const el = paintMark({ cls, rect });
  el.dataset.crop = index;
  return el;
}

const fromFrame = () => (currentScreen()?.layers ?? []).flatMap((c, i) => (c.frame === S.frame ? [{ c, i }] : []));

function drawSource() {
  const picked = new Set(S.selection.filter((x) => x.kind === "layer" && x.owner === undefined).map((x) => x.index));
  const here = fromFrame().map((x) => ({ ...x, on: picked.has(x.i) })).sort((a, b) => a.on - b.on);
  $("sources").replaceChildren(...here.map(({ c, i, on }) => cropMark(on ? "source" : "from-frame", c.src, i)));
  drawFrameCrops(picked);
  drawCrop();
}

function drawFrameCrops(picked) {
  const here = fromFrame();
  $("frame-crops-sec").hidden = !here.length;
  $("frame-crops").replaceChildren(...here.map(({ c, i }) => {
    const row = Object.assign(document.createElement("button"), {
      className: picked.has(i) ? "selected" : "", textContent: `Crop ${i + 1} · ${c.src[2]}×${c.src[3]} at y ${c.at[1]}` });
    row.dataset.crop = i;
    const li = document.createElement("li");
    li.append(row);
    return li;
  }));
}

function hoverCrop(index) {
  for (const el of document.querySelectorAll("#sources [data-crop], #from-frame [data-crop]")) {
    el.classList.toggle("hovered", el.dataset.crop === index);
  }
}

function drawFromFrame() {
  $("from-frame").replaceChildren(...fromFrame().map(({ c, i }) => cropMark("from-frame", cropRect(c), i)));
}

function loadCollapsed() {
  try {
    return new Set(JSON.parse(localStorage.getItem(collapsedKey(S.ws.key)) ?? "[]"));
  } catch {
    return new Set();
  }
}

function toggleCollapsed(id) {
  if (!S.collapsed.delete(id)) S.collapsed.add(id);
  try {
    localStorage.setItem(collapsedKey(S.ws.key), JSON.stringify([...S.collapsed]));
  } catch { /* the list still collapses; it just won't be remembered */ }
  drawScreens();
}

function defaultNewPlace() {
  const place = JSON.stringify(newScreenPlace(S.screen));
  if (place === S.defaulted) return;
  S.defaulted = place;
  $("new-screen").elements.parent.value = place;
}

const inTreeOrder = (screens) => treeOrder(S.project).filter((s) => screens.includes(s));

const screenOption = (s, label, value) => Object.assign(option(label, value), { title: pathOf(s.id) });

const placeOptions = (screens) => [
  option("(no variant)", {}),
  ...S.project.variants.map((x) => option(`Variant: ${x.name}`, { variant: x.id })),
  ...inTreeOrder(screens).map((s) => screenOption(s, pathOf(s.id), { parent: s.id })),
];

function screenRow({ screen: s, depth, children, collapsed, match }) {
  const li = document.createElement("li");
  li.style.paddingLeft = `${16 + depth * 16}px`;
  li.classList.toggle("no-match", !match);
  const twisty = document.createElement(children ? "button" : "span");
  twisty.className = children ? "twisty" : "no-twisty";
  if (children) {
    twisty.textContent = collapsed ? "▸" : "▾";
    twisty.title = collapsed ? "Expand" : "Collapse";
    twisty.setAttribute("aria-expanded", String(!collapsed));
    twisty.addEventListener("click", () => toggleCollapsed(s.id));
  }
  const b = document.createElement("button");
  b.textContent = s.name;
  b.title = pathOf(s.id);
  b.dataset.screen = s.id;
  b.classList.toggle("selected", s.id === S.screen);
  b.addEventListener("click", () => selectScreen(s.id));
  li.append(twisty, b);
  const home = S.project.variants.find((x) => x.home === s.id);
  if (home) {
    const mark = Object.assign(document.createElement("span"), { className: "home", textContent: "⌂", title: `The home of ${home.name}` });
    li.append(mark);
  }
  const crops = count(s.layers.length, "crop");
  li.append(Object.assign(document.createElement("span"), {
    className: "count", textContent: crops, title: `${crops} and ${count(s.hotspots.length, "hotspot")} of its own` }));
  return li;
}

function variantHeading(id) {
  const li = document.createElement("li");
  li.className = "variant-heading";
  li.dataset.variant = JSON.stringify(id);
  const name = Object.assign(document.createElement("span"), { className: "name", textContent: variantLabel(id) });
  li.append(Object.assign(document.createElement("span"), { className: id === null ? "folder none" : "folder" }), name);
  if (id !== null) {
    const open = Object.assign(document.createElement("button"), { className: "variant-menu-open", textContent: "⋯", title: `Rename ${variantLabel(id)}, set its home or delete it` });
    open.setAttribute("aria-haspopup", "dialog");
    open.setAttribute("aria-expanded", String(S.variantMenu === id));
    // Taking the focus would rename on mousedown, redrawing the tree under the pointer, so the click would be lost.
    open.addEventListener("mousedown", (e) => e.preventDefault());
    open.addEventListener("click", () => openVariantMenu(S.variantMenu === id ? null : id));
    li.append(open);
  }
  return li;
}

function drawScreens() {
  const groups = variantGroups(S.project).map(({ id, screens }) => ({ id, rows: treeRows(screens, S.collapsed, S.filter) }));
  const shown = S.filter.trim() ? groups.filter((g) => g.rows.length) : groups;
  $("screens").replaceChildren(...shown.flatMap(({ id, rows }) => [variantHeading(id), ...rows.map(screenRow)]));
  if (!shown.length && S.filter.trim()) {
    $("screens").append(Object.assign(document.createElement("li"), { className: "empty", textContent: "No screen's name holds that" }));
  }
  const screen = currentScreen();
  $("screen-variant").textContent = screen ? `Variant: ${variantLabel(variantOf(screen))}` : "";
  $("breadcrumb").textContent = screen ? pathOf(screen.id) : "";
  $("screen-name").disabled = !screen;
  $("screen-name").value = screen?.name ?? "";
  $("parent").disabled = !screen;
  $("parent").replaceChildren(...placeOptions(screen ? parentChoices(S.project.screens, screen.id) : []));
  $("parent").value = JSON.stringify(screen ? placeOf(screen) : {});
  fill($("new-screen").elements.parent, placeOptions(S.project.screens));
  defaultNewPlace();
  drawVariantMenu();
  drawSwitchState();
  drawUsed();
}

function drawSwitchState() {
  const drawn = switchArea() !== null;
  $("switch-state").textContent = `Variant switch: ${drawn ? "drawn" : "none"}`;
  $("draw-switch").replaceChildren(drawn ? "Redraw " : "Draw ", Object.assign(document.createElement("kbd"), { textContent: "S" }));
}

// The menu's fields follow the project, as an undo may rename the variant or take it away, but never take the focus.
function drawVariantMenu() {
  const variant = S.project.variants.find((x) => x.id === S.variantMenu);
  if (!variant) {
    S.variantMenu = null;
    $("variant-menu").hidden = true;
    return;
  }
  if (document.activeElement !== $("variant-name")) $("variant-name").value = variant.name;
  const mine = S.project.screens.filter((s) => variantOf(s) === variant.id);
  fill($("variant-home"), [option("(no home)", null), ...inTreeOrder(mine).map((s) => screenOption(s, pathOf(s.id), s.id))]);
  $("variant-home").value = JSON.stringify(variant.home ?? null);
}

// A name being typed is renamed before the menu forgets its variant, as leaving the field does, since a press on a ⋯
// leaves the focus in the field. The rename redraws the tree, so the ⋯ buttons are found only after it.
function openVariantMenu(id) {
  if (document.activeElement === $("variant-name")) $("variant-name").blur();
  S.variantMenu = id;
  const menu = $("variant-menu");
  menu.hidden = id === null;
  let anchor = null;
  for (const b of document.querySelectorAll("#screens .variant-menu-open")) {
    const mine = JSON.parse(b.closest(".variant-heading").dataset.variant) === id;
    b.setAttribute("aria-expanded", String(mine));
    if (mine) anchor = b;
  }
  if (id === null) return;
  drawVariantMenu();
  const r = anchor.getBoundingClientRect();
  Object.assign(menu.style, { left: `${r.right + 6}px`, top: `${Math.min(r.top, innerHeight - menu.offsetHeight - 8)}px` });
  $("variant-name").focus();
  $("variant-name").select();
}

function closeVariantMenu() {
  if (S.variantMenu === null) return;
  openVariantMenu(null);
}

function setupVariants() {
  const name = $("variant-name");
  const current = () => S.project.variants.find((x) => x.id === S.variantMenu)?.name ?? "";
  name.addEventListener("change", () => {
    if (S.variantMenu) guard(() => edit("rename variant", renameVariant(S.project, S.variantMenu, name.value)));
    name.value = current();
  });
  name.addEventListener("keydown", (e) => {
    if (e.key === "Escape") name.value = current();
    if (e.key === "Enter") name.blur();
  });
  $("variant-home").addEventListener("change", () => guard(() => edit("set variant home", setVariantHome(S.project, S.variantMenu, chosen($("variant-home"))))));
  $("delete-variant").addEventListener("click", () => guard(() => {
    edit("delete variant", deleteVariant(S.project, S.variantMenu));
    closeVariantMenu();
  }));
  $("variant-menu").addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    closeVariantMenu();
  });
  addEventListener("pointerdown", (e) => {
    if (!e.target.closest("#variant-menu, .variant-menu-open")) closeVariantMenu();
  });

  const form = $("new-variant");
  const adding = (on) => {
    form.hidden = !on;
    $("add-variant").hidden = on;
    if (on) form.elements.variantName.focus();
  };
  $("add-variant").addEventListener("click", () => adding(true));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    guard(() => {
      edit("add variant", addVariant(S.project, form.elements.variantName.value).project);
      form.elements.variantName.value = "";
      adding(false);
    });
  });
  form.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    form.elements.variantName.value = "";
    adding(false);
  });
  $("draw-switch").addEventListener("click", () => setMode("switch"));
  const filter = $("tree-filter");
  const setFilter = (text) => {
    S.filter = filter.value = text;
    drawScreens();
  };
  filter.addEventListener("input", () => setFilter(filter.value));
  filter.addEventListener("keydown", (e) => { if (e.key === "Escape") setFilter(""); });
}

function selectScreen(id) {
  S.screen = id;
  S.selected = null;
  S.pending = null;
  drawScreens();
  drawScreen();
}

const option = (label, value) => new Option(label, JSON.stringify(value));

function fill(select, options) {
  const was = select.value;
  select.replaceChildren(...options);
  if (options.some((o) => o.value === was)) select.value = was;
}

const chosen = (select) => (select.value ? JSON.parse(select.value) : null);

const gotoOptions = () => gotoTargets(S.project).map(({ id, path }) => Object.assign(option(path, { goto: id }), { title: path }));

function drawGotos() {
  fill($("pending-hotspot").elements.action, gotoOptions());
  fill($("goes-to"), gotoOptions());
}

const selectedOwn = () => ownItem(currentScreen(), S.selected);

// The selected hotspot as stored, on its owner where it is inherited, ghosts included.
function selectedHotspot() {
  if (S.selected?.kind !== "hotspot") return null;
  const { screen, item } = inheritedSelected() ? atOwner(S.selected) : { screen: S.screen, item: S.selected };
  return ownItem(S.project.screens.find((s) => s.id === screen), item);
}

function selectedGhost() {
  if (!inheritedSelected()) return null;
  const { kind, owner, index } = S.selected;
  return hiddenHere(S.project.screens, S.screen).find((x) => x.kind === kind && x.owner === owner && x.index === index) ?? null;
}

const KIND = { layer: "Crop", hotspot: "Hotspot", switch: "Variant switch" };
const xywh = ([x, y, w, h]) => [["x", x], ["y", y], ["w", w], ["h", h]];

// The selected item's facts, as rows of labelled values: read-only, as the screen view is where they change. An edit
// redraws before the caller updates the selection, so the item named may be gone.
function itemFacts() {
  if (grouped() || !S.selected || inheritedSelected()) return [];
  if (S.selected.kind === "switch") return switchArea() ? [{ label: "", cells: xywh(switchArea()) }] : [];
  const item = selectedOwn();
  if (!item) return [];
  const order = (list) => ({ label: "Order", cells: [["", `${S.selected.index + 1} of ${list.length}`]] });
  if (S.selected.kind === "hotspot") return [{ label: "", cells: xywh(item.rect) }, order(currentScreen().hotspots)];
  return [
    { label: "Frame", cells: [["", item.frame]] },
    { label: "src", cells: xywh(item.src) },
    { label: "at", cells: [["x", item.at[0]], ["y", item.at[1]]] },
    order(currentScreen().layers),
  ];
}

function factRow({ label, cells }) {
  const row = document.createElement("div");
  row.className = "fact";
  const name = document.createElement("span");
  name.className = "fact-label";
  name.textContent = label;
  row.append(name, ...cells.map(([k, v]) => {
    const cell = document.createElement("span");
    cell.className = "num";
    const key = document.createElement("i");
    key.textContent = k;
    cell.append(key, String(v));
    return cell;
  }));
  return row;
}

function drawItem() {
  const item = selectedOwn();
  const ghost = selectedGhost();
  const inherited = inheritedSelected();
  const hiddenAbove = ghost !== null && ghost.by !== S.screen;
  const badge = grouped() || !S.selected || S.selected.kind === "switch" ? null : ghost ? "Ghost" : inherited ? "Inherited" : "Own";
  $("item-kind").textContent = grouped() ? count(S.selection.length, "item") : S.selected ? KIND[S.selected.kind] : "Selected item";
  $("item-badge").hidden = badge === null;
  $("item-badge").textContent = badge ?? "";
  $("item-badge").dataset.kind = badge?.toLowerCase() ?? "";
  $("item-none").hidden = S.selection.length > 0;
  $("item-facts").replaceChildren(...itemFacts().map(factRow));
  $("share").hidden = item === null;
  $("share").setAttribute("aria-checked", String(Boolean(item?.inherit)));
  $("shared-from").hidden = !inherited;
  $("shared-from-head").textContent = ghost ? "Ghost · read-only" : "Inherited · read-only";
  $("delete-selected").hidden = inherited || S.selection.length === 0;
  for (const id of ["show-in-video", "lower", "raise"]) $(id).hidden = selectedCrop() === null || grouped();
  for (const id of ["copy-selected", "cut-selected"]) $(id).hidden = !grouped();
  $("shared-from-name").textContent = inherited ? pathOf(S.selected.owner) : "";
  $("shared-from-text").textContent = !ghost ? "Shared from" : hiddenAbove ? `Hidden by ${pathOf(ghost.by)} · shared from` : "Hidden here · shared from";
  $("hide-here").hidden = ghost !== null;
  $("show-here").hidden = ghost === null || hiddenAbove;
  $("go-to-owner").hidden = hiddenAbove;
  $("go-to-hider").hidden = !hiddenAbove;
  $("go-to-hider").textContent = hiddenAbove ? `Go to ${pathOf(ghost.by)}` : "";
  const hotspot = selectedHotspot();
  $("goes-to-field").hidden = hotspot === null || inherited;
  $("goes-to-shown").hidden = hotspot === null || !inherited;
  $("goes-to").value = JSON.stringify(hotspot ? { goto: hotspot.do.goto } : null);
  $("goes-to-path").textContent = hotspot ? pathOf(hotspot.do.goto) : "";
}

function changeGoto() {
  if (S.selected?.kind === "hotspot" && !inheritedSelected()) {
    guard(() => edit("change hotspot target", setGoto(S.project, S.screen, S.selected.index, chosen($("goes-to")).goto)));
  }
  $("goes-to").blur();
  drawScreen();
}

// Selects the selected inherited item on another screen, where items() names it the same.
function goWithSelection(screen, item) {
  selectScreen(screen);
  S.selected = item;
  drawScreen();
}

function goToOwner() {
  if (!inheritedSelected()) return;
  const { screen, item } = atOwner(S.selected);
  goWithSelection(screen, item);
}

function goToHider() {
  const ghost = selectedGhost();
  if (ghost) goWithSelection(ghost.by, S.selected);
}

function selectedSharedId() {
  const { screen, item } = atOwner(S.selected);
  return ownItem(S.project.screens.find((s) => s.id === screen), item).id;
}

// The selection stays, now a ghost, or shown again, so the other button undoes it in place.
function setSelectedHidden(on) {
  if (!inheritedSelected()) return;
  guard(() => edit(on ? "hide shared item" : "show shared item", setHidden(S.project, S.screen, selectedSharedId(), on)));
}

function toggleShare() {
  const item = selectedOwn();
  if (item) guard(() => edit(item.inherit ? "stop sharing item" : "share item", setInherit(S.project, S.screen, S.selected, !item.inherit)));
}

function drawScreen() {
  const stage = $("screen-view");
  const render = $("screen-render");
  const overlay = $("overlay");
  const screen = currentScreen();
  $("pending-hotspot").hidden = !(S.pending && S.mode === "hotspot");
  drawGotos();
  drawSource();
  drawItem();
  $("canvas-empty").hidden = screen !== null;
  if (!screen) {
    $("screen-size").textContent = "";
    render.replaceChildren();
    overlay.replaceChildren();
    drawFromFrame();
    return;
  }
  const [x, y, w, h] = boxOf(screen);
  $("screen-size").textContent = `${w} × ${h}`;
  const drawn = canvas(screen);
  const ghostCrops = drawn.layers.filter((c) => c.hiddenBy);
  const ghostHotspots = drawn.hotspots.filter((h) => h.hiddenBy);
  // The view reaches round the ghosts too, which may lie outside the screen's box, so each can be clicked.
  const [viewX, viewY, viewW, viewH] = enclose([[x, y, w, h], ...ghostCrops.map(cropRect), ...ghostHotspots.map((g) => g.rect)]);
  const fits = stage.clientWidth / viewW;
  const { origin: [vx, vy], k } = S.held ?? { origin: [viewX, viewY], k: viewScale({ zoom: S.zoom, fits, expanded: S.expanded === "screen" }) };
  fit(stage, [viewX + viewW - vx, viewY + viewH - vy], k);
  // The view's top left is the frame point [vx, vy]. The renderer draws the box's top left at its own 0,0,
  // and the overlay's marks keep frame coordinates, as items do.
  Object.assign(stage.dataset, { ox: vx, oy: vy });
  Object.assign(render.style, { left: `${x - vx}px`, top: `${y - vy}px` });
  Object.assign(overlay.style, { left: `${-vx}px`, top: `${-vy}px` });
  Object.assign($("from-frame").style, { left: `${-vx}px`, top: `${-vy}px` });
  const seen = shown(screen);
  render.replaceChildren(renderScreen(document, seen, imageFor, S.project.video.size));
  overlay.replaceChildren(...screenMarks(screen, drawn).map(paintMark));
  drawFromFrame();
  $("zoom-fit").textContent = `${S.zoom === null ? "Fit · " : ""}${Math.round(k * 100)}%`;
}

// Every hotspot shows where it goes on a tag under it. The selected one's, and those it inherits or hides, always
// show; the rest show on hover, or with Labels.
function screenMarks(screen, drawn) {
  const marks = [];
  const named = items(drawn).map((x) => x.item);
  const selected = (item) => S.selection.some((x) => sameItem(x, item));
  drawn.layers.forEach((c) => {
    if (c.hiddenBy) marks.push({ cls: "ghost-crop", rect: cropRect(c), image: imageFor(c) });
    else if (c.owner !== undefined) marks.push({ cls: "inherited-crop", rect: cropRect(c) });
  });
  drawn.hotspots.forEach((h, i) => {
    const item = named[drawn.layers.length + i];
    const [kind, suffix] = h.hiddenBy ? ["ghost", " · hidden"] : h.owner !== undefined ? ["inherited", ""] : ["own", ""];
    const [x, y, , hh] = h.rect;
    marks.push({ cls: kind === "ghost" ? "ghost-hotspot" : `hotspot-outline ${kind}`, rect: h.rect });
    marks.push({ cls: `goto-tag ${kind}${selected(item) ? " picked" : ""}`, at: [x, y + hh], item,
      text: `${kind === "own" ? "" : "⇣ "}→ ${pathOf(h.do.goto, true)}${suffix}`, title: pathOf(h.do.goto) });
  });
  if (switchArea()) {
    const [x, y, , h] = switchArea();
    marks.push({ cls: "switch-outline", rect: switchArea() });
    marks.push({ cls: "switch-tag", text: "⇄ variant switch", title: "", at: [x, y + h] });
  }
  for (const rect of selectedBoxes(screen)) marks.push({ cls: "selected-item", rect });
  const box = selectedBox(screen);
  if (box && resizable(S.selected)) marks.push(...handleMarks(box));
  for (const rect of [S.pending, S.lasso].filter(Boolean)) marks.push({ cls: "marquee", rect });
  return marks;
}

// Shows the tag of the hotspot under the pointer, which the overlay draws without taking the pointer.
function hoverTag(e) {
  const screen = currentScreen();
  const hit = screen && !e.buttons ? itemAt(canvas(screen), toNatural($("screen-view"), e), switchArea()) : null;
  const key = hit && JSON.stringify(hit);
  for (const tag of $("overlay").querySelectorAll(".goto-tag")) tag.classList.toggle("hover", tag.dataset.item === key);
}

function keepingMiddle(change) {
  const stage = $("screen-view");
  const at = (scroll) => scroll / Number(stage.dataset.k) + Number(stage.dataset.oy);
  const middle = at(stage.scrollTop + stage.clientHeight / 2);
  change();
  stage.scrollTop = (middle - Number(stage.dataset.oy)) * Number(stage.dataset.k) - stage.clientHeight / 2;
}

function setZoom(zoom) {
  keepingMiddle(() => { S.zoom = zoom; drawScreen(); });
}

function setLabels(on) {
  S.labels = on;
  $("screen-view").classList.toggle("labels", on);
  $("labels").setAttribute("aria-pressed", String(on));
}

function setupZoom() {
  const k = () => Number($("screen-view").dataset.k);
  $("zoom-out").addEventListener("click", () => setZoom(zoomStep(k(), -1)));
  $("zoom-in").addEventListener("click", () => setZoom(zoomStep(k(), 1)));
  $("zoom-fit").addEventListener("click", () => setZoom(null));
  $("labels").addEventListener("click", () => setLabels(!S.labels));
  $("screen-view").addEventListener("pointermove", hoverTag);
  $("screen-view").addEventListener("pointerleave", hoverTag);
}

const MODES = { v: "move", h: "hotspot", s: "switch" };

// The mode in force already is no change, so V in Select keeps the selection.
function setMode(mode) {
  if (mode === S.mode) return;
  document.querySelector(`input[name=mode][value=${mode}]`).checked = true;
  S.mode = mode;
  S.pending = null;
  S.selected = null;
  drawScreen();
}

function drawSwitch() {
  const rect = S.pending;
  S.pending = null;
  if (rect) {
    guard(() => {
      edit("draw variant switch", setVariantSwitch(S.project, rect));
      setMode("move");
      S.selected = { kind: "switch" };
    });
  }
  drawScreen();
}

const isOwn = (item) => item !== null && item.owner === undefined && item.kind !== "switch";
const spanned = (a, b) => enclose([[...a, 0, 0], [...b, 0, 0]]);

// A Shift-drag selects the screen's own items inside its box. One too small to be a box is a Shift-click, which adds
// the own item under it to the selection or takes it out.
function finishLasso(at) {
  const box = S.lasso;
  S.lasso = null;
  const screen = currentScreen();
  if (box[2] >= 2 || box[3] >= 2) {
    S.selection = ownWithin(screen, box);
  } else {
    const hit = itemAt(canvas(screen), at, switchArea());
    const own = S.selection.filter(isOwn);
    if (isOwn(hit)) S.selection = own.some((x) => sameItem(x, hit)) ? own.filter((x) => !sameItem(x, hit)) : [...own, hit];
  }
  drawScreen();
}

// In Select, a press on a handle of the selected item resizes it, and one inside a selected switch area moves it,
// as crops usually cover it; one on an item of a group moves the group; any other press selects the topmost item
// there. With Shift, a press starts a box to select within instead.
function setupScreen() {
  const stage = $("screen-view");
  let from = null;      // the selected crop's at, when the drag began
  let handle = null;    // the handle being dragged, or null to move the selection
  let before = null;
  // While a drag is held, the view keeps the mapping it began with, so the pointer keeps its place on the
  // screen as the box moves under it.
  const hold = (onDown) => (p, e) => {
    if (onDown(p, e) === false) return false;
    S.held = { origin: [Number(stage.dataset.ox), Number(stage.dataset.oy)], k: Number(stage.dataset.k) };
  };
  onDrag(stage,
    hold((p, e) => {
      const screen = currentScreen();
      if (!screen) return false;
      if (S.mode === "move" && e.shiftKey) {
        S.lasso = spanned(p, p);
        return;
      }
      const box = S.mode === "move" ? selectedBox(screen) : null;
      handle = box && resizable(S.selected) ? handleAt(box, p, HANDLE / Number(stage.dataset.k)) : null;
      if (S.mode === "move") {
        const keep = handle !== null || (box && S.selected.kind === "switch" && inside(box, p));
        if (!keep) {
          const hit = itemAt(canvas(screen), p, switchArea());
          const inGroup = grouped() && S.selection.some((x) => sameItem(x, hit));
          if (!inGroup) S.selected = hit;
          drawScreen();
        }
        const crop = selectedCrop();
        if (!grouped() && crop === null && !resizable(S.selected)) return false;
        from = crop === null ? null : screen.layers[crop].at;
        before = S.history;
      } else {
        S.pending = null;
      }
    }),
    (a, b) => {
      const screen = currentScreen();
      if (S.lasso) {
        S.lasso = spanned(a, b);
        drawScreen();
      } else if (S.mode === "move") {
        const by = [b[0] - a[0], b[1] - a[1]];
        const crop = selectedCrop();
        guard(() => (grouped() ? edit("move items", moveItems(before.present, S.screen, S.selection, by), before)
          : crop !== null ? edit("move crop", moveCrop(before.present, S.screen, crop, [Math.round(from[0] + by[0]), Math.round(from[1] + by[1])]), before)
          : handle ? edit(`resize ${NOUN[S.selected.kind]}`, resizeItem(before.present, S.screen, S.selected, handle, by), before)
          : edit(`move ${NOUN[S.selected.kind]}`, moveItem(before.present, S.screen, S.selected, by), before)));
      } else {
        S.pending = rectBetween(a, b, spaceOf(screen));
        drawScreen();
      }
    },
    (a) => {
      S.held = null;
      if (S.lasso) return finishLasso(a);
      if (S.mode !== "move" && S.pending && (S.pending[2] < 2 || S.pending[3] < 2)) S.pending = null;
      if (S.mode === "switch") return drawSwitch();
      if (S.pending && S.hidden.has("inspector")) setSidebar("inspector", true);
      drawScreen();
      if (S.pending) $("pending-hotspot").elements.action.focus();
    });

  for (const r of document.querySelectorAll("input[name=mode]")) {
    r.addEventListener("change", () => {
      // A click leaves the focus on the hidden radio, where onKey ignores every key; arrows between modes keep it.
      if (!r.matches(":focus-visible")) r.blur();
      setMode(r.value);
    });
  }
  $("pending-hotspot").addEventListener("submit", (e) => {
    e.preventDefault();
    guard(() => {
      edit("add hotspot", addHotspot(S.project, S.screen, { rect: S.pending, do: JSON.parse(e.target.elements.action.value) }));
      S.pending = null;
      drawScreen();
    });
  });
  $("new-screen").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.target;
    guard(() => {
      const { project, id } = addScreen(S.project, { name: f.elements.screenName.value, place: chosen(f.elements.parent) });
      edit("add screen", project);
      selectScreen(id);
      f.elements.screenName.value = "";
    });
  });
}

function nudge(dx, dy) {
  const crop = selectedCrop();
  if (grouped()) {
    guard(() => edit("move items", moveItems(S.project, S.screen, S.selection, [dx, dy])));
  } else if (crop !== null) {
    const { at } = currentScreen().layers[crop];
    guard(() => edit("move crop", moveCrop(S.project, S.screen, crop, [at[0] + dx, at[1] + dy])));
  } else if (resizable(S.selected)) {
    guard(() => edit(`move ${NOUN[S.selected.kind]}`, moveItem(S.project, S.screen, S.selected, [dx, dy])));
  }
}

function deleteSelected() {
  if (grouped()) {
    guard(() => {
      edit("delete items", deleteItems(S.project, S.screen, S.selection));
      S.selected = null;
      drawScreen();
    });
    return;
  }
  const item = S.selected;
  if (!item || inheritedSelected()) return;
  const remove = {
    layer: () => deleteCrop(S.project, S.screen, item.index),
    hotspot: () => deleteHotspot(S.project, S.screen, item.index),
    switch: () => setVariantSwitch(S.project, null),
  };
  guard(() => {
    edit(`delete ${NOUN[item.kind]}`, remove[item.kind]());
    S.selected = null;
    drawScreen();
  });
}

// Enter and blur both land here, so a name already saved is no edit.
function renameCurrentScreen() {
  const field = $("screen-name");
  const screen = currentScreen();
  if (!screen || field.value.trim() === screen.name) return;
  guard(() => edit("rename screen", renameScreen(S.project, S.screen, field.value)));
  field.value = currentScreen().name;
}

function duplicateCurrentScreen() {
  if (!S.screen) return;
  guard(() => {
    const { project, id } = duplicateScreen(S.project, S.screen);
    edit("duplicate screen", project);
    selectScreen(id);
    $("screen-name").select();
  });
}

function deleteCurrentScreen() {
  if (!S.screen) return;
  guard(() => {
    edit("delete screen", deleteScreen(S.project, S.screen));
    selectScreen(S.project.screens[0]?.id ?? null);
  });
}

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function moveCurrentScreen(place) {
  const before = S.project;
  edit("move screen", setPlace(before, S.screen, place));
  const { gained, lost, pruned } = moved(before, S.project, S.screen);
  const parts = [
    ...(gained || lost ? [`${pathOf(S.screen)} now shows ${count(gained, "more shared item")}, ${lost} fewer, for it and its descendants`] : []),
    ...(pruned ? [count(pruned, "hide no longer applies", "hides no longer apply")] : []),
  ];
  status(parts.join("; "));
}

// Returns false with nothing selected, leaving the key to the browser.
function copySelection(cut) {
  const screen = currentScreen();
  if (!screen || S.selection.length === 0) return false;
  const { clip, skipped } = copyItems(screen, S.selection);
  const n = clip.layers.length + clip.hotspots.length;
  const skip = skipped ? `; ${count(skipped, "inherited item")} skipped` : "";
  if (n === 0) return status(`nothing to ${cut ? "cut" : "copy"}${skip}`);
  guard(() => {
    if (cut) {
      edit("cut items", deleteItems(S.project, S.screen, S.selection.filter(isOwn)));
      S.selected = null;
      drawScreen();
    }
    S.clip = clip;
    status(`${cut ? "cut" : "copied"} ${count(n, "item")}${skip}`);
  });
}

// Returns false with nothing copied, leaving the key to the browser.
function paste() {
  if (!S.clip) return false;
  if (!S.screen) return refuse("create or select a screen first");
  guard(() => {
    const { project, items: pasted } = pasteItems(S.project, S.screen, S.clip);
    edit("paste items", project);
    S.selection = pasted;
    focusArea("screen");
    drawScreen();
    const links = linksElsewhere(S.project.screens, S.screen, S.clip.hotspots)
      .map(({ variant, count: n }) => `${count(n, "link goes", "links go")} to ${variant === null ? "screens in no variant" : `${variantLabel(variant)} screens`}`);
    status([`pasted ${count(pasted.length, "item")}`, ...links].join("; "));
  });
}

// +1 paints the selected crop later, over its neighbour; -1 earlier, under it.
function restack(by) {
  const crop = selectedCrop();
  if (crop === null) return;
  const to = crop + by;
  if (to < 0 || to >= currentScreen().layers.length) return;
  guard(() => {
    edit("restack crop", reorderCrop(S.project, S.screen, crop, to));
    S.selected = cropItem(to);
    drawScreen();
  });
}


// S.saved becomes the history the store kept, which edits made while it was in flight have since replaced.
// The store may keep it in another form with the same present, which the editor then carries on from.
async function put() {
  const history = S.history;
  if (history === S.saved) return;
  let kept;
  try {
    kept = await S.ws.store.save(history);
  } catch (e) {
    if (e.name === "Conflict") $("conflict").hidden = false;
    throw e;
  }
  if (S.history === history) S.history = kept;
  S.saved = kept;
}

const save = () => S.autosave.flush();

function takeTheirs() {
  const theirs = S.ws.store.load();
  if (theirs === null) return refuse("that version is no longer kept here: keep this tab's instead");
  S.history = S.saved = theirs;
  S.selected = null;
  S.pending = null;
  if (!currentScreen()) S.screen = S.project.screens[0]?.id ?? null;
  if (!selectedAnnotation()) S.annotation = null;
  $("conflict").hidden = true;
  status("loaded the version the other tab saved");
  showSave();
  drawScreens();
  drawScreen();
  drawAnnotations();
}

function keepMine() {
  S.ws.store.keepMine();
  $("conflict").hidden = true;
  S.saved = null;
  save();
}

async function exportWireframe() {
  await save();
  if (isDirty()) return;
  try {
    status(await S.ws.exporter.export(S.project));
  } catch (e) {
    refuse(`export failed: ${e.message}`);
  }
}

// The preview is drawn once every frame its crops are cut from has its image, as it draws each screen once; it shows
// empty until then, and Esc closes it.
async function preview(open) {
  $("preview").hidden = !open;
  S.preview?.stop();
  S.preview = null;
  if (!open) return;
  const { screens, variants, variantSwitch, video: { size } } = S.project;
  const opening = S.opening = {};
  try {
    await Promise.all([...new Set(screens.flatMap((s) => s.layers.map((c) => c.frame)))].map(S.images.get));
  } catch (e) {
    if (S.opening === opening) $("preview").hidden = true;
    return refuse(`can't preview: ${e.message}`);
  }
  if (S.opening !== opening || $("preview").hidden) return;
  const wireframe = { start: S.screen ?? screens[0]?.id, size, screens, variants, variantSwitch };
  S.preview = present($("preview-root"), wireframe, imageFor, { close: () => preview(false) });
}


// The frame view is hidden while the screen view is expanded, so it is fitted again on the way back.
function layout() {
  if (S.expanded !== "screen") fitFrame();
  drawRuler();
  drawScreen();
}

// The frame fits its area both ways, at a whole px width, so the view's width and its scale agree exactly.
function fitFrame() {
  const area = $("frame-area");
  const stage = $("frame-view");
  const [w, h] = S.project.video.size;
  const width = Math.floor(Math.min(area.clientWidth, area.clientHeight * w / h));
  stage.style.width = `${width}px`;
  fit(stage, [w, h], width / w);
}

function loadSplit() {
  try {
    return parseSplit(localStorage.getItem(SPLIT));
  } catch {
    return DEFAULT_SPLIT;
  }
}

function showSplit() {
  const main = document.querySelector("main");
  const [source, canvas] = splitFr(S.split);
  main.style.setProperty("--source-fr", `${source}fr`);
  main.style.setProperty("--canvas-fr", `${canvas}fr`);
  $("split").setAttribute("aria-valuenow", String(Math.round(S.split * 100)));
}

function setSplit(r) {
  S.split = r;
  try {
    if (r === DEFAULT_SPLIT) localStorage.removeItem(SPLIT);
    else localStorage.setItem(SPLIT, String(r));
  } catch { /* the split still moves; it just won't be remembered */ }
  showSplit();
  layout();
}

function splitTo(left) {
  const style = getComputedStyle(document.querySelector("main"));
  const min = (name) => parseFloat(style.getPropertyValue(name));
  const total = $("source-panel").getBoundingClientRect().width + $("canvas-pane").getBoundingClientRect().width;
  setSplit(splitAt(left, total, [min("--source-min"), min("--canvas-min")]));
}

function setupSplit() {
  const split = $("split");
  const sourceLeft = () => $("source-panel").getBoundingClientRect().left;
  split.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const grab = e.clientX - split.getBoundingClientRect().left;
    split.setPointerCapture(e.pointerId);
    const move = (ev) => splitTo(ev.clientX - grab - sourceLeft());
    split.addEventListener("pointermove", move);
    split.addEventListener("pointerup", () => split.removeEventListener("pointermove", move), { once: true });
  });
  split.addEventListener("dblclick", () => setSplit(DEFAULT_SPLIT));
  // The divider takes its own arrows, as a field does, so they move it rather than step the frame.
  split.addEventListener("keydown", (e) => {
    const dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!dir || e.altKey || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    e.stopPropagation();
    splitTo($("source-panel").getBoundingClientRect().width + dir * (e.shiftKey ? 50 : 10));
  });
}

function expand(view) {
  keepingMiddle(() => {
    S.expanded = view;
    document.body.classList.toggle("expanded", view === "screen");
    document.body.classList.toggle("source-expanded", view === "source");
    for (const [id, key, mine] of [["expand", "F", "screen"], ["expand-source", "E", "source"]]) {
      $(id).textContent = view === mine ? "Collapse" : "Expand";
      $(id).title = view === mine ? `${key} or Esc` : key;
    }
    layout();
  });
  if (view) focusArea(view === "screen" ? "screen" : "frame");
}

const toggleExpanded = (view) => expand(S.expanded === view ? null : view);

function loadHidden() {
  try {
    const kept = JSON.parse(localStorage.getItem(HIDDEN) ?? "[]");
    return new Set(SIDEBARS.filter((s) => Array.isArray(kept) && kept.includes(s)));
  } catch {
    return new Set();
  }
}

function showSidebars() {
  for (const name of SIDEBARS) document.body.classList.toggle(`hide-${name}`, S.hidden.has(name));
}

function setSidebar(name, shown) {
  if (shown) S.hidden.delete(name); else S.hidden.add(name);
  try {
    localStorage.setItem(HIDDEN, JSON.stringify([...S.hidden]));
  } catch { /* the sidebar still hides; it just won't be remembered */ }
  showSidebars();
  layout();
}

const toggleSidebar = (name) => setSidebar(name, S.hidden.has(name));

function focusArea(area) {
  S.area = area;
  for (const el of document.querySelectorAll(".stage")) el.classList.toggle("focused", el.dataset.area === area);
}

const ARROW = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const arrow = (e, by) => ARROW[e.key].map((v) => v * by);
const nudging = () => S.area === "screen" && (grouped() || selectedCrop() !== null || resizable(S.selected));

// Each is the action of the shortcut of that id in shortcuts.js. One that returns false leaves the key to the browser.
const EDITOR = {
  step: (e) => {
    if (nudging()) { nudge(...arrow(e, e.shiftKey ? 10 : 1)); return; }
    setRate(0);
    seek(S.frame + arrow(e, e.shiftKey ? 5 : 1)[0]);
  },
  shuttle: (e) => { setRate(shuttle(S.rate, e.key.toUpperCase())); },
  play: () => { setRate(shuttle(S.rate, "Space")); },
  nudgeFrame: (e) => {
    if (S.area !== "frame") return false;
    nudgeFrameBox(arrow(e, e.shiftKey ? 10 : 1));
  },
  addCrop: () => { addCurrentCrop(); },
  showInVideo: () => { showSelectedInVideo(); },
  nudge: (e) => { if (nudging()) nudge(...arrow(e, e.shiftKey ? 10 : 1)); },
  delete: () => { if (S.area === "screen") deleteSelected(); },
  restack: (e) => { if (S.area === "screen") restack(e.key === "[" ? -1 : 1); },
  goesTo: () => {
    if ($("goes-to-field").hidden) return false;
    $("goes-to").focus();
  },
  copy: () => copySelection(false),
  cut: () => copySelection(true),
  paste: () => paste(),
  mark: (e) => { mark((e.key.toLowerCase() === "i" ? markIn : markOut)(S.draft, S.frame)); },
  point: () => { mark(markPoint(S.frame)); },
  stepAnnotation: (e) => { stepToAnnotation(e.key === "," ? -1 : 1); },
  escape: () => {
    if (S.variantMenu !== null) return closeVariantMenu();
    if (!$("log").hidden) return showLog(false);
    if (S.expanded) return expand(null);
    S.crop = null; S.selected = null; S.pending = null; S.annotation = null; S.draft = null;
    drawCrop(); drawScreen(); drawAnnotations(); focusArea("frame");
  },
  undo: () => { stepHistory(UNDO); },
  redo: () => { stepHistory(REDO); },
  save: () => { save(); },
  help: () => { help(true); },
  mode: (e) => { setMode(MODES[e.key.toLowerCase()]); },
  preview: () => { preview(true); },
  expand: () => { toggleExpanded("screen"); },
  expandSource: () => { toggleExpanded("source"); },
  toggleTree: () => { toggleSidebar("tree"); },
  toggleInspector: () => { toggleSidebar("inspector"); },
};
const PREVIEW = {
  escape: () => { preview(false); },
  preview: () => { preview(false); },
  save: EDITOR.save,
  mode: (e) => (e.key.toLowerCase() === "h" && S.preview ? S.preview.toggleHints() : false),
};
const HELP = { escape: () => { help(false); }, help: () => { help(false); } };

function onKey(e) {
  if (e.target.closest("input, select, textarea")) return;
  const layer = $("help").open ? HELP : !$("preview").hidden ? PREVIEW : EDITOR;
  const action = layer[shortcutFor(e)];
  if (!action || action(e) === false) return;
  e.preventDefault();
}

function help(open) {
  if (open) {
    S.helpReturn = document.activeElement;
    $("help").showModal();
  } else {
    $("help").close();
  }
}

function setupHelp() {
  const dialog = $("help");
  const mac = isMac(navigator);
  $("help-list").replaceChildren(...GROUPS.map((g) => {
    const section = document.createElement("section");
    const name = document.createElement("h3");
    name.textContent = g.name;
    const list = document.createElement("dl");
    for (const s of g.shortcuts) {
      const keys = document.createElement("dt");
      for (const k of s.keys) {
        const kbd = document.createElement("kbd");
        kbd.textContent = keyLabel(k, mac);
        keys.append(kbd);
      }
      const what = document.createElement("dd");
      what.textContent = s.what;
      list.append(keys, what);
    }
    section.append(name, list);
    return section;
  }));
  dialog.addEventListener("close", () => S.helpReturn?.focus());
  dialog.addEventListener("click", (e) => { if (e.target === dialog) help(false); });
  $("help-open").addEventListener("click", () => help(true));
  $("help-close").addEventListener("click", () => help(false));
}


async function load(ws) {
  const missing = unhandled(EDITOR);
  if (missing.length) throw new Error(`shortcuts with no action: ${missing.join(", ")}`);
  S.ws = ws;
  S.history = S.saved = ws.history;
  status(ws.fresh ? "new project" : "loaded");
  S.images = frameImages(ws.frames, { onReady: redrawImages, onError: (e) => refuse(`can't show a crop's frame: ${e.message}`) });
  S.autosave = autosaver({ save: put, delay: AUTOSAVE, timers: globalThis, onChange: savedOrFailed });
  showSave();
  S.screen = S.project.screens[0]?.id ?? null;
  S.collapsed = loadCollapsed();
  const { count, size: [w, h] } = S.project.video;
  $("recording").textContent = `${ws.name} · ${count} frames · ${w}×${h}`;
  const { warnings } = ws.frames;
  $("frames-warning").textContent = warnings.length ? "⚠ Frame numbers may differ from ffmpeg's" : "";
  $("frames-warning").title = warnings.join("\n");
  Object.assign($("frame"), { width: w, height: h });

  S.split = loadSplit();
  showSplit();
  S.hidden = loadHidden();
  showSidebars();
  setupSplit();
  addEventListener("resize", layout);
  layout();
  setupTimeline();
  setupFrame();
  setupScreen();
  setupZoom();
  setupVariants();
  setupAnnotations();
  setupHelp();
  drawScreens();
  drawAnnotations();
  seek(0);
  focusArea("frame");

  for (const el of document.querySelectorAll("[data-area]")) {
    el.addEventListener("pointerdown", () => focusArea(el.dataset.area));
  }
  addEventListener("keydown", onKey);
  addEventListener("beforeunload", (e) => { if (isDirty()) e.preventDefault(); });
  $("undo").addEventListener("click", () => stepHistory(UNDO));
  $("redo").addEventListener("click", () => stepHistory(REDO));
  $("save").addEventListener("click", save);
  showNudge();
  $("file-save").addEventListener("click", () => saveFile().catch((e) => refuse(`can't save the project file: ${e.message}`)));
  $("nudge").addEventListener("click", () => $("file-save").click());
  $("file-open").addEventListener("click", () => $("project-file").click());
  $("project-file").addEventListener("change", async (e) => {
    const [file] = e.target.files;
    e.target.value = "";
    if (!file) return;
    try {
      openFile({ project: await readProjectFile(file), name: file.name });
    } catch (err) {
      refuse(err.message);
    }
  });
  $("conflict-theirs").addEventListener("click", takeTheirs);
  $("conflict-mine").addEventListener("click", keepMine);
  $("save-retry").addEventListener("click", save);
  $("export").addEventListener("click", exportWireframe);
  $("add-crop").addEventListener("click", addCurrentCrop);
  $("duplicate-screen").addEventListener("click", duplicateCurrentScreen);
  $("delete-screen").addEventListener("click", deleteCurrentScreen);
  $("screen-name").addEventListener("blur", renameCurrentScreen);
  $("screen-name").addEventListener("keydown", (e) => {
    if (e.key === "Escape") e.target.value = currentScreen()?.name ?? "";
    if (e.key === "Enter" || e.key === "Escape") e.target.blur();
  });
  $("parent").addEventListener("change", (e) => {
    if (S.screen) guard(() => moveCurrentScreen(chosen(e.target)));
    drawScreens();
  });
  $("delete-selected").addEventListener("click", deleteSelected);
  $("show-in-video").addEventListener("click", showSelectedInVideo);
  $("lower").addEventListener("click", () => restack(-1));
  $("raise").addEventListener("click", () => restack(1));
  $("share").addEventListener("click", toggleShare);
  $("copy-selected").addEventListener("click", () => copySelection(false));
  $("cut-selected").addEventListener("click", () => copySelection(true));
  $("goes-to").addEventListener("change", changeGoto);
  $("go-to-owner").addEventListener("click", goToOwner);
  $("go-to-hider").addEventListener("click", goToHider);
  $("hide-here").addEventListener("click", () => setSelectedHidden(true));
  $("show-here").addEventListener("click", () => setSelectedHidden(false));
  $("expand").addEventListener("click", () => toggleExpanded("screen"));
  $("expand-source").addEventListener("click", () => toggleExpanded("source"));
  for (const name of SIDEBARS) {
    $(`toggle-${name}`).addEventListener("click", () => setSidebar(name, false));
    $(`show-${name}`).addEventListener("click", () => setSidebar(name, true));
  }
  $("log-open").addEventListener("click", () => showLog($("log").hidden));
  addEventListener("pointerdown", (e) => { if (!e.target.closest("#log, #log-open")) showLog(false); });
  $("preview-open").addEventListener("click", () => preview(true));
}

async function main() {
  startPage({
    onOpen: (ws, imported) => load(ws).then(() => imported && guard(() => openFile(imported))).catch((e) => refuse(e.message)),
    refuse,
    onCompact: (lost) => status(`saved in less room: undo and redo reach ${lost} fewer edits`),
    onConflict: () => { $("conflict").hidden = false; },
  });
}

main().then(() => dispatchEvent(new Event("tool-started")), (e) => dispatchEvent(new CustomEvent("tool-failed", { detail: e })));

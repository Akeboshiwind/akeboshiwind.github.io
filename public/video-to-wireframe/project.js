// Every function returns a new project and throws on an illegal one.

import { moveRect, resizeRect, enclose } from "./rect.js";
import { screenBox as boxOf, screenVariant, resolve, sharedAbove, inherited } from "./render.js";
import { parseAnnotations } from "./annotations.js";
import { ancestry, treeRows } from "./tree.js";
import { only } from "./keys.js";

const fail = (msg) => { throw new Error(msg); };

// The variant's name, where the screen is in one, then each ancestor's, then the screen's. Wants only { variants, screens }.
export function screenPath({ variants, screens }, id) {
  const variant = screenVariant(screens, id);
  return [...(variant === null ? [] : [variants.find((x) => x.id === variant).name]), ...ancestry(screens, id).map((s) => s.name)];
}

export function formatPath(parts, { short = false } = {}) {
  const initial = (part) => [...part.trimStart()][0].toUpperCase();
  return parts.map((part, i) => (short && i < parts.length - 1 ? initial(part) : part)).join(" › ");
}

const pathOf = (p, id) => formatPath(screenPath(p, id));

export function variantGroups({ variants, screens }) {
  const variantOf = (s) => screenVariant(screens, s.id);
  const ids = [...variants.map((x) => x.id), ...(screens.some((s) => variantOf(s) === null) ? [null] : [])];
  return ids.map((id) => ({ id, screens: screens.filter((s) => variantOf(s) === id) }));
}

export const treeOrder = (p) => variantGroups(p).flatMap((g) => treeRows(g.screens, new Set()).map((r) => r.screen));

export const gotoTargets = (p) => treeOrder(p).map((s) => ({ id: s.id, path: pathOf(p, s.id) }));

export function newProject({ count, fps, size }) {
  return parseProject({
    video: { count, fps, size },
    screens: [],
    variants: [],
    annotations: [],
  });
}

const isInt = (v) => Number.isInteger(v);
const isNat = (v) => isInt(v) && v >= 0;
const isPos = (v) => isInt(v) && v > 0;

function ints(v, n, test, what) {
  if (!Array.isArray(v) || v.length !== n || !v.every(test)) fail(`${what}: ${JSON.stringify(v)}`);
  return [...v];
}

const rect = (v, what) => {
  const [x, y, w, h] = ints(v, 4, isInt, what);
  if (!(w > 0 && h > 0)) fail(`${what}: empty ${JSON.stringify(v)}`);
  return [x, y, w, h];
};

function text(v, what) {
  if (typeof v !== "string" || v.trim() === "") fail(`${what}: empty`);
  return v;
}

function parseVideo(v) {
  only(v, ["count", "fps", "size"], "video");
  if (!isPos(v.count)) fail(`video count: ${v.count}`);
  if (!(typeof v.fps === "number" && Number.isFinite(v.fps) && v.fps > 0)) fail(`video fps: ${v.fps}`);
  return { count: v.count, fps: v.fps, size: ints(v.size, 2, isPos, "video size") };
}

function parseMark(x, ids) {
  if (x.inherit === undefined) {
    if (x.id !== undefined) fail(`an item has an id only when inherited: ${JSON.stringify(x.id)}`);
    return {};
  }
  if (x.inherit !== true) fail(`inherit: ${JSON.stringify(x.inherit)}`);
  const id = text(x.id, "id of an inherited item");
  if (ids.has(id)) fail(`inherited item id twice: ${id}`);
  ids.add(id);
  return { id, inherit: true };
}

function parseCrop(c, video, ids) {
  only(c, ["frame", "src", "at", "id", "inherit"], "crop");
  if (!isNat(c.frame) || c.frame >= video.count) fail(`crop frame: ${c.frame}`);
  const src = rect(c.src, "crop src");
  const [x, y, w, h] = src;
  const [fw, fh] = video.size;
  if (x < 0 || y < 0 || x + w > fw || y + h > fh) fail(`crop src outside the frame: ${JSON.stringify(src)}`);
  return { frame: c.frame, src, at: ints(c.at, 2, isInt, "crop at"), ...parseMark(c, ids) };
}

function list(v, what) {
  if (!Array.isArray(v)) fail(`${what}: not a list`);
  return v;
}

function parseAction(a, screenIds) {
  only(a, ["goto"], "hotspot action");
  if (a.goto === undefined) fail("hotspot action: no goto");
  if (!screenIds.has(a.goto)) fail(`goto: no screen ${JSON.stringify(a.goto)}`);
  return { goto: a.goto };
}

function parseHotspot(h, screenIds, ids) {
  only(h, ["rect", "on", "do", "id", "inherit"], "hotspot");
  if (h.on !== "click") fail(`hotspot on: ${h.on}`);
  return { rect: rect(h.rect, "hotspot rect"), on: "click", do: parseAction(h.do, screenIds), ...parseMark(h, ids) };
}

function parsePlace({ id, parent, variant }, screenIds, variantIds) {
  if (variant !== undefined) {
    if (parent !== undefined) fail(`${id}: only a top-level screen has a variant`);
    if (!variantIds.has(variant)) fail(`variant of ${id}: no variant ${JSON.stringify(variant)}`);
    return { variant };
  }
  if (parent === undefined) return {};
  if (!screenIds.has(parent)) fail(`parent of ${id}: no screen ${JSON.stringify(parent)}`);
  return { parent };
}

function refuseCycles(screens) {
  const parentOf = new Map(screens.map((s) => [s.id, s.parent]));
  for (const s of screens) {
    const path = [s.id];
    for (let up = s.parent; up !== undefined; up = parentOf.get(up)) {
      if (path.includes(up)) fail(`cycle: ${[...path.slice(path.indexOf(up)), up].join(" › ")}`);
      path.push(up);
    }
  }
}

function parseHide(v) {
  if (v === undefined) return {};
  const hide = list(v, "hide").map((x) => text(x, "hidden id"));
  hide.forEach((x, i) => { if (hide.indexOf(x) !== i) fail(`hidden id twice: ${x}`); });
  return hide.length ? { hide } : {};
}

const hideable = (screens, id) => new Set(sharedAbove(screens, id).map((x) => x.item.id));

function checkHides(screens, variants) {
  for (const s of screens) {
    const ok = hideable(screens, s.id);
    for (const id of s.hide ?? []) if (!ok.has(id)) fail(`${pathOf({ variants, screens }, s.id)} hides ${JSON.stringify(id)}, which no screen above it shares`);
  }
  return screens;
}

function pruneHides(screens) {
  return screens.map(({ hide, ...s }) => {
    const ok = hideable(screens, s.id);
    const kept = (hide ?? []).filter((id) => ok.has(id));
    return kept.length ? { ...s, hide: kept } : s;
  });
}

// [{ id, name, home? }], in the order the switch cycles through them. A screen's variant is its top-level
// ancestor's, so a home is checked once the screens are.
function parseVariants(v) {
  const variants = list(v, "variants").map((x) => {
    only(x, ["id", "name", "home"], "variant");
    const id = text(x.id, "variant id");
    return { id, name: text(x.name, `name of variant ${id}`).trim(), ...(x.home === undefined ? {} : { home: x.home }) };
  });
  variants.forEach((x, i) => { if (variants.findIndex((y) => y.id === x.id) !== i) fail(`variant id twice: ${x.id}`); });
  return variants;
}

function checkHomes(variants, screens) {
  for (const variant of variants.filter((x) => "home" in x)) {
    const home = screens.find((s) => s.id === variant.home) ?? fail(`home of ${variant.name}: no screen ${JSON.stringify(variant.home)}`);
    const there = screenVariant(screens, home.id);
    if (there !== variant.id) fail(`${pathOf({ variants, screens }, home.id)} can't be the home of ${variant.name}: it is in ${there === null ? "no variant" : variants.find((x) => x.id === there).name}`);
  }
}

// Spread into the project, so one without a switch area has no variantSwitch key at all.
const parseVariantSwitch = (v) => (v === undefined ? {} : { variantSwitch: rect(v, "variant switch") });

export const parseProject = (raw) => parse(raw, checkHides);

// hides(screens) checks or prunes the screens' hides, once their parents are known to reach the top level.
function parse(raw, hides) {
  only(raw, ["video", "screens", "variants", "variantSwitch", "annotations"], "project");
  const video = parseVideo(raw.video);
  const variants = parseVariants(raw.variants);
  const variantIds = new Set(variants.map((x) => x.id));
  const screensRaw = list(raw.screens, "screens");
  const screenIds = new Set();
  for (const s of screensRaw) {
    only(s, ["id", "name", "parent", "variant", "layers", "hotspots", "hide"], `screen ${JSON.stringify(s?.id)}`);
    const id = text(s.id, "screen id");
    if (screenIds.has(id)) fail(`duplicate screen id: ${id}`);
    screenIds.add(id);
  }
  const itemIds = new Set();
  const parsed = screensRaw.map((s) => ({
    id: s.id,
    name: text(s.name, "screen name"),
    ...parsePlace(s, screenIds, variantIds),
    layers: list(s.layers, "layers").map((c) => parseCrop(c, video, itemIds)),
    hotspots: list(s.hotspots, "hotspots").map((h) => parseHotspot(h, screenIds, itemIds)),
    ...parseHide(s.hide),
  }));
  refuseCycles(parsed);
  const screens = hides(parsed, variants);
  checkHomes(variants, screens);
  const annotations = parseAnnotations(raw.annotations, video.count);
  return { video, screens, variants, ...parseVariantSwitch(raw.variantSwitch), annotations };
}

const findVariant = (p, id) => p.variants.find((x) => x.id === id) ?? fail(`no variant ${id}`);

function editVariant(p, id, edit) {
  findVariant(p, id);
  return parseProject({ ...p, variants: p.variants.map((x) => (x.id === id ? edit(x) : x)) });
}

export function addVariant(p, name) {
  text(name, "variant name");
  const id = unique(slug(name, "variant"), new Set(p.variants.map((x) => x.id)));
  return { project: parseProject({ ...p, variants: [...p.variants, { id, name }] }), id };
}

// The id stays as addVariant derived it: screens and the switch's cycling name it.
export function renameVariant(p, id, name) {
  return editVariant(p, id, (variant) => ({ ...variant, name: text(name, "variant name") }));
}

export function setVariantHome(p, id, home) {
  return editVariant(p, id, ({ home: _, ...variant }) => (home === null ? variant : { ...variant, home }));
}

export function deleteVariant(p, id) {
  const variant = findVariant(p, id);
  const roots = p.screens.filter((s) => s.variant === id).map((s) => pathOf(p, s.id));
  if (roots.length) fail(`can't delete ${variant.name}: ${roots.join(", ")} ${roots.length === 1 ? "is" : "are"} in it`);
  return parseProject({ ...p, variants: p.variants.filter((x) => x.id !== id) });
}

export function setVariantSwitch(p, rect) {
  const { variantSwitch: _, ...rest } = p;
  return parseProject(rect === null ? rest : { ...rest, variantSwitch: rect });
}

export function addAnnotation(p, { track, label, start, end }) {
  const id = unique(slug(text(label, "annotation label").trim(), "note"), new Set(p.annotations.map((a) => a.id)));
  const annotation = { id, track, label, start, ...(end === undefined ? {} : { end }) };
  return { project: parseProject({ ...p, annotations: [...p.annotations, annotation] }), id };
}

export function editAnnotation(p, id, changes) {
  if (!p.annotations.some((a) => a.id === id)) fail(`no annotation ${id}`);
  return parseProject({ ...p, annotations: p.annotations.map((a) => (a.id === id ? { ...a, ...changes } : a)) });
}

export function deleteAnnotation(p, id) {
  if (!p.annotations.some((a) => a.id === id)) fail(`no annotation ${id}`);
  return parseProject({ ...p, annotations: p.annotations.filter((a) => a.id !== id) });
}

function slug(name, fallback) {
  return name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || fallback;
}

function unique(base, taken) {
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

// place: { parent }, { variant } for the top level of a variant, or {} for the top level in no variant.
const withPlace = ({ parent: _, variant: __, ...s }, place) => ({ ...s, ...place });

export const placeOf = (s) => (s.parent !== undefined ? { parent: s.parent } : s.variant !== undefined ? { variant: s.variant } : {});

// Every edit to the screens comes through here, so an edit that leaves a hide naming nothing drops it, where the
// parser refuses one in a project it loads.
const withScreens = (p, screens) => parse({ ...p, screens }, pruneHides);

export function addScreen(p, { name, place = {} }) {
  text(name, "screen name");
  const id = unique(slug(name, "screen"), new Set(p.screens.map((s) => s.id)));
  const screen = withPlace({ id, name, layers: [], hotspots: [] }, place);
  return { project: withScreens(p, [...p.screens, screen]), id };
}

function editScreen(p, screenId, edit) {
  if (!p.screens.some((s) => s.id === screenId)) fail(`no screen ${screenId}`);
  return withScreens(p, p.screens.map((s) => (s.id === screenId ? edit(s) : s)));
}

export function setPlace(p, screenId, place) {
  return editScreen(p, screenId, (s) => withPlace(s, place));
}

// The id stays as addScreen derived it from the first name: hotspots and parents name it.
export function renameScreen(p, screenId, name) {
  const trimmed = text(name, "screen name").trim();
  return editScreen(p, screenId, (s) => ({ ...s, name: trimmed }));
}

export function duplicateScreen(p, screenId) {
  const original = p.screens.find((s) => s.id === screenId) ?? fail(`no screen ${screenId}`);
  const name = `${original.name} copy`;
  const id = unique(slug(name, "screen"), new Set(p.screens.map((s) => s.id)));
  const own = (list) => structuredClone(list.filter((x) => !x.inherit));
  const copy = withPlace({ ...original, id, name, layers: own(original.layers), hotspots: own(original.hotspots) }, { parent: screenId });
  return { project: withScreens(p, [...p.screens, copy]), id };
}

function editList(p, screenId, key, edit) {
  return editScreen(p, screenId, (s) => ({ ...s, [key]: edit(s[key]) }));
}

const editCrops = (p, screenId, edit) => editList(p, screenId, "layers", edit);

export function addCrop(p, screenId, crop) {
  return editCrops(p, screenId, (layers) => [...layers, crop]);
}

export function moveCrop(p, screenId, index, at) {
  return editCrops(p, screenId, (layers) => {
    if (!layers[index]) fail(`no layer ${index} on ${screenId}`);
    return layers.map((c, i) => (i === index ? { ...c, at } : c));
  });
}

// handle resizes src, as rect.js's resizeRect names it, and null moves it, within the frame. at moves with
// src's left and top, so a point of the frame that stays in the crop stays where it was on the screen.
export function recropCrop(p, screenId, index, handle, by) {
  const bounds = [0, 0, ...p.video.size];
  return editCrops(p, screenId, (layers) => {
    const c = layers[index] ?? fail(`no layer ${index} on ${screenId}`);
    const src = handle ? resizeRect(c.src, handle, by, bounds) : moveRect(c.src, by, bounds);
    const at = [c.at[0] + src[0] - c.src[0], c.at[1] + src[1] - c.src[1]];
    return layers.map((x, i) => (i === index ? { ...c, src, at } : x));
  });
}

export function addHotspot(p, screenId, { rect, do: action }) {
  return editList(p, screenId, "hotspots", (hotspots) => [...hotspots, { rect, on: "click", do: action }]);
}

function at(list, index, what) {
  if (!isNat(index) || index >= list.length) fail(`no ${what} ${index}`);
  return list[index];
}

const without = (list, index) => list.filter((_, i) => i !== index);

const allHotspots = (p) => p.screens.flatMap((s) => s.hotspots.map((h) => ({ h, screen: s.id, name: `${pathOf(p, s.id)} [${h.rect.join(", ")}]` })));

export function deleteScreen(p, screenId) {
  const doomed = p.screens.find((s) => s.id === screenId) ?? fail(`no screen ${screenId}`);
  const from = allHotspots(p).filter(({ h, screen }) => h.do.goto === screenId && screen !== screenId).map((x) => x.name);
  if (from.length) fail(`can't delete ${pathOf(p, screenId)}: hotspots go to it from ${from.join("; ")}`);
  const homeOf = p.variants.find((x) => x.home === screenId);
  if (homeOf) fail(`can't delete ${pathOf(p, screenId)}: it is the home of ${homeOf.name}`);
  const up = placeOf(doomed);
  return withScreens(p, p.screens.filter((s) => s.id !== screenId).map((s) => (s.parent === screenId ? withPlace(s, up) : s)));
}

export function deleteCrop(p, screenId, index) {
  return editCrops(p, screenId, (layers) => {
    at(layers, index, `layer on ${screenId}:`);
    return without(layers, index);
  });
}

export function reorderCrop(p, screenId, from, to) {
  return editCrops(p, screenId, (layers) => {
    const crop = at(layers, from, `layer on ${screenId}:`);
    at(layers, to, `layer on ${screenId}:`);
    const rest = without(layers, from);
    return [...rest.slice(0, to), crop, ...rest.slice(to)];
  });
}

export function setGoto(p, screenId, index, goto) {
  return editList(p, screenId, "hotspots", (hotspots) => {
    const h = at(hotspots, index, `hotspot on ${screenId}:`);
    return hotspots.map((x, i) => (i === index ? { ...h, do: { goto } } : x));
  });
}

export function deleteHotspot(p, screenId, index) {
  return editList(p, screenId, "hotspots", (hotspots) => {
    at(hotspots, index, `hotspot on ${screenId}:`);
    return without(hotspots, index);
  });
}

const LISTS = { layer: "layers", hotspot: "hotspots" };

export function setInherit(p, screenId, { kind, owner, index }, on) {
  if (owner !== undefined) fail(`shared from ${owner}: share or stop sharing it there`);
  const key = LISTS[kind] ?? fail(`a ${kind} can't be inherited`);
  const taken = new Set(p.screens.flatMap((s) => [...s.layers, ...s.hotspots]).flatMap((x) => (x.inherit ? [x.id] : [])));
  return editList(p, screenId, key, (list) => {
    const { id: _, inherit: __, ...bare } = at(list, index, `${kind} on ${screenId}:`);
    const marked = on ? { ...bare, id: unique(`${screenId}-${kind === "layer" ? "crop" : kind}`, taken), inherit: true } : bare;
    return list.map((x, i) => (i === index ? marked : x));
  });
}

// The hide is checked before the edit, which would otherwise prune a hide naming nothing.
export function setHidden(p, screenId, id, on) {
  const screen = p.screens.find((s) => s.id === screenId) ?? fail(`no screen ${screenId}`);
  if (on && !hideable(p.screens, screenId).has(id)) fail(`no screen above ${pathOf(p, screenId)} shares ${JSON.stringify(id)}`);
  if (!on && !(screen.hide ?? []).includes(id)) fail(`${pathOf(p, screenId)} doesn't hide ${JSON.stringify(id)}`);
  return editScreen(p, screenId, ({ hide = [], ...s }) => {
    const rest = hide.filter((x) => x !== id);
    return on ? { ...s, hide: [...rest, id] } : rest.length ? { ...s, hide: rest } : s;
  });
}

// The shared items a screen's hides keep off it, in sharedAbove()'s order and as it names them, each with `by`: the
// screen whose hide does, the nearest ancestor hiding it, else the screen itself, as a screen can't show here what an
// ancestor hides. For the editor alone: resolve(), which the preview and the export draw, leaves these out.
export function hiddenHere(screens, id) {
  const [self, ...above] = ancestry(screens, id).reverse();
  const hider = (itemId) => [...above, self].find((s) => s.hide?.includes(itemId));
  return sharedAbove(screens, id).flatMap((x) => {
    const by = hider(x.item.id);
    return by ? [{ ...x, by: by.id }] : [];
  });
}

export function withGhosts(screens, id) {
  const screen = screens.find((s) => s.id === id);
  const by = new Map(hiddenHere(screens, id).map((x) => [x.item.id, x.by]));
  const of = (kind) => sharedAbove(screens, id).filter((x) => x.kind === kind)
    .map(({ owner, index, item }) => ({ ...item, owner, index, ...(by.has(item.id) && { hiddenBy: by.get(item.id) }) }));
  return { ...screen, layers: [...of("layer"), ...screen.layers], hotspots: [...of("hotspot"), ...screen.hotspots] };
}

// What a move of screenId from before to after changed: the shared items it shows that it didn't, those it no
// longer shows, and the hides the move left naming nothing, which pruning dropped. A screen under it shows the same
// change, less what it hides itself.
export function moved(before, after, screenId) {
  const ids = (p) => new Set(inherited(p.screens, screenId).map((x) => x.item.id));
  const was = ids(before), now = ids(after);
  const hides = (p) => p.screens.reduce((n, s) => n + (s.hide?.length ?? 0), 0);
  return { gained: [...now].filter((x) => !was.has(x)).length, lost: [...was].filter((x) => !now.has(x)).length, pruned: hides(before) - hides(after) };
}

// In the renderer's paint order, so the last hit is the one drawn on top. On a screen from resolve(), an inherited
// item is named { kind, owner, index }, by its owner and its index there; the screen's own follow, as { kind, index }.
export function items(screen, variantSwitch = null) {
  const listed = (kind, list, rect) => {
    const inherited = list.filter((x) => x.owner !== undefined).length;
    return list.map((x, i) => ({ item: x.owner === undefined ? { kind, index: i - inherited } : { kind, owner: x.owner, index: x.index }, rect: rect(x) }));
  };
  return [
    ...listed("layer", screen.layers, (c) => [...c.at, c.src[2], c.src[3]]),
    ...listed("hotspot", screen.hotspots, (h) => h.rect),
    ...(variantSwitch ? [{ item: { kind: "switch" }, rect: variantSwitch }] : []),
  ];
}

// The crop or hotspot a selection names among its screen's own; null for the variant switch, and for an item it
// inherits, whose index is in its owner's list.
export function ownItem(screen, item) {
  const key = LISTS[item?.kind];
  return key && item.owner === undefined ? screen?.[key][item.index] ?? null : null;
}

// Where an inherited item lives: its owner, and the item as items() names it there.
export const atOwner = ({ kind, owner, index }) => ({ screen: owner, item: { kind, index } });

const cropSize = (c) => [c.src[2], c.src[3]];

export const screenBox = (p, s) => boxOf(resolve(p.screens, s.id), cropSize, p.video.size);

// [w, h] from the origin, in frame coordinates, that hotspots are kept within: as wide
// as the frame, so they go wherever a crop could put content, and down to the screen's bottom.
export function screenSpace(p, s) {
  const [, y, , h] = screenBox(p, s);
  return [p.video.size[0], y + h];
}

function boundsOn(p, s) {
  return [0, 0, ...screenSpace(p, s)];
}

function editRect(p, screenId, item, f) {
  const s = p.screens.find((x) => x.id === screenId) ?? fail(`no screen ${screenId}`);
  const bounds = boundsOn(p, s);
  if (item.kind === "switch") return setVariantSwitch(p, f(p.variantSwitch ?? fail("no variant switch area"), bounds));
  if (item.kind !== "hotspot") fail(`a ${item.kind} has no rect to move or resize`);
  if (item.owner !== undefined) fail(`shared from ${item.owner}: move it there`);
  return editList(p, screenId, "hotspots", (list) => {
    at(list, item.index, `${item.kind} on ${screenId}:`);
    return list.map((x, i) => (i === item.index ? { ...x, rect: f(x.rect, bounds) } : x));
  });
}

export function moveItem(p, screenId, item, by) {
  return editRect(p, screenId, item, (rect, bounds) => moveRect(rect, by, bounds));
}

export function resizeItem(p, screenId, item, handle, by) {
  return editRect(p, screenId, item, (rect, bounds) => resizeRect(rect, handle, by, bounds));
}

// The screen's own crops and hotspots lying wholly inside box, in paint order, as items() names them.
export function ownWithin(screen, [bx, by, bw, bh]) {
  return items(screen)
    .filter(({ item, rect: [x, y, w, h] }) => item.owner === undefined && x >= bx && y >= by && x + w <= bx + bw && y + h <= by + bh)
    .map((x) => x.item);
}

function ownIndices(s, list) {
  const picked = { layers: new Set(), hotspots: new Set() };
  for (const item of list) {
    if (item.owner !== undefined) fail(`shared from ${item.owner}: edit it there`);
    const key = LISTS[item.kind] ?? fail(`a ${item.kind} can't be selected with others`);
    at(s[key], item.index, `${item.kind}`);
    picked[key].add(item.index);
  }
  return picked;
}

// How far moveRect moves the box round rects, so hotspots moved together stop as one where the first meets an edge.
function stepWithin(rects, by, bounds) {
  if (rects.length === 0) return by.map(Math.round);
  const box = enclose(rects);
  const [x, y] = moveRect(box, by, bounds);
  return [x - box[0], y - box[1]];
}

export function moveItems(p, screenId, list, by) {
  const s = p.screens.find((x) => x.id === screenId) ?? fail(`no screen ${screenId}`);
  const { layers, hotspots } = ownIndices(s, list);
  const [dx, dy] = stepWithin(s.hotspots.filter((_, i) => hotspots.has(i)).map((h) => h.rect), by, boundsOn(p, s));
  return editScreen(p, screenId, (x) => ({
    ...x,
    layers: x.layers.map((c, i) => (layers.has(i) ? { ...c, at: [c.at[0] + dx, c.at[1] + dy] } : c)),
    hotspots: x.hotspots.map((h, i) => (hotspots.has(i) ? { ...h, rect: [h.rect[0] + dx, h.rect[1] + dy, h.rect[2], h.rect[3]] } : h)),
  }));
}

export function deleteItems(p, screenId, list) {
  const s = p.screens.find((x) => x.id === screenId) ?? fail(`no screen ${screenId}`);
  const { layers, hotspots } = ownIndices(s, list);
  return editScreen(p, screenId, (x) => ({ ...x, layers: x.layers.filter((_, i) => !layers.has(i)), hotspots: x.hotspots.filter((_, i) => !hotspots.has(i)) }));
}

// The selection's own crops and hotspots, as stored, in paint order; skipped counts what it inherits, ghosts included.
export function copyItems(screen, list) {
  const own = list.filter((x) => x.owner === undefined && x.kind !== "switch");
  const { layers, hotspots } = ownIndices(screen, own);
  const picked = (key, set) => screen[key].filter((_, i) => set.has(i));
  return { clip: { layers: picked("layers", layers), hotspots: picked("hotspots", hotspots) }, skipped: list.filter((x) => x.owner !== undefined).length };
}

// The clip's items become the screen's own, after those it holds, at the positions they were copied from.
export function pasteItems(p, screenId, { layers, hotspots }) {
  const s = p.screens.find((x) => x.id === screenId) ?? fail(`no screen ${screenId}`);
  const unshared = ({ id: _, inherit: __, ...x }) => x;
  const project = editScreen(p, screenId, (x) => ({ ...x, layers: [...x.layers, ...layers.map(unshared)], hotspots: [...x.hotspots, ...hotspots.map(unshared)] }));
  const named = (kind, list, from) => list.map((_, i) => ({ kind, index: from + i }));
  return { project, items: [...named("layer", layers, s.layers.length), ...named("hotspot", hotspots, s.hotspots.length)] };
}

// The variants other than screenId's that hotspots go to, null for no variant, with how many go to each, in first-seen order.
export function linksElsewhere(screens, screenId, hotspots) {
  const here = screenVariant(screens, screenId);
  const counts = new Map();
  for (const h of hotspots) {
    const variant = screenVariant(screens, h.do.goto);
    if (variant !== here) counts.set(variant, (counts.get(variant) ?? 0) + 1);
  }
  return [...counts].map(([variant, count]) => ({ variant, count }));
}

export function itemAt(screen, [x, y], variantSwitch = null) {
  const hit = items(screen, variantSwitch).findLast(({ rect: [rx, ry, w, h] }) => x >= rx && x < rx + w && y >= ry && y < ry + h);
  return hit?.item ?? null;
}

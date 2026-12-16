// It imports nothing: the export inlines it into a page that opens from file://.
// A layer is drawn from imageFor(layer) => { url, x, y, w, h }: the image, and the
// rectangle of it to show. The tool and the export store crops differently.

const FLASH = 900;

// The editor's tool.css declares the same tokens; keep the two in step.
export const HINT_TOKENS = {
  "--hint-click": "#4c8dff", "--hint-click-soft": "rgba(76, 141, 255, .14)",
  "--hint-switch": "#ffa23a", "--hint-switch-soft": "rgba(255, 162, 58, .14)",
};

const STYLE = `
:root { ${Object.entries(HINT_TOKENS).map(([k, v]) => `${k}: ${v};`).join(" ")} }
.wf-screen { position: relative; margin: 0 auto; background: #fff; overflow: clip; }
.wf-screen > * { position: absolute; box-sizing: border-box; }
.wf-layer { background-repeat: no-repeat; }
.wf-hotspot { cursor: pointer; }
.wf-hotspot:hover { outline: 2px solid var(--hint-click); }
.wf-hint { pointer-events: none; }
.wf-hint-click { border: 2px dashed var(--hint-click); background: var(--hint-click-soft); }
.wf-hint-switch { border: 2px solid var(--hint-switch); background: var(--hint-switch-soft); }
[data-hints=off] .wf-screen:not(.wf-flash) .wf-hint { display: none; }
.wf-flash .wf-hint { animation: wf-flash ${FLASH}ms ease-out; }
@keyframes wf-flash { from { box-shadow: 0 0 0 4px var(--hint-click-soft); } }
.wf-bar, .wf-index, .wf-hints-control { font: 13px/1.45 Inter, system-ui, -apple-system, sans-serif; color: #e7e9ed; }
.wf-bar { position: sticky; top: 0; z-index: 3; height: 40px; display: flex; align-items: center; gap: 8px; padding: 0 12px;
  background: #15171c; border-bottom: 1px solid #2a2e36; }
.wf-bar button, .wf-hints-control button { height: 28px; padding: 0 10px; border-radius: 6px; border: 1px solid #3a404a; background: #1c1f25;
  color: #e7e9ed; font: inherit; cursor: pointer; white-space: nowrap; }
.wf-bar button:hover:not(:disabled), .wf-hints-control button:hover { background: #252930; }
.wf-bar button:disabled { color: #6c7380; border-color: #2a2e36; cursor: default; }
.wf-bar button:focus-visible, .wf-index button:focus-visible, .wf-hints-control button:focus-visible { outline: 2px solid #3ecf9a; outline-offset: 2px; }
.wf-index-open[aria-expanded=true] { background: #2e333b; }
.wf-variant { height: 22px; padding: 0 8px; border-radius: 11px; background: #252930; color: #a4abb6; font-size: 12px; display: inline-flex; align-items: center; white-space: nowrap; }
.wf-path { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.wf-spacer { flex: 1; }
.wf-close { margin-left: 4px; }
.wf-index { position: fixed; top: 40px; left: 0; bottom: 0; z-index: 3; width: 280px; overflow-y: auto; padding: 8px 6px 16px; box-sizing: border-box;
  background: #15171c; border-right: 1px solid #3a404a; box-shadow: 8px 0 24px rgba(0, 0, 0, .4); }
.wf-index h3 { margin: 12px 8px 4px; font: 600 11px/1 Inter, system-ui, sans-serif; letter-spacing: .05em; text-transform: uppercase; color: #6c7380; }
.wf-index button { display: block; width: 100%; height: 26px; padding-right: 8px; border: 0; border-radius: 6px; background: transparent; color: #e7e9ed;
  font: inherit; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
.wf-index button:hover { background: #252930; }
.wf-index button[aria-current=page] { background: rgba(62, 207, 154, .14); box-shadow: inset 2px 0 #3ecf9a; }
.wf-hints-control { position: fixed; right: 12px; bottom: 12px; z-index: 3; display: flex; gap: 12px; align-items: center; padding: 6px 8px 6px 12px;
  border-radius: 10px; background: rgba(21, 23, 28, .94); border: 1px solid #3a404a; box-shadow: 0 8px 24px rgba(0, 0, 0, .5); font-size: 12px; color: #a4abb6; }
.wf-legend { display: flex; gap: 6px; align-items: center; }
.wf-legend .wf-hint { display: inline-block; width: 14px; height: 10px; box-sizing: border-box; }
`;

function ensureStyle(doc) {
  if (doc.getElementById("wf-style")) return;
  const style = doc.createElement("style");
  style.id = "wf-style";
  style.textContent = STYLE;
  doc.head.append(style);
}

// A screen's variant is its top-level ancestor's, or null where that has none. It lives here, not in project.js,
// so the export has it.
export function screenVariant(screens, id) {
  const byId = new Map(screens.map((s) => [s.id, s]));
  let s = byId.get(id);
  while (s.parent !== undefined) s = byId.get(s.parent);
  return s.variant ?? null;
}

function path(screens, id) {
  const byId = new Map(screens.map((s) => [s.id, s]));
  const up = [byId.get(id)];
  while (up[0].parent !== undefined) up.unshift(byId.get(up[0].parent));
  return up;
}

// Every crop and hotspot its ancestors mark `inherit`, whatever hides them, as { kind, owner, index, item }: owner
// the owning screen's id, and index the item's place in its list. Crops come before hotspots, and each root first,
// so a nearer ancestor's paints over a further one's.
export function sharedAbove(screens, id) {
  const ancestors = path(screens, id).slice(0, -1);
  const shared = (kind, key) => ancestors.flatMap((s) => s[key].flatMap((item, index) => (item.inherit ? [{ kind, owner: s.id, index, item }] : [])));
  return [...shared("layer", "layers"), ...shared("hotspot", "hotspots")];
}

// The items a screen shows that it doesn't own: sharedAbove() less those it or an ancestor hides, as a hide holds
// for every screen under the one that holds it.
export function inherited(screens, id) {
  const hidden = new Set(path(screens, id).flatMap((s) => s.hide ?? []));
  return sharedAbove(screens, id).filter((x) => !hidden.has(x.item.id));
}

// The screen as drawn: its inherited crops under its own, and its inherited hotspots under its own. An inherited
// item carries the `owner` and `index` inherited() names it by; the screen's own are as it holds them.
export function resolve(screens, id) {
  const screen = screens.find((s) => s.id === id);
  const up = inherited(screens, id);
  const of = (kind) => up.filter((x) => x.kind === kind).map(({ owner, index, item }) => ({ ...item, owner, index }));
  return { ...screen, layers: [...of("layer"), ...screen.layers], hotspots: [...of("hotspot"), ...screen.hotspots] };
}

// The home of the variant after `variant` among variants, cycling past the last to the first; never `variant`'s own.
// null from no variant, or where that variant has no home.
export function switchTarget(variant, variants) {
  const i = variants.findIndex((x) => x.id === variant);
  if (i === -1 || variants.length < 2) return null;
  return variants[(i + 1) % variants.length].home ?? null;
}

// origin: the top left of the screen's box, which is drawn at 0,0, as items keep frame coordinates.
function box(doc, cls, [x, y, w, h], [ox, oy]) {
  const el = doc.createElement("div");
  el.className = cls;
  Object.assign(el.style, { left: `${x - ox}px`, top: `${y - oy}px`, width: `${w}px`, height: `${h}px` });
  return el;
}

function layer(doc, imageFor, crop, origin) {
  const { url, x, y, w, h } = imageFor(crop);
  const d = box(doc, "wf-layer", [...crop.at, w, h], origin);
  d.style.backgroundImage = `url("${url}")`;
  d.style.backgroundPosition = `${-x}px ${-y}px`;
  return d;
}

// [x, y, w, h] round everything a screen holds, in frame coordinates, or null for nothing. cropSize(crop) is a
// crop's [w, h], as the tool and the export store crops differently. It lives here, not in project.js, so the
// export has it.
export function contentBox(screen, cropSize) {
  const all = [
    ...screen.layers.map((c) => [...c.at, ...cropSize(c)]),
    ...screen.hotspots.map(({ rect }) => rect),
  ];
  if (all.length === 0) return null;
  const l = Math.min(...all.map(([x]) => x)), t = Math.min(...all.map(([, y]) => y));
  const r = Math.max(...all.map(([x, , w]) => x + w)), b = Math.max(...all.map(([, y, , h]) => y + h));
  return [l, t, r - l, b - t];
}

export function screenBox(screen, cropSize, frameSize) {
  return contentBox(screen, cropSize) ?? [0, 0, ...frameSize];
}

const sizeOf = (imageFor) => (c) => { const { w, h } = imageFor(c); return [w, h]; };

// One scale for every screen, so moving between them never changes the size of things; never above 1.
export function fitScale({ screens, size }, imageFor, available) {
  if (screens.length === 0) return 1;
  const widest = Math.max(...screens.map((s) => screenBox(resolve(screens, s.id), sizeOf(imageFor), size)[2]));
  return Math.min(1, available / widest);
}

// The paint order is project.js's items() order; keep the two in step.
// variantSwitch, { rect, do }, is a hotspot over where the app lets you switch between its versions, above the
// screen's hotspots, or null for none.
// hints outlines where a click does something. The outlines are drawn after the items and let the pointer
// through, so the paint and hit orders stay items()'s.
export function renderScreen(doc, screen, imageFor, frameSize, { hints = false, variantSwitch = null, onAction = () => {} } = {}) {
  ensureStyle(doc);
  const el = doc.createElement("div");
  el.className = "wf-screen";
  el.dataset.screen = screen.id;
  const [ox, oy, width, height] = screenBox(screen, sizeOf(imageFor), frameSize);
  const origin = [ox, oy];
  Object.assign(el.style, { width: `${width}px`, height: `${height}px` });
  el.append(...screen.layers.map((c) => layer(doc, imageFor, c, origin)));
  const hotspot = (h, cls = "wf-hotspot") => {
    const d = box(doc, cls, h.rect, origin);
    d.addEventListener("click", () => onAction(h.do));
    return d;
  };
  el.append(...screen.hotspots.map((h) => hotspot(h)));
  if (variantSwitch) el.append(hotspot(variantSwitch, "wf-hotspot wf-switch"));
  if (hints) {
    el.append(...screen.hotspots.map((h) => box(doc, "wf-hint wf-hint-click", h.rect, origin)));
    if (variantSwitch) el.append(box(doc, "wf-hint wf-hint-switch", variantSwitch.rect, origin));
  }
  return el;
}

// Every screen, grouped by variant in the variants' order and then those in none, each group in tree order: a screen
// under its parent, siblings in the wireframe's order. A variant with no screens is left out.
export function screenIndex({ screens, variants = [] }) {
  const children = (parent) => screens.filter((s) => s.parent === parent);
  const walk = (s, depth) => [{ id: s.id, name: s.name, depth }, ...children(s.id).flatMap((c) => walk(c, depth + 1))];
  const tops = (variant) => children(undefined).filter((s) => (s.variant ?? null) === variant);
  return [...variants.map((p) => ({ variant: p.name, id: p.id })), { variant: null, id: null }]
    .map(({ variant, id }) => ({ variant, screens: tops(id).flatMap((s) => walk(s, 0)) }))
    .filter((g) => g.screens.length > 0);
}


// The root is zoomed to fit the widest screen to its container's width, as CSS zoom, unlike a transform,
// keeps hit-testing working. onShow gets each screen shown, as { id, variant, trail, canBack }: its variant's name or
// null, and the names on its path. back() returns to the screen before, along every screen a click went to.
export function play(root, wireframe, imageFor, { onShow = () => {}, timers = root.ownerDocument.defaultView } = {}) {
  const doc = root.ownerDocument;
  const fit = () => { root.style.zoom = String(fitScale(wireframe, imageFor, root.parentElement.clientWidth)); };
  const screens = new Map(wireframe.screens.map((s) => [s.id, s]));
  const variantName = (id) => (wireframe.variants ?? []).find((p) => p.id === id)?.name ?? null;
  const visited = [];
  let screen = null;
  let flashing = null;
  const switchOn = (s) => {
    const goto = wireframe.variantSwitch ? switchTarget(screenVariant(wireframe.screens, s.id), wireframe.variants ?? []) : null;
    return goto !== null && screens.has(goto) ? { rect: wireframe.variantSwitch, do: { goto } } : null;
  };
  const flash = (el) => {
    timers.clearTimeout(flashing);
    el.className = "wf-screen wf-flash";
    flashing = timers.setTimeout(() => { el.className = "wf-screen"; }, FLASH);
  };
  const show = (id) => {
    screen = screens.has(id) ? resolve(wireframe.screens, id) : null;
    if (screen) {
      const el = renderScreen(doc, screen, imageFor, wireframe.size, { hints: true, variantSwitch: switchOn(screen), onAction: (action) => go(action.goto) });
      el.addEventListener("click", (e) => { if (!e.target.className.split(" ").includes("wf-hotspot")) flash(el); });
      root.replaceChildren(el);
      onShow({ id, variant: variantName(screenVariant(wireframe.screens, id)), trail: path(wireframe.screens, id).map((s) => s.name), canBack: visited.length > 0 });
    } else {
      root.replaceChildren("No screens.");
    }
    root.scrollIntoView();
  };
  const go = (id) => {
    if (screen) visited.push(screen.id);
    show(id);
  };
  const back = () => { if (visited.length > 0) show(visited.pop()); };
  fit();
  show(wireframe.start);
  doc.defaultView.addEventListener("resize", fit);
  return { stop: () => doc.defaultView.removeEventListener("resize", fit), go, back };
}

// play() with its chrome: a bar above the root with Back, the screen index, the variant and the path, and a Close where
// close is given; the index's drawer; and a legend of the hints, with the control that hides and shows them.
export function present(root, wireframe, imageFor, { close = null, timers } = {}) {
  const doc = root.ownerDocument;
  const el = (tag, className, text = "") => Object.assign(doc.createElement(tag), { className, textContent: text });
  const button = (className, text, onClick) => {
    const b = el("button", className, text);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  };
  let player = null;

  const index = el("nav", "wf-index");
  index.hidden = true;
  index.setAttribute("aria-label", "Screens");
  const openIndex = (open) => {
    index.hidden = !open;
    indexButton.setAttribute("aria-expanded", String(open));
  };
  const items = screenIndex(wireframe).flatMap(({ variant, screens }) => {
    const rows = screens.map(({ id, name, depth }) => {
      const b = button("wf-index-item", name, () => { openIndex(false); player.go(id); });
      b.dataset.screen = id;
      b.style.paddingLeft = `${8 + 16 * depth}px`;
      return b;
    });
    index.append(el("h3", "wf-index-variant", variant ?? "No variant"), ...rows);
    return rows;
  });

  const back = button("wf-back", "← Back", () => player.back());
  back.title = "The screen before";
  const indexButton = button("wf-index-open", "☰ Screens", () => openIndex(index.hidden));
  indexButton.setAttribute("aria-expanded", "false");
  const variant = el("span", "wf-variant");
  const where = el("span", "wf-path");
  const bar = el("div", "wf-bar");
  bar.append(back, indexButton, variant, where, el("span", "wf-spacer"));
  if (close) {
    const b = button("wf-close", "Close", close);
    b.title = "Esc";
    bar.append(b);
  }

  const hints = button("wf-hints", "", () => toggleHints());
  hints.id = "hints";
  const legend = el("span", "wf-legend");
  legend.append(el("span", "wf-hint wf-hint-click"), "click ·", el("span", "wf-hint wf-hint-switch"), "variant switch");
  const control = el("div", "wf-hints-control");
  control.id = "hints-control";
  control.append(legend, hints);
  // The choice persists where storage allows, as file:// may not.
  const storage = () => { try { return doc.defaultView.localStorage ?? null; } catch { return null; } };
  const showHints = (on) => {
    root.dataset.hints = on ? "on" : "off";
    hints.textContent = on ? "Hide hints (H)" : "Show hints (H)";
    hints.setAttribute("aria-pressed", String(on));
    try { storage()?.setItem("wf-hints", on ? "on" : "off"); } catch {}
  };
  const toggleHints = () => showHints(root.dataset.hints === "off");
  let stored = null;
  try { stored = storage()?.getItem("wf-hints") ?? null; } catch {}
  showHints(stored !== "off");

  root.before(bar, index);
  root.after(control);
  root.style.scrollMarginTop = "40px";
  player = play(root, wireframe, imageFor, {
    timers,
    onShow: (view) => {
      variant.textContent = view.variant ?? "No variant";
      where.textContent = view.trail.join(" › ");
      back.disabled = !view.canBack;
      for (const item of items) item.setAttribute("aria-current", item.dataset.screen === view.id ? "page" : "false");
    },
  });
  return {
    ...player,
    toggleHints,
    stop: () => { player.stop(); bar.remove(); index.remove(); control.remove(); },
  };
}

// The editor's keys: the list the ? dialog shows, and the only bindings tool.js's key handler looks up,
// so a key can't be bound without being listed. A shortcut with no id documents a key a field handles itself, or a
// gesture the screen view does.

const shifted = (...chords) => chords.flatMap((c) => [c, c.replace(/(Arrow)/, "Shift+$1")]);
const H = ["ArrowLeft", "ArrowRight"];
const V = ["ArrowUp", "ArrowDown"];

export const GROUPS = [
  { name: "Scrubbing", shortcuts: [
    { id: "step", keys: ["←", "→"], what: "Back or forward one frame; with Shift, five", binds: shifted(...H) },
    { id: "shuttle", keys: ["J", "K", "L"], what: "Play backwards, stop, play forwards; repeat J or L to speed up to 8×", binds: ["j", "k", "l"] },
    { id: "play", keys: ["Space"], what: "Play or pause", binds: [" "] },
  ] },
  { name: "Frame and crop", shortcuts: [
    { id: "nudgeFrame", keys: ["Alt+arrows"], what: "Nudge the frame's crop, or the selected crop's re-crop, 1 px; with Shift, 10 px", binds: shifted(...[...H, ...V].map((a) => `Alt+${a}`)) },
    { keys: ["Click"], what: "On the frame, select the screen's crop whose outline holds the point, the smallest first; click again there for the next" },
    { keys: ["Alt+drag"], what: "On the frame, cut a new crop over the outlines of the screen's crops from it" },
    { id: "addCrop", keys: ["Enter"], what: "Add the frame's crop to the selected screen", binds: ["Enter"] },
  ] },
  { name: "Screen: the selected crops and hotspots", shortcuts: [
    { keys: ["Shift+drag"], what: "Select the screen's own crops and hotspots that lie wholly inside the box" },
    { keys: ["Shift+click"], what: "Add one of the screen's own crops or hotspots to the selection, or take it out" },
    { id: "nudge", keys: ["↑", "↓", "←", "→"], what: "Nudge them 1 px, while the screen view has focus; with Shift, 10 px", binds: shifted(...V) },
    { id: "delete", keys: ["Delete", "Backspace"], what: "Delete them", binds: ["Delete", "Backspace"] },
    { id: "goesTo", keys: ["G"], what: "Focus Goes to, to change where the one selected hotspot goes", binds: ["g"] },
    { id: "showInVideo", keys: ["R"], what: "Seek the source to the frame the one selected crop was cut from, to re-crop it", binds: ["r"] },
    { id: "restack", keys: ["[", "]"], what: "Send the one selected back, or bring it forward, one step", binds: ["[", "]"] },
    { id: "copy", keys: ["Cmd/Ctrl+C"], what: "Copy them, leaving out what the screen inherits", binds: ["Mod+c"] },
    { id: "cut", keys: ["Cmd/Ctrl+X"], what: "Copy them and delete them", binds: ["Mod+x"] },
    { id: "paste", keys: ["Cmd/Ctrl+V"], what: "Paste what was copied onto the selected screen, at the same positions, and select it", binds: ["Mod+v"] },
  ] },
  { name: "Screen view", shortcuts: [
    { id: "mode", keys: ["V", "H", "S"], what: "Select, draw a hotspot, or draw the variant switch area", binds: ["v", "h", "s"] },
    { id: "preview", keys: ["P"], what: "Open or close the preview of the selected screen; in it, H hides or shows the hints", binds: ["p"] },
    { id: "expand", keys: ["F"], what: "Expand the screen view to fill the window, for drawing exactly, or return to the normal layout", binds: ["f"] },
  ] },
  { name: "Layout", shortcuts: [
    { keys: ["←", "→"], what: "On the divider between the source and the screen view, move it 10 px; with Shift, 50 px" },
    { id: "toggleTree", keys: ["{"], what: "Hide or show the screens tree", binds: ["{"] },
    { id: "toggleInspector", keys: ["}"], what: "Hide or show the inspector", binds: ["}"] },
    { id: "expandSource", keys: ["E"], what: "Expand the source to fill the window, for cropping exactly, or return to the normal layout", binds: ["e"] },
  ] },
  { name: "Annotations", shortcuts: [
    { id: "mark", keys: ["I", "O"], what: "Mark a new range's in or out at the current frame", binds: ["i", "o"] },
    { id: "point", keys: ["M"], what: "Mark a point at the current frame", binds: ["m"] },
    { id: "stepAnnotation", keys: [",", "."], what: "Go to the previous or next annotation", binds: [",", "."] },
  ] },
  { name: "In a field", shortcuts: [
    { keys: ["Enter"], what: "Rename, change an annotation, or add the new annotation" },
    { keys: ["Esc"], what: "Put the old value back, or drop the new annotation" },
  ] },
  { name: "Edit and save", shortcuts: [
    { id: "escape", keys: ["Esc"], what: "Deselect, and drop a half-marked annotation; close the preview, the message history, or the expanded screen view or source", binds: ["Escape"] },
    { id: "undo", keys: ["Cmd/Ctrl+Z"], what: "Undo", binds: ["Mod+z"] },
    { id: "redo", keys: ["Cmd/Ctrl+Shift+Z"], what: "Redo", binds: ["Mod+Shift+z"] },
    { id: "save", keys: ["Cmd/Ctrl+S"], what: "Save now", binds: ["Mod+s"] },
    { id: "help", keys: ["?"], what: "Show or hide this list", binds: ["?"] },
  ] },
];

// Shift is already in a printed character's key, as "?" or "J", except under Cmd or Ctrl.
export function chord({ key, shiftKey, altKey, metaKey, ctrlKey }) {
  const mod = metaKey || ctrlKey;
  const printed = key.length === 1;
  return [mod && "Mod", altKey && "Alt", shiftKey && (mod || !printed) && "Shift", printed ? key.toLowerCase() : key]
    .filter(Boolean).join("+");
}

const SHORTCUTS = GROUPS.flatMap((g) => g.shortcuts).filter((s) => s.id);
const BOUND = new Map(SHORTCUTS.flatMap((s) => s.binds.map((b) => [b, s.id])));

export const shortcutFor = (e) => BOUND.get(chord(e)) ?? null;

export const unhandled = (actions) => SHORTCUTS.map((s) => s.id).filter((id) => !(id in actions));

const MODS = { "Cmd/Ctrl": ["⌘", "Ctrl"], Alt: ["⌥", "Alt"], Shift: ["⇧", "Shift"] };
const MAC_ORDER = ["⌥", "⇧", "⌘"];

// A key as the list writes it, such as "Cmd/Ctrl+Shift+Z", as the platform names it: "⇧⌘Z" on a Mac, where a
// gesture keeps its "+", as "⇧+drag", and "Ctrl+Shift+Z" elsewhere.
export function keyLabel(key, mac) {
  const parts = key.split("+");
  const base = parts.pop();
  if (!mac) return [...parts.map((m) => MODS[m][1]), base].join("+");
  const glyphs = parts.map((m) => MODS[m][0]).sort((a, b) => MAC_ORDER.indexOf(a) - MAC_ORDER.indexOf(b)).join("");
  return glyphs && /^[a-z]{2,}$/.test(base) ? `${glyphs}+${base}` : glyphs + base;
}

export const isMac = (nav) => /mac/i.test(nav.userAgentData?.platform ?? nav.platform ?? "");

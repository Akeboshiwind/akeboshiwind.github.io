// The centre split: the source's share of the width it and the screen view share. The grid gives each its share as fr,
// so the split keeps its ratio as the window or the sidebars change that width.

export const DEFAULT_SPLIT = 0.5;

// The share that puts the divider `left` px into `total`, each side kept to its minimum where both fit.
export function splitAt(left, total, [minLeft, minRight]) {
  const px = Math.min(Math.max(left, minLeft), total - minRight);
  return Math.min(Math.max(px / total, 0), 1);
}

// The grid's fr factors for share r. Where one side is held at its minimum, the grid hands the room left to the
// other's fr alone, and gives a factor under 1 only that fraction of it (CSS Grid's "find the size of an fr", as
// WebKit follows it), so each side's factor is at least 1.
export function splitFr(r) {
  const k = Math.min(r, 1 - r) || 1;
  return [r / k, (1 - r) / k];
}

export function parseSplit(text) {
  const r = Number(text);
  return r > 0 && r < 1 ? r : DEFAULT_SPLIT;
}

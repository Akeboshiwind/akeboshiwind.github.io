// A rect is [x, y, w, h]; bounds are [left, top, right, bottom], the edges a rect is kept within.

const HANDLES = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

// Past each other, lo wins: a rect bigger than its bounds pins to their left and top.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));

export function moveRect([x, y, w, h], [dx, dy], [l, t, r, b]) {
  return [clamp(x + Math.round(dx), l, r - w), clamp(y + Math.round(dy), t, b - h), w, h];
}

export function resizeRect([x, y, w, h], handle, [dx, dy], [l, t, r, b]) {
  if (!HANDLES.includes(handle)) throw new Error(`resize handle: ${JSON.stringify(handle)}`);
  let [x0, y0, x1, y1] = [x, y, x + w, y + h];
  if (handle.includes("w")) x0 = Math.min(clamp(x0 + Math.round(dx), l, r), x1 - 1);
  if (handle.includes("e")) x1 = Math.max(clamp(x1 + Math.round(dx), l, r), x0 + 1);
  if (handle.includes("n")) y0 = Math.min(clamp(y0 + Math.round(dy), t, b), y1 - 1);
  if (handle.includes("s")) y1 = Math.max(clamp(y1 + Math.round(dy), t, b), y0 + 1);
  return [x0, y0, x1 - x0, y1 - y0];
}

// The handle of rect within tol of point, or null for a point inside it or off it.
export function handleAt([x, y, w, h], [px, py], tol) {
  if (px < x - tol || px > x + w + tol || py < y - tol || py > y + h + tol) return null;
  const near = (v, lo, hi, [a, b]) => {
    const toLo = Math.abs(v - lo), toHi = Math.abs(v - hi);
    return toLo <= tol && toLo <= toHi ? a : toHi <= tol ? b : "";
  };
  return near(py, y, y + h, ["n", "s"]) + near(px, x, x + w, ["w", "e"]) || null;
}

// The least rect round all of rects, which mustn't be empty.
export function enclose(rects) {
  const l = Math.min(...rects.map(([x]) => x)), t = Math.min(...rects.map(([, y]) => y));
  const r = Math.max(...rects.map(([x, , w]) => x + w)), b = Math.max(...rects.map(([, y, , h]) => y + h));
  return [l, t, r - l, b - t];
}

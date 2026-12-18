// The timeline's ruler and its Used track, as data. Neither walks the recording's frames, so 18 000 frames cost what
// 300 do.

const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
const clock = (s) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);

export function rulerTicks({ count, fps, width, gap }) {
  const seconds = count / fps;
  const step = STEPS.find((s) => (s / seconds) * width >= gap) ?? STEPS.at(-1);
  const major = [];
  const minor = [];
  for (let s = 0; s < seconds; s += step) {
    major.push({ frame: Math.round(s * fps), label: clock(s) });
    for (let q = 1; q < 5 && s + (q * step) / 5 < seconds; q++) minor.push(Math.round((s + (q * step) / 5) * fps));
  }
  return { major, minor };
}

// here: a crop of the screen `screenId` was taken from it.
export function usedFrames(screens, screenId) {
  const used = new Map();
  for (const s of screens) for (const c of s.layers) used.set(c.frame, used.get(c.frame) || s.id === screenId);
  return [...used].map(([frame, here]) => ({ frame, here })).sort((a, b) => a.frame - b.frame);
}

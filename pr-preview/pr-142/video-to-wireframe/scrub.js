const MAX_RATE = 8;

// rate: frames played per frame of real time; negative plays in reverse, 0 is stopped.
export function shuttle(rate, key) {
  switch (key) {
    case "L": return rate <= 0 ? 1 : Math.min(rate * 2, MAX_RATE);
    case "J": return rate >= 0 ? -1 : Math.max(rate * 2, -MAX_RATE);
    case "K": return 0;
    case "Space": return rate === 0 ? 1 : 0;
    default: return rate;
  }
}

export const clampFrame = (n, count) => Math.min(Math.max(n, 0), count - 1);

export function playhead({ start, rate, ms, fps, count }) {
  return clampFrame(start + Math.trunc((rate * fps * ms) / 1000), count);
}

export function formatTime(frame, fps) {
  const cs = Math.round((frame / fps) * 100);
  const m = Math.floor(cs / 6000);
  const s = Math.floor((cs % 6000) / 100);
  return `${m}:${String(s).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
}

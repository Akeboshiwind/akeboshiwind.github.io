// A frame source is what public/lib/video-frames/open.js opens: `count` frames, frame n at `timeOf(n)` seconds from
// the first, at a nominal `fps`.

/** The frame on screen `time` seconds after the first frame. */
export function frameAtTime({ count, timeOf }, time) {
  const t = time + 1e-6;
  let lo = 0, hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (timeOf(mid) <= t) lo = mid; else hi = mid - 1;
  }
  return lo;
}

/** The middle of frame n's interval: a seek to a frame's own time may land on the frame before it. */
export function seekTime({ count, fps, timeOf }, n) {
  const end = n + 1 < count ? timeOf(n + 1) : timeOf(n) + 1 / (fps > 0 ? fps : 30);
  return (timeOf(n) + end) / 2;
}

export function formatTime(seconds) {
  const ms = Math.round(seconds * 1000);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor(ms / 60_000) % 60;
  const s = Math.floor(ms / 1000) % 60;
  const rest = `${String(s).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`;
}

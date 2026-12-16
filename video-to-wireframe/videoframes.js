// Frame access through a <video> element, for a file frames.js can't decode: a WebM, a fragmented MP4, or any
// video in a browser without WebCodecs. Slower than frames.js, as each frame is a seek.
//
// An MP4 or MOV whose moov box lists its frames is numbered from that list, as frames.js numbers it; anything else is
// numbered at a constant frame rate measured from playback, which is only a best effort.

import { FramesUnsupported, frameTimes } from "./frames.js";

const SEEK_TIMEOUT = 10_000;
// After `seeked`, how long a frame is waited for before the element's current picture is taken as the frame.
const PRESENT_GRACE = 100;

// The element, once it has the first frame, and that frame's media time where the browser reports it: Chromium does for
// any file, WebKit for a WebM but not a fragmented MP4.
function load(file) {
  const v = Object.assign(document.createElement("video"), { muted: true, playsInline: true, preload: "auto" });
  const shown = new Promise((resolve) => v.requestVideoFrameCallback((_, { mediaTime }) => resolve(mediaTime)));
  v.src = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    v.addEventListener("loadeddata", async () => {
      const first = await Promise.race([shown, new Promise((r) => setTimeout(() => r(null), PRESENT_GRACE))]);
      resolve({ v, first });
    }, { once: true });
    v.addEventListener("error", () => {
      URL.revokeObjectURL(v.src);
      reject(new FramesUnsupported(`this browser can't play it${v.error?.message ? `: ${v.error.message}` : ""}`));
    }, { once: true });
  });
}

const once = (v, event) => new Promise((resolve) => v.addEventListener(event, resolve, { once: true }));

// A file written without its duration, as MediaRecorder writes WebM, reports Infinity until played or sought to its end.
async function duration(v) {
  if (Number.isFinite(v.duration)) return v.duration;
  const known = once(v, "durationchange");
  v.currentTime = Number.MAX_SAFE_INTEGER;
  await known;
  v.currentTime = 0;
  await once(v, "seeked");
  return v.duration;
}

const RATES = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60];

// The frame rate, from the media times of the frames presented in a second of playback. A container may round those
// times, as WebM does to the millisecond, so the rate is taken over the whole run, and the common rate nearest it, where
// within 0.5%, is taken as exact. A browser may skip a frame while playing, so a gap over one and a half of the shortest is left out.
async function measureRate(v) {
  const seen = [];
  await new Promise((resolve, reject) => {
    const take = (_, { mediaTime }) => {
      seen.push(mediaTime);
      if (seen.length < 31 && !v.ended) v.requestVideoFrameCallback(take);
      else resolve();
    };
    v.requestVideoFrameCallback(take);
    v.addEventListener("ended", resolve, { once: true });
    v.play().catch(reject);
  });
  v.pause();
  if (seen.length === 0) throw new FramesUnsupported("its frame rate couldn't be measured");
  const gaps = seen.slice(1).map((t, i) => t - seen[i]).filter((g) => g > 0);
  if (gaps.length === 0) throw new FramesUnsupported("its frame rate couldn't be measured");
  const steady = gaps.filter((g) => g < 1.5 * Math.min(...gaps));
  const fps = steady.length / steady.reduce((a, b) => a + b, 0);
  const near = RATES.reduce((a, b) => (Math.abs(b - fps) < Math.abs(a - fps) ? b : a));
  return { fps: Math.abs(near - fps) / near < 0.005 ? near : Math.round(fps * 1e3) / 1e3, played: seen[0] };
}

// Frame n at the first frame's time plus n frames. Where the browser didn't report the first frame's time, playback's
// first callback is taken as the second frame's, as both Chromium and WebKit present the first before playing.
async function constantRate(v, shown) {
  const total = await duration(v);
  const { fps, played } = await measureRate(v);
  const first = shown ?? Math.max(0, played - 1 / fps);
  // A container's duration may run past its last frame, so the count is taken from the last frame's own time.
  const last = (await seek(v, total - 0.5 / fps)) ?? total - 1 / fps;
  const count = Math.round((last - first) * fps) + 1;
  if (!(count > 0)) throw new FramesUnsupported("it has no frames");
  return {
    times: Float64Array.from({ length: count }, (_, n) => n / fps),
    startOffset: first, fps, vfr: false,
    warnings: [`frames are numbered at a constant ${fps} fps, as this video's own timing can't be read here: a frame number may not name the frame ffmpeg numbers so`],
  };
}

// Resolves once the element shows the frame at `t`, to that frame's media time: when it presents a frame after seeking
// there, or to null shortly after `seeked` where seeking to the time it already shows presents nothing new.
function seek(v, t) {
  return new Promise((resolve, reject) => {
    let seeked = false, presented = null;
    const done = () => { clearTimeout(timer); resolve(presented?.mediaTime ?? null); };
    const timer = setTimeout(() => reject(new Error(`the video didn't seek to ${t.toFixed(3)} s`)), SEEK_TIMEOUT);
    v.requestVideoFrameCallback((_, metadata) => { presented = metadata; if (seeked) done(); });
    v.addEventListener("seeked", () => {
      seeked = true;
      if (presented) done();
      else setTimeout(done, PRESENT_GRACE);
    }, { once: true });
    v.currentTime = t;
  });
}

/**
 * Open a video for frame access through a <video> element; throws FramesUnsupported where this browser can't play it.
 * Shaped as frames.js's `openFrames`: `frame(n)` resolves to an ImageBitmap the module still owns, which a later call may
 * close, so draw it at once. Requests run one at a time, in order.
 */
export async function openVideoFrames(file, { cacheFrames = 16 } = {}) {
  if (typeof HTMLVideoElement === "undefined" || !("requestVideoFrameCallback" in HTMLVideoElement.prototype)) {
    throw new FramesUnsupported("this browser has no requestVideoFrameCallback");
  }
  const { v, first } = await load(file);
  let ix;
  try {
    ix = await frameTimes(file).catch((e) => {
      if (e instanceof FramesUnsupported) return constantRate(v, first);
      throw e;
    });
  } catch (e) {
    URL.revokeObjectURL(v.src);
    throw e;
  }
  const { times, startOffset } = ix;
  const count = times.length;
  const gap = ix.fps > 0 ? 1 / ix.fps : 1 / 30;
  // The middle of frame n's interval: a seek to a frame's own time may land on the frame before it.
  const timeOf = (n) => startOffset + (times[n] + (n + 1 < count ? times[n + 1] : times[n] + gap)) / 2;

  const cache = new Map();
  const remember = (n, bitmap) => {
    cache.delete(n);
    cache.set(n, bitmap);
    for (const [old, b] of cache) {
      if (cache.size <= cacheFrames) break;
      b.close();
      cache.delete(old);
    }
  };
  let closed = false;
  let queue = Promise.resolve();
  return {
    count,
    size: [v.videoWidth, v.videoHeight],
    fps: ix.fps,
    vfr: ix.vfr,
    warnings: ix.warnings,
    startOffset,
    timeOf: (n) => times[n],
    frame(n, { signal } = {}) {
      if (closed) return Promise.reject(new Error("frames closed"));
      if (!(Number.isInteger(n) && n >= 0 && n < count)) return Promise.reject(new RangeError(`no frame ${n} of ${count}`));
      const run = queue.then(async () => {
        if (signal?.aborted) throw new DOMException("superseded", "AbortError");
        let bitmap = cache.get(n);
        if (!bitmap) {
          await seek(v, timeOf(n));
          bitmap = await createImageBitmap(v);
        }
        remember(n, bitmap);
        return bitmap;
      });
      queue = run.catch(() => {});
      return run;
    },
    close() {
      closed = true;
      for (const b of cache.values()) b.close();
      cache.clear();
      URL.revokeObjectURL(v.src);
      v.removeAttribute("src");
      v.load();
    },
  };
}

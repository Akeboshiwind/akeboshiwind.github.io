// Exact frame access to a picked MP4 or MOV file, decoded on demand with WebCodecs.
//
// Frame n is the nth sample in presentation order, from 0: the frame `ffmpeg -fps_mode passthrough`
// writes as n, so a project's frame numbers name the frames ffmpeg would extract.

import { createFile, DataStream, Endianness, MP4BoxBuffer } from "https://cdn.jsdelivr.net/npm/mp4box@2.6.0/dist/mp4box.all.mjs";

export class FramesUnsupported extends Error {
  name = "FramesUnsupported";
}

const boxType = (view) => String.fromCharCode(...[4, 5, 6, 7].map((i) => view.getUint8(i)));

// The moov may follow the whole mdat, so walk the top-level box headers rather than read the file.
async function findBoxes(file) {
  let ftyp = null;
  for (let at = 0; at + 8 <= file.size;) {
    const head = new DataView(await file.slice(at, at + 16).arrayBuffer());
    const type = boxType(head);
    let size = head.getUint32(0);
    if (size === 1) size = Number(head.getBigUint64(8));
    else if (size === 0) size = file.size - at;
    if (type === "ftyp") ftyp = file.slice(at, at + size);
    if (type === "moov") return { ftyp, moov: file.slice(at, at + size) };
    if (type === "moof") throw new FramesUnsupported("fragmented MP4 is not supported");
    if (size < 8) break;
    at += size;
  }
  throw new FramesUnsupported("not an MP4 or MOV file: no moov box");
}

async function parseMoov(file) {
  const { ftyp, moov } = await findBoxes(file);
  const mp4 = createFile();
  let info = null, failure = null;
  mp4.onError = (e) => { failure = e; };
  mp4.onReady = (i) => { info = i; };
  mp4.appendBuffer(MP4BoxBuffer.fromArrayBuffer(await new Blob(ftyp ? [ftyp, moov] : [moov]).arrayBuffer(), 0));
  if (!info) throw new FramesUnsupported(`unreadable moov box${failure ? `: ${failure}` : ""}`);
  const track = info.videoTracks[0];
  if (!track) throw new FramesUnsupported("no video track");
  return { mp4, track, timescale: info.timescale };
}

// H.264 and HEVC decoders need the codec box's body, without its 8-byte header.
function descriptionOf(entry) {
  const box = entry.avcC ?? entry.hvcC;
  if (!box) return undefined;
  const ds = new DataStream(undefined, 0, Endianness.BIG_ENDIAN);
  box.write(ds);
  return new Uint8Array(ds.buffer, 8, ds.position - 8);
}

// ffmpeg applies an edit list, so one that trims the start may number frames from a later sample.
function editListWarning(edits, cts0) {
  const media = edits.filter((e) => e.media_time !== -1);
  if (media.length > 1) return "the video has a multi-segment edit list: frame numbers may differ from ffmpeg's";
  if (media[0] && media[0].media_time > cts0) return "the video's edit list trims its start: frame numbers may differ from ffmpeg's";
  return null;
}

async function readIndex(file) {
  const { mp4, track, timescale: movieTimescale } = await parseMoov(file);
  const trak = mp4.getTrackById(track.id);
  const samples = mp4.getTrackSamplesInfo(track.id);
  const n = samples.length;
  if (n === 0) throw new FramesUnsupported("the video track has no frames");
  const ts = track.timescale;
  const micros = (t) => Math.round((t * 1e6) / ts);

  const presToDec = Int32Array.from(samples.keys()).sort((a, b) => samples[a].cts - samples[b].cts || a - b);
  const decToPres = new Int32Array(n);
  presToDec.forEach((d, p) => { decToPres[d] = p; });
  const presOfMicros = new Map();
  for (let p = 0; p < n; p++) presOfMicros.set(micros(samples[presToDec[p]].cts), p);
  if (presOfMicros.size !== n) throw new FramesUnsupported("two frames share a timestamp");

  const syncBefore = new Int32Array(n);
  let sync = -1;
  for (let d = 0; d < n; d++) {
    if (samples[d].is_sync) sync = d;
    syncBefore[d] = sync;
  }
  if (syncBefore[0] !== 0) throw new FramesUnsupported("the first frame is not a keyframe");

  // How many samples past frame p's own, in decode order, a decoder may need before it emits p.
  let reorder = 0;
  for (let p = 0, furthest = -1; p < n; p++) {
    furthest = Math.max(furthest, presToDec[p]);
    reorder = Math.max(reorder, furthest - presToDec[p]);
  }

  const cts0 = samples[presToDec[0]].cts;
  const gaps = [];
  for (let p = 1; p < n; p++) gaps.push(samples[presToDec[p]].cts - samples[presToDec[p - 1]].cts);
  gaps.sort((a, b) => a - b);

  const edits = trak.edts?.elst?.entries ?? [];
  let startOffset = 0;
  for (const e of edits) {
    if (e.media_time !== -1) break;
    startOffset += e.segment_duration / movieTimescale;
  }
  const warning = editListWarning(edits, cts0);

  const entry = trak.mdia.minf.stbl.stsd.entries[0];
  const description = descriptionOf(entry);
  return {
    samples, n, micros, presToDec, decToPres, presOfMicros, syncBefore, reorder, cts0, ts, startOffset,
    warnings: warning ? [warning] : [],
    fps: gaps.length ? ts / gaps[gaps.length >> 1] : 0,
    vfr: gaps.length > 0 && gaps[0] !== gaps[gaps.length - 1],
    size: [track.video.width, track.video.height],
    config: {
      codec: track.codec, codedWidth: track.video.width, codedHeight: track.video.height,
      // Without it Chromium holds each frame back for many samples more than the stream's reordering needs.
      optimizeForLatency: true,
      ...(description && { description }),
    },
  };
}

/**
 * The presentation time of each frame of an MP4 or MOV file, in seconds from its first, read from its moov box alone,
 * and the seconds a <video> element's timeline adds before the first frame; throws FramesUnsupported where it can't.
 */
export async function frameTimes(file) {
  const ix = await readIndex(file);
  return {
    times: Float64Array.from({ length: ix.n }, (_, p) => (ix.samples[ix.presToDec[p]].cts - ix.cts0) / ix.ts),
    startOffset: ix.startOffset, fps: ix.fps, vfr: ix.vfr, warnings: ix.warnings,
  };
}

/**
 * Open a video for frame-exact access; throws FramesUnsupported where this browser or file can't.
 *
 * `frame(n)` resolves to an ImageBitmap the module still owns: it may be closed by the next `frame` call, so
 * draw it at once. Requests run one at a time, in order; one whose signal aborts before its turn rejects with
 * an AbortError without decoding.
 */
export async function openFrames(file, { cacheFrames = 16 } = {}) {
  if (!(Number.isInteger(cacheFrames) && cacheFrames >= 2)) throw new RangeError(`cacheFrames ${cacheFrames}: at least 2`);
  if (typeof VideoDecoder === "undefined") throw new FramesUnsupported("this browser has no WebCodecs VideoDecoder");
  const ix = await readIndex(file);
  if (!(await VideoDecoder.isConfigSupported(ix.config)).supported) {
    throw new FramesUnsupported(`this browser can't decode ${ix.config.codec}`);
  }

  const cache = new Map(); // presentation index -> ImageBitmap, least recently used first
  let wanted = -1;
  const remember = (p, bitmap) => {
    cache.delete(p);
    cache.set(p, bitmap);
    for (const [old, b] of cache) {
      if (cache.size <= cacheFrames) break;
      if (old === wanted) continue;
      b.close();
      cache.delete(old);
    }
  };

  let decoder = null;
  // The open decode run: fed samples [first, next) in decode order, and the frames it has emitted.
  // next is -1 when there is no run to continue.
  let first = 0, next = -1, emitted = new Set();
  let keep = { lo: 0, hi: -1 };
  let failure = null;
  let wake = null;
  let closed = false;
  const converting = new Set();

  const output = (vf) => {
    const p = ix.presOfMicros.get(vf.timestamp);
    emitted.add(p);
    if (closed || p === undefined || p < keep.lo || p > keep.hi || cache.has(p)) {
      vf.close();
      return;
    }
    const job = createImageBitmap(vf)
      .then((b) => { if (closed) b.close(); else remember(p, b); })
      .catch((e) => { failure ??= e; })
      .finally(() => { vf.close(); converting.delete(job); wake?.(); });
    converting.add(job);
  };

  const restart = (from) => {
    try { decoder?.close(); } catch {}
    failure = null;
    decoder = new VideoDecoder({ output, error: (e) => { failure ??= e; wake?.(); } });
    decoder.configure(ix.config);
    first = next = from;
    emitted = new Set();
  };

  // One contiguous read covers a run, as muxers lay samples out in decode order.
  const feed = async (from, to) => {
    const S = ix.samples;
    let lo = Infinity, hi = 0;
    for (let d = from; d <= to; d++) {
      lo = Math.min(lo, S[d].offset);
      hi = Math.max(hi, S[d].offset + S[d].size);
    }
    const bytes = new Uint8Array(await file.slice(lo, hi).arrayBuffer());
    for (let d = from; d <= to; d++) {
      const s = S[d];
      decoder.decode(new EncodedVideoChunk({
        type: s.is_sync ? "key" : "delta",
        timestamp: ix.micros(s.cts),
        duration: ix.micros(s.duration),
        data: bytes.subarray(s.offset - lo, s.offset - lo + s.size),
      }));
      if (decoder.decodeQueueSize > 30) await new Promise((r) => decoder.addEventListener("dequeue", r, { once: true }));
    }
    next = to + 1;
  };

  const quiet = () => new Promise((r) => { wake = r; setTimeout(r, 3); });

  const decode = async (n) => {
    const d = ix.presToDec[n];
    wanted = n;
    keep = { lo: Math.max(0, n - (cacheFrames - 1)), hi: n + 2 * ix.reorder + 2 };
    // The run continues where n is still to come out of it: fed and not yet emitted, or not yet fed with
    // no keyframe between the run's next sample and n's. Otherwise n's output has been dropped, or is
    // nearer from its own keyframe.
    const pending = first <= d && d < next && !emitted.has(n);
    const ahead = next <= d && next >= ix.syncBefore[d];
    if (!(decoder?.state === "configured" && (pending || ahead))) restart(ix.syncBefore[d]);
    const last = Math.min(ix.n - 1, d + ix.reorder);
    if (next <= last) await feed(next, last);
    // A decoder may hold frames back for longer than the stream's reordering needs. While it holds n, feed
    // it one more sample each time it goes quiet; past the last sample, flush it, which ends the run.
    let idleSince = 0;
    while (!cache.has(n) && !failure) {
      if (decoder.decodeQueueSize > 0 || converting.size > 0) idleSince = 0;
      else if (!idleSince) idleSince = performance.now();
      else if (performance.now() - idleSince > 10) {
        idleSince = 0;
        if (next < ix.n) await feed(next, next);
        else {
          await decoder.flush().catch((e) => { failure ??= e; });
          next = -1;
          break;
        }
      }
      await quiet();
    }
    wake = null;
    await Promise.all(converting);
    if (failure) {
      next = -1;
      throw failure;
    }
  };

  let queue = Promise.resolve();
  return {
    count: ix.n,
    size: ix.size,
    fps: ix.fps,
    vfr: ix.vfr,
    warnings: ix.warnings,
    /** Seconds a <video> element's timeline adds before the first frame: leading empty edits. */
    startOffset: ix.startOffset,
    /** Seconds from the first frame to frame n. */
    timeOf: (n) => (ix.samples[ix.presToDec[n]].cts - ix.cts0) / ix.ts,
    /** The nearest keyframe at or before frame n, which decoding n starts from. */
    keyframeBefore: (n) => ix.decToPres[ix.syncBefore[ix.presToDec[n]]],
    frame(n, { signal } = {}) {
      if (closed) return Promise.reject(new Error("frames closed"));
      if (!(Number.isInteger(n) && n >= 0 && n < ix.n)) return Promise.reject(new RangeError(`no frame ${n} of ${ix.n}`));
      const run = queue.then(async () => {
        if (signal?.aborted) throw new DOMException("superseded", "AbortError");
        if (!cache.has(n)) await decode(n);
        const b = cache.get(n);
        if (!b) throw new Error(`frame ${n} was not decoded`);
        remember(n, b);
        return b;
      });
      queue = run.catch(() => {});
      return run;
    },
    close() {
      closed = true;
      try { decoder?.close(); } catch {}
      for (const b of cache.values()) b.close();
      cache.clear();
    },
  };
}

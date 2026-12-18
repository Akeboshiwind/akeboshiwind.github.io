import { useState, useRef, useEffect, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import videoIcon from 'pixelarticons/svg/video.svg?raw';
import playIcon from 'pixelarticons/svg/play.svg?raw';
import pauseIcon from 'pixelarticons/svg/pause.svg?raw';
import prevIcon from 'pixelarticons/svg/chevron-left.svg?raw';
import nextIcon from 'pixelarticons/svg/chevron-right.svg?raw';
import downloadIcon from 'pixelarticons/svg/download.svg?raw';
import { FileDrop } from '../../../components/pixel/FileDrop.jsx';
import { Icon } from '../../../components/pixel/Icon.jsx';
import { SectionLabel } from '../../../components/pixel/SectionLabel.jsx';
import { useLocalStorage } from '../../../lib/useLocalStorage.js';
import { frameAtTime, seekTime, formatTime } from './frames.js';
import { openSource } from './source.js';

const PREFIX = 'frame-stepper_';
const SPEEDS = [0.25, 0.5, 1, 2];

const isTyping = (el) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && el.type !== 'range');

/** The frame source for `file`, closed when the file changes or the player goes. */
function useFrameSource(file) {
  const [state, setState] = useState({ source: null, error: null });
  useEffect(() => {
    let live = true;
    let opened = null;
    setState({ source: null, error: null });
    openSource(file).then(
      (s) => { if (live) { opened = s; setState({ source: s, error: null }); } else s.close(); },
      (e) => { if (live) setState({ source: null, error: e.message }); },
    );
    return () => { live = false; opened?.close(); };
  }, [file]);
  return state;
}

function Player({ file, src, name, onClose }) {
  const { source, error: openError } = useFrameSource(file);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const request = useRef(null);
  const frameRef = useRef(0);
  const [frame, setFrameState] = useState(0);
  const [still, setStill] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [drawError, setDrawError] = useState(null);
  const [speed, setSpeed] = useLocalStorage('speed', 1, { prefix: PREFIX });
  const [frameDraft, setFrameDraft] = useState(null);

  const count = source?.count ?? 0;
  const last = Math.max(count - 1, 0);
  const setFrame = (n) => { frameRef.current = n; setFrameState(n); };

  const show = useCallback((n) => {
    request.current?.abort();
    const ctrl = new AbortController();
    request.current = ctrl;
    source.frame(n, { signal: ctrl.signal }).then((bitmap) => {
      if (ctrl.signal.aborted) return;
      canvasRef.current?.getContext('2d').drawImage(bitmap, 0, 0);
      setStill(true);
    }).catch((e) => { if (e.name !== 'AbortError') setDrawError(e.message); });
  }, [source]);

  useEffect(() => {
    if (!source) return;
    const [w, h] = source.size;
    Object.assign(canvasRef.current, { width: w, height: h });
    setFrame(0);
    show(0);
    return () => request.current?.abort();
  }, [source, show]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !source) return;
    const at = (time) => frameAtTime(source, time - source.startOffset);
    let handle;
    const rvfc = 'requestVideoFrameCallback' in v;
    const tick = (_, meta) => {
      if (!v.paused) setFrame(at(meta.mediaTime));
      handle = v.requestVideoFrameCallback(tick);
    };
    if (rvfc) handle = v.requestVideoFrameCallback(tick);
    const onTime = () => { if (!rvfc && !v.paused) setFrame(at(v.currentTime)); };
    const onPlay = () => { setPlaying(true); setStill(false); };
    const onPause = () => {
      setPlaying(false);
      const n = at(v.currentTime);
      setFrame(n);
      show(n);
    };
    v.addEventListener('timeupdate', onTime);
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    return () => {
      if (rvfc) v.cancelVideoFrameCallback(handle);
      v.removeEventListener('timeupdate', onTime);
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
    };
  }, [source, show]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = speed;
  }, [speed]);

  const goTo = useCallback((n) => {
    const v = videoRef.current;
    if (!v || !source) return;
    const target = Math.min(Math.max(n, 0), source.count - 1);
    v.pause();
    v.currentTime = source.startOffset + seekTime(source, target);
    setFrame(target);
    show(target);
  }, [source, show]);

  const step = useCallback((d) => goTo(frameRef.current + d), [goTo]);

  const toggle = useCallback(() => {
    const v = videoRef.current;
    if (!v || !source) return;
    if (v.paused) v.play(); else v.pause();
  }, [source]);

  useEffect(() => {
    const onKey = (e) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const by = e.shiftKey ? 10 : 1;
      const actions = {
        ' ': toggle, k: toggle,
        ArrowLeft: () => step(-by), ',': () => step(-1), '<': () => step(-10),
        ArrowRight: () => step(by), '.': () => step(1), '>': () => step(10),
        Home: () => goTo(0), End: () => goTo(last),
      };
      const action = actions[e.key];
      if (!action) return;
      e.preventDefault();
      action();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle, step, goTo, last]);

  const saveFrame = () => {
    canvasRef.current.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${name.replace(/\.[^.]+$/, '')}-frame-${frame}.png`;
      a.click();
      URL.revokeObjectURL(a.href);
    }, 'image/png');
  };

  const commitFrameDraft = () => {
    const n = parseInt(frameDraft, 10);
    if (Number.isFinite(n)) goTo(n);
    setFrameDraft(null);
  };

  const ready = source !== null;
  const error = openError ?? drawError;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <p className="label truncate min-w-0" title={name}>{name}</p>
        <button onClick={onClose} className="pixel-button shrink-0">Another video</button>
      </div>

      {error && (
        <div className="pixel-alert" role="alert">
          <p className="label">Can't step through this video</p>
          <p className="m-0 text-text">{error}</p>
        </div>
      )}

      <div className="relative border-2 border-border bg-bg">
        <video
          ref={videoRef}
          src={src}
          playsInline
          preload="auto"
          onClick={toggle}
          className="block w-full max-h-[70vh] object-contain cursor-pointer"
        />
        <canvas
          ref={canvasRef}
          aria-label={`Frame ${frame}`}
          onClick={toggle}
          className="absolute inset-0 w-full h-full object-contain bg-bg cursor-pointer"
          hidden={!still || playing}
        />
      </div>

      <input
        type="range"
        aria-label="Frame"
        className="pixel-range w-full"
        min={0}
        max={last}
        value={frame}
        disabled={!ready}
        onChange={(e) => goTo(Number(e.target.value))}
      />

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex items-center gap-1">
          <button className="pixel-button" onClick={() => step(-10)} disabled={!ready} aria-label="Back 10 frames">−10</button>
          <button className="pixel-button" onClick={() => step(-1)} disabled={!ready} aria-label="Previous frame">
            <Icon svg={prevIcon} className="w-4 h-4" />
          </button>
          <button className="pixel-button" data-variant="primary" onClick={toggle} disabled={!ready} aria-label={playing ? 'Pause' : 'Play'}>
            <Icon svg={playing ? pauseIcon : playIcon} className="w-4 h-4" />
          </button>
          <button className="pixel-button" onClick={() => step(1)} disabled={!ready} aria-label="Next frame">
            <Icon svg={nextIcon} className="w-4 h-4" />
          </button>
          <button className="pixel-button" onClick={() => step(10)} disabled={!ready} aria-label="Forward 10 frames">+10</button>
        </div>

        <div className="flex items-center gap-2 font-pixel text-pixel tabular-nums">
          <label htmlFor="frame" className="label">Frame</label>
          <input
            id="frame"
            type="number"
            inputMode="numeric"
            className="pixel-field w-24"
            min={0}
            max={last}
            disabled={!ready}
            value={frameDraft ?? frame}
            onChange={(e) => setFrameDraft(e.target.value)}
            onBlur={commitFrameDraft}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          />
          <span>/ {last}</span>
        </div>
      </div>

      <p className="font-pixel text-pixel tabular-nums text-heading">
        {source ? (
          <>
            {formatTime(source.timeOf(frame))} <span className="text-text">/ {formatTime(source.timeOf(last))}</span>
            <span className="text-text"> · {source.fps} fps{source.vfr ? ', variable' : ''}</span>
          </>
        ) : !error && <span className="text-text">Reading frames…</span>}
      </p>

      {source?.warnings.length > 0 && (
        <div className="pixel-alert" data-variant="warn">
          <p className="label">Frame numbers are a best guess</p>
          {source.warnings.map((w) => <p key={w} className="m-0 text-text font-pixel text-pixel">{w}</p>)}
        </div>
      )}

      <div className="pixel-panel p-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className="label w-14 shrink-0">Speed</span>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Playback speed">
            {SPEEDS.map((s) => (
              <button key={s} className="pixel-chip min-h-[36px] sm:min-h-0" aria-pressed={speed === s} onClick={() => setSpeed(s)}>
                {s}×
              </button>
            ))}
          </div>
        </div>

        <button className="pixel-button flex items-center gap-2 w-fit" onClick={saveFrame} disabled={!still || playing}>
          <Icon svg={downloadIcon} className="w-4 h-4" />
          Save frame as PNG
        </button>
      </div>

      <SectionLabel>Keys</SectionLabel>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 font-pixel text-pixel">
        <dt className="text-heading">Space · K</dt><dd>Play / pause</dd>
        <dt className="text-heading">← → · , .</dt><dd>Step one frame</dd>
        <dt className="text-heading">Shift ← → · &lt; &gt;</dt><dd>Step ten frames</dd>
        <dt className="text-heading">Home · End</dt><dd>First / last frame</dd>
      </dl>
    </div>
  );
}

export function App() {
  const [video, setVideo] = useState(null);

  useEffect(() => () => { if (video) URL.revokeObjectURL(video.src); }, [video]);

  const onFiles = ([file]) => {
    if (!file || !file.type.startsWith('video/')) return;
    setVideo({ file, src: URL.createObjectURL(file), name: file.name });
  };

  return (
    <main className="flex flex-col gap-2 text-text">
      <h1 className="page-title">Frame Stepper</h1>
      <p className="page-sub mt-0 mb-6">Play a video, then step through it one frame at a time. The video never leaves your browser.</p>
      {video ? (
        <Player key={video.src} file={video.file} src={video.src} name={video.name} onClose={() => setVideo(null)} />
      ) : (
        <FileDrop accept="video/*" onFiles={onFiles} className="aspect-video">
          <Icon svg={videoIcon} className="w-8 h-8" />
          <span>Drop a video, or click to choose one</span>
        </FileDrop>
      )}
    </main>
  );
}

const mount = document.getElementById('app');
if (mount) createRoot(mount).render(<App />);

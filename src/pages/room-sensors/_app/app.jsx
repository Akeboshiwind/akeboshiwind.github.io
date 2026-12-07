import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { SectionLabel } from '../../../components/pixel/SectionLabel.jsx';
import { Icon } from '../../../components/pixel/Icon.jsx';
import closeIcon from 'pixelarticons/svg/close.svg?raw';
import { useLocalStorage } from '../../../lib/useLocalStorage.js';
import { FP300, perimeterPoint, snapToPerimeter } from './geometry.js';
import { sampleScene, seenByAny, hiddenByDoor, score, DEFAULT_WEIGHTS } from './scoring.js';
import { SENSOR_LIMITS, WEIGHT_LIMITS, edit, parsePlan } from './plan.js';
import { bestPair, bestSingle } from './search.js';
import { WORLD, drawPlan } from './canvas.js';
import { GRID, rectBetween, snap } from './grid.js';
import { current, handlesOf } from './select.js';
import { dragTo, grab } from './drag.js';
import { record, redo, start, undo } from './history.js';
import { nextName, parseSaved } from './saved.js';

const PREFIX = 'room-sensors_';
// How far the pointer moves, in metres, before a drag aims rather than a click placing.
const AIM_FROM = 0.15;
const UP = -Math.PI / 2;
// How far from the pointer, in screen px, a click reaches for something to select, so a finger can pick a small item.
const REACH_PX = 16;

// Small, as each saved plan's picture is a data URL in localStorage.
const THUMBNAIL = { width: 120, height: Math.round((120 * WORLD.height) / WORLD.width) };

// As wide as leaves the whole plan, and a little of the page around it, on screen.
const FITS_SCREEN = `calc((100svh - 4rem) * ${WORLD.width / WORLD.height})`;

const TOOLS = [
  { id: 'select', label: 'Select' },
  { id: 'room', label: 'Room' },
  { id: 'furniture', label: 'Furniture' },
  { id: 'door', label: 'Door' },
  { id: 'seat', label: 'Seat' },
  { id: 'sensor', label: 'Sensor' },
];

const PARTS = [
  { part: 'room', seen: 'Room', weight: 'Room' },
  { part: 'people', seen: 'People', weight: 'People' },
  { part: 'front', seen: 'People from the front', weight: 'People from the front' },
  { part: 'door', seen: 'By the door, open', weight: 'By the door, open' },
  { part: 'outside', seen: 'Outside the door, lower is better', weight: 'Outside the door, penalty' },
];

const same = (a, b) => a.x === b.x && a.y === b.y;
const percent = (fraction) => (fraction === null ? '–' : `${Math.round(fraction * 100)}%`);

const aimed = (gesture, p) =>
  Math.hypot(p.x - gesture.at.x, p.y - gesture.at.y) < AIM_FROM ? gesture : { ...gesture, facing: Math.atan2(p.y - gesture.at.y, p.x - gesture.at.x) };

function press(tool, plan, p) {
  switch (tool) {
    case 'room': {
      const corner = snap(p);
      return plan.draft.length >= 3 && same(corner, plan.draft[0]) ? { edit: { type: 'close' } } : { edit: { type: 'corner', point: corner } };
    }
    case 'door':
      return { place: { type: 'door', at: p } };
    case 'furniture':
      return { gesture: { tool, from: snap(p), rect: rectBetween(snap(p), snap(p)) } };
    case 'seat':
      return { gesture: { tool, at: snap(p), facing: UP } };
    case 'sensor': {
      const placement = snapToPerimeter(plan.room, p);
      const { point, normal } = perimeterPoint(plan.room, placement);
      return { gesture: { tool, placement, at: point, facing: Math.atan2(normal.y, normal.x) } };
    }
  }
}

function drag(gesture, p) {
  switch (gesture.tool) {
    case 'select':
      return { ...gesture, made: dragTo(gesture.plan, gesture.grabbed, p) };
    case 'furniture':
      return { ...gesture, rect: rectBetween(gesture.from, snap(p)) };
    default:
      return aimed(gesture, p);
  }
}

function release(gesture) {
  switch (gesture.tool) {
    case 'select':
      return gesture.made;
    case 'furniture':
      return gesture.rect.w >= GRID && gesture.rect.h >= GRID ? { type: 'furniture', rect: gesture.rect } : null;
    case 'seat':
      return { type: 'seat', seat: { ...gesture.at, facing: gesture.facing } };
    case 'sensor':
      return { type: 'sensor', sensor: { ...gesture.placement, facing: gesture.facing } };
  }
}

const preview = (plan, gesture) =>
  gesture?.tool === 'select' ? { plan: gesture.made ? edit(plan, gesture.made) : plan, gesture: null } : { plan, gesture };

/** A count that ticks whenever the page's theme or accent changes, as the canvas takes its colours from them. */
function useThemeVersion() {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const observer = new MutationObserver(() => setVersion((v) => v + 1));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] });
    return () => observer.disconnect();
  }, []);
  return version;
}

function useWidth(ref) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(() => setWidth(ref.current.clientWidth));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

function Plan({ ref: canvas, plan, view, tool, selected, onEdit, onPlace, onSelect, onDelete }) {
  const width = useWidth(canvas);
  const theme = useThemeVersion();
  const [gesture, setGesture] = useState(null);
  const shown = useMemo(() => preview(plan, gesture), [plan, gesture]);
  const handles = useMemo(() => handlesOf(shown.plan, selected), [shown, selected]);

  useEffect(() => {
    const el = canvas.current;
    el.width = width;
    el.height = Math.round((width * WORLD.height) / WORLD.width);
    drawPlan(el, { ...shown, view, handles });
  }, [shown, view, handles, width, theme]);

  const toWorld = (e) => {
    const r = canvas.current.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * WORLD.width, y: ((e.clientY - r.top) / r.height) * WORLD.height };
  };
  const reach = () => (REACH_PX * WORLD.width) / canvas.current.getBoundingClientRect().width;

  const hold = (e, held) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setGesture(held);
  };
  const onPointerDown = (e) => {
    if (tool === 'select') {
      const grabbed = grab(plan, selected, toWorld(e), reach());
      onSelect(grabbed?.selection ?? null);
      if (grabbed) hold(e, { tool, grabbed, plan, made: null });
      return;
    }
    const started = press(tool, plan, toWorld(e));
    if (started.edit) onEdit(started.edit);
    if (started.place) onPlace(started.place);
    if (started.gesture) hold(e, started.gesture);
  };
  const onPointerMove = (e) => gesture && setGesture(drag(gesture, toWorld(e)));
  const onPointerUp = () => {
    if (!gesture) return;
    const made = release(gesture);
    if (made) (gesture.tool === 'select' ? onEdit : onPlace)(made);
    setGesture(null);
  };
  const onKeyDown = (e) => {
    if (e.key !== 'Delete' && e.key !== 'Backspace') return;
    e.preventDefault();
    onDelete();
  };

  return (
    <div className="pixel-bleed">
      <canvas
        ref={canvas}
        aria-label="Room plan"
        tabIndex={0}
        className="block w-full mx-auto pixel-panel touch-none select-none [image-rendering:pixelated]"
        style={{ aspectRatio: `${WORLD.width} / ${WORLD.height}`, maxWidth: FITS_SCREEN }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setGesture(null)}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}

function Score({ result }) {
  return (
    <>
      <p className="font-pixel text-pixel-lg text-heading">{percent(result.total)}</p>
      <table className="pixel-table">
        <thead>
          <tr><th>Seen</th><th className="text-right">Share</th></tr>
        </thead>
        <tbody>
          {PARTS.map(({ part, seen }) => (
            <tr key={part}><td>{seen}</td><td className="text-right pixel-num">{percent(result.parts[part])}</td></tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Slider({ label, limits, value, onChange }) {
  const gesture = useRef(null);
  const begin = () => {
    gesture.current = {};
  };
  return (
    <label className="flex flex-col justify-between gap-1 min-w-32 flex-1">
      <span className="label">{label}</span>
      <input
        type="range"
        className="pixel-range"
        {...limits}
        value={value}
        onPointerDown={begin}
        onKeyDown={begin}
        onChange={(e) => onChange(Number(e.target.value), gesture.current)}
      />
    </label>
  );
}

function Weights({ weights, onChange }) {
  const atDefaults = PARTS.every(({ part }) => weights[part] === DEFAULT_WEIGHTS[part]);
  return (
    <div role="group" aria-label="Weights" className="flex flex-wrap gap-x-4 gap-y-2">
      {PARTS.map(({ part, weight }) => (
        <Slider
          key={part}
          label={`${weight} ${weights[part].toFixed(2)}`}
          limits={WEIGHT_LIMITS}
          value={weights[part]}
          onChange={(value, gesture) => onChange({ [part]: value }, gesture)}
        />
      ))}
      <button className="pixel-button self-end" disabled={atDefaults} onClick={() => onChange(DEFAULT_WEIGHTS)}>
        Reset
      </button>
    </div>
  );
}

const metres = (m) => String(Number(m.toFixed(2)));

function SpecSliders({ spec, onChange }) {
  const set = (key) => (value, gesture) => onChange({ [key]: value }, gesture);
  return (
    <>
      <Slider label={`Angle ${spec.fovDegrees}°`} limits={SENSOR_LIMITS.fovDegrees} value={spec.fovDegrees} onChange={set('fovDegrees')} />
      <Slider label={`Range ${metres(spec.range)} m`} limits={SENSOR_LIMITS.range} value={spec.range} onChange={set('range')} />
      <button className="pixel-button self-end" disabled={spec.fovDegrees === FP300.fovDegrees && spec.range === FP300.range} onClick={() => onChange(FP300)}>
        Reset
      </button>
    </>
  );
}

const KINDS = { room: 'Room', door: 'Door', furniture: 'Furniture', seat: 'Seat', sensor: 'Sensor' };
const nameOf = ({ kind, index }) => (index === undefined ? KINDS[kind] : `${KINDS[kind]} ${index + 1}`);

function Selected({ selection, door, furniture, sensors, onEdit, onDelete }) {
  const name = nameOf(selection);
  return (
    <div role="group" aria-label={`Selected: ${name}`} className="flex flex-wrap items-center gap-2">
      <span className="label">Selected: {name}</span>
      {selection.kind === 'door' && (
        <>
          <button className="pixel-button" onClick={() => onEdit({ type: 'flip hinge' })}>Flip hinge</button>
          <button className="pixel-button" onClick={() => onEdit({ type: 'swing', swing: door.swing === 'in' ? 'out' : 'in' })}>Flip swing</button>
        </>
      )}
      {selection.kind === 'furniture' && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="pixel-check"
            checked={furniture[selection.index].tall}
            onChange={(e) => onEdit({ type: 'tall', index: selection.index, tall: e.target.checked })}
          />
          Tall, blocks sensors
        </label>
      )}
      {selection.kind === 'sensor' && (
        <SpecSliders spec={sensors[selection.index]} onChange={(spec, gesture) => onEdit({ type: 'spec', index: selection.index, spec }, gesture)} />
      )}
      {selection.kind !== 'room' && <button className="pixel-button" data-variant="danger" onClick={onDelete}>Delete</button>}
    </div>
  );
}

function thumbnailOf({ width, height }, plan, view) {
  const full = document.createElement('canvas');
  full.width = width;
  full.height = height;
  drawPlan(full, { plan, view, gesture: null, handles: [] });
  const thumbnail = document.createElement('canvas');
  thumbnail.width = THUMBNAIL.width;
  thumbnail.height = THUMBNAIL.height;
  const context = thumbnail.getContext('2d');
  // Shrunk without it, a wide screen's canvas loses its one-pixel walls between the samples.
  context.imageSmoothingQuality = 'high';
  context.drawImage(full, 0, 0, thumbnail.width, thumbnail.height);
  return thumbnail.toDataURL('image/png');
}

function NameField({ name, onRename }) {
  const [draft, setDraft] = useState(null);
  const commit = () => {
    if (draft?.trim()) onRename(draft.trim());
    setDraft(null);
  };
  return (
    <input
      type="text"
      className="pixel-field w-full mt-1"
      aria-label={`Name of ${name}`}
      spellCheck={false}
      autoComplete="off"
      value={draft ?? name}
      onFocus={(e) => {
        setDraft(name);
        e.target.select();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.target.blur();
        if (e.key === 'Escape') {
          // Flushed so the blur that follows sees no draft to commit.
          flushSync(() => setDraft(null));
          e.target.blur();
        }
      }}
    />
  );
}

function SavedCard({ saved, onLoad, onRename, onDelete }) {
  const { name } = saved;
  return (
    <div className="relative group">
      <button className="block w-full cursor-pointer" aria-label={`Load ${name}`} onClick={onLoad}>
        <img src={saved.thumbnail} alt="" {...THUMBNAIL} className="pixel-panel w-full hover:border-accent [image-rendering:pixelated]" />
      </button>
      <button
        className="pixel-icon-button pixel-panel absolute -top-2 -right-2 w-6 h-6 bg-bg opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
        data-variant="danger"
        data-size="sm"
        aria-label={`Delete ${name}`}
        onClick={onDelete}
      >
        <Icon svg={closeIcon} className="w-3 h-3" />
      </button>
      <NameField name={name} onRename={onRename} />
    </div>
  );
}

function Saved({ saved, canSave, onSave, onLoad, onRename, onDelete }) {
  return (
    <>
      <SectionLabel
        className="mt-6 mb-2"
        action={
          <button className="pixel-button" data-variant="primary" disabled={!canSave} onClick={onSave}>
            Save
          </button>
        }
      >
        Saved
      </SectionLabel>
      <div className="pt-2 pr-2">
        {saved.length ? (
          <div className="grid grid-cols-2 gap-2">
            {saved.map((entry) => (
              <SavedCard
                key={entry.id}
                saved={entry}
                onLoad={() => onLoad(entry)}
                onRename={(name) => onRename(entry, name)}
                onDelete={() => onDelete(entry)}
              />
            ))}
          </div>
        ) : (
          <div className="label opacity-50 text-center py-4">No saved plans yet</div>
        )}
      </div>
    </>
  );
}

const apply = (history, change) => change(history);

function usePlan() {
  const [stored, store] = useLocalStorage('plan', null, { prefix: PREFIX });
  const [history, change] = useReducer(apply, stored, (value) => start(parsePlan(value)));
  const plan = history.present;
  useEffect(() => store(plan), [plan, store]);
  return [history, change];
}

export function App() {
  const [history, change] = usePlan();
  const [saved, setSaved] = useLocalStorage('saved', [], { prefix: PREFIX, parse: parseSaved });
  const canvas = useRef(null);
  const plan = history.present;
  const onEdit = (action, gesture) => change((h) => record(h, edit(h.present, action), gesture));
  const [tool, setTool] = useState('room');
  const [selection, setSelection] = useState(null);
  // An index left selected would land on whatever takes that place in the plan stepped to.
  const step = useCallback((move) => {
    change(move);
    setSelection(null);
  }, [change]);
  useEffect(() => {
    const onKeyDown = (e) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
      e.preventDefault();
      step(e.shiftKey ? redo : undo);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [step]);
  const { room, furniture, door, seats, sensors } = plan;

  const samples = useMemo(() => room && sampleScene({ room, furniture, door, seats }), [room, furniture, door, seats]);
  const view = useMemo(() => {
    if (!samples) return null;
    const flags = seenByAny(room, samples, sensors);
    return { samples, flags, hidden: hiddenByDoor(room, samples, flags, sensors) };
  }, [room, samples, sensors]);
  const result = view && score(view.samples, view.flags, plan.weights);

  const choose = (id) => {
    setTool(id);
    setSelection(null);
  };

  // Keyed on whether there is a room and a draft, not on the room itself, which a moved corner replaces.
  const drafting = plan.draft.length > 0;
  const hasRoom = room !== null;
  useEffect(() => {
    if (!drafting || !hasRoom) choose(hasRoom ? 'select' : 'room');
  }, [drafting, hasRoom]);

  const place = (action) => {
    if (edit(plan, action) !== plan) choose('select');
    onEdit(action);
  };

  const selected = tool === 'select' ? current(plan, selection) : null;
  const deleteSelected = () => {
    if (!selected || selected.kind === 'room') return;
    onEdit({ type: 'remove', ...selected });
    setSelection(null);
  };

  const save = () =>
    setSaved((list) => [
      ...list,
      { id: crypto.randomUUID(), name: nextName(list.map(({ name }) => name)), plan, thumbnail: thumbnailOf(canvas.current, plan, view) },
    ]);
  const load = (entry) => {
    onEdit({ type: 'load', plan: entry.plan });
    setSelection(null);
  };
  const rename = ({ id }, name) => setSaved((list) => list.map((entry) => (entry.id === id ? { ...entry, name } : entry)));
  const unsave = ({ id }) => setSaved((list) => list.filter((entry) => entry.id !== id));

  const find = (search) => () => onEdit({ type: 'found', sensors: search({ room, furniture, door, seats }, plan.searchWith, plan.weights).sensors });

  return (
    <main className="flex flex-col gap-2">
      <h1 className="page-title">Room Sensors</h1>
      <p className="page-sub">Draw a room and what's in it, place presence sensors on its walls, and see how much they see.</p>

      <div className="flex flex-wrap gap-2">
        {TOOLS.map(({ id, label }) => (
          <button key={id} className="pixel-chip" aria-pressed={tool === id} disabled={id !== 'room' && !room} onClick={() => choose(id)}>
            {label}
          </button>
        ))}
        {tool === 'room' && plan.draft.length >= 3 && <button className="pixel-button" onClick={() => onEdit({ type: 'close' })}>Close room</button>}
        <button className="pixel-button" disabled={history.past.length === 0} onClick={() => step(undo)}>Undo</button>
        <button className="pixel-button" disabled={history.future.length === 0} onClick={() => step(redo)}>Redo</button>
        <button className="pixel-button" data-variant="danger" onClick={() => onEdit({ type: 'clear' })}>Clear</button>
      </div>
      {tool === 'select' && (
        <div className="min-h-[28px]">
          {selected && <Selected selection={selected} door={door} furniture={furniture} sensors={sensors} onEdit={onEdit} onDelete={deleteSelected} />}
        </div>
      )}
      <Plan ref={canvas} plan={plan} view={view} tool={tool} selected={selected} onEdit={onEdit} onPlace={place} onSelect={setSelection} onDelete={deleteSelected} />

      <SectionLabel className="mt-6">Find sensors</SectionLabel>
      <p>Search the walls for where sensors with this viewing angle and range see the most, and replace the sensors placed with them.</p>
      <div role="group" aria-label="Search with" className="flex flex-wrap gap-x-4 gap-y-2">
        <SpecSliders spec={plan.searchWith} onChange={(spec, gesture) => onEdit({ type: 'search with', spec }, gesture)} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="pixel-button" data-variant="primary" disabled={!room} onClick={find(bestSingle)}>Find 1 sensor</button>
        <button className="pixel-button" data-variant="primary" disabled={!room} onClick={find(bestPair)}>Find 2 sensors</button>
      </div>

      <SectionLabel className="mt-6">Score</SectionLabel>
      {result ? <Score result={result} /> : <p>Close a room to score it.</p>}
      <Weights weights={plan.weights} onChange={(weights, gesture) => onEdit({ type: 'weights', weights }, gesture)} />

      <Saved saved={saved} canSave={room !== null} onSave={save} onLoad={load} onRename={rename} onDelete={unsave} />
    </main>
  );
}

const mount = document.getElementById('app');
if (mount) createRoot(mount).render(<App />);

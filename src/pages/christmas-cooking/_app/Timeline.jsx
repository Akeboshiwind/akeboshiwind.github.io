import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../../../components/pixel/Icon.jsx';
import pencilSvg from 'pixelarticons/svg/pencil.svg?raw';
import { clock, duration, peak, placeOf, spans, stack, stepName, timeRange, totalMinutes } from './plan.js';

const SNAP = 5;
const MIN_PX_PER_MINUTE = 2;
const LEVEL_PX = 24;
const EDGE_PX = 48;
const EDGE_SPEED = 0.25;

const snap = (minutes) => Math.round(minutes / SNAP) * SNAP;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

/** The dishes as draggable bars on one clock, over a stack of everything cooking at each moment. */
export const Timeline = ({ plan, onMove, onEdit }) => {
  const { dinner, dishes } = plan;
  const [drag, setDrag] = useState(null);
  const [focused, setFocused] = useState(null);
  const scroller = useRef(null);
  const canvas = useRef(null);
  const lastStart = useRef(null);
  const pointerX = useRef(0);

  // Held still while dragging, or the scale would shift under the pointer.
  const range = drag?.range ?? timeRange(plan);
  const minutes = range.end - range.start;
  const clockStart = dinner + range.start;

  // Room added on the left would otherwise push every bar sideways in a scrolled chart.
  useLayoutEffect(() => {
    if (lastStart.current !== null) {
      scroller.current.scrollLeft += (lastStart.current - range.start) * (canvas.current.offsetWidth / minutes);
    }
    lastStart.current = range.start;
  }, [range.start, minutes]);

  const left = (time) => `${((time - range.start) / minutes) * 100}%`;
  const place = ({ start, end }) => ({ left: left(start), width: `${((end - start) / minutes) * 100}%` });

  const startDrag = (e, dish) => {
    if (e.button !== 0 || drag) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerX.current = e.clientX;
    setDrag({ id: dish.id, pointerId: e.pointerId, clientX: e.clientX, x: e.clientX + scroller.current.scrollLeft, finish: dish.finish, range, minutesPerPx: minutes / canvas.current.offsetWidth });
  };
  const followPointer = () => {
    const dish = dishes.find(({ id }) => id === drag.id);
    const x = pointerX.current + scroller.current.scrollLeft;
    const finish = clamp(snap(drag.finish + (x - drag.x) * drag.minutesPerPx), range.start + totalMinutes(dish), range.end);
    if (finish !== dish.finish) onMove(dish.id, finish);
  };
  const moveDrag = (e) => {
    if (drag?.pointerId !== e.pointerId) return;
    pointerX.current = e.clientX;
    followPointer();
  };

  const follow = useRef(followPointer);
  useLayoutEffect(() => { follow.current = followPointer; });

  // Scrolls the chart while a drag is held at its edge: a phone shows only about three hours of it.
  useEffect(() => {
    if (!drag) return;
    let frame;
    let last = performance.now();
    const tick = (now) => {
      const box = scroller.current.getBoundingClientRect();
      const past = Math.min(0, pointerX.current - box.left - EDGE_PX) + Math.max(0, pointerX.current - box.right + EDGE_PX);
      // Only towards the edge, so touching a bar that is already there doesn't move it.
      if (past * (pointerX.current - drag.clientX) > 0) {
        const before = scroller.current.scrollLeft;
        scroller.current.scrollLeft += clamp(past / EDGE_PX, -1, 1) * EDGE_SPEED * (now - last);
        if (scroller.current.scrollLeft !== before) follow.current();
      }
      last = now;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [drag]);

  const endDrag = (e) => { if (drag?.pointerId === e.pointerId) setDrag(null); };
  const cancelDrag = (e) => {
    if (drag?.pointerId !== e.pointerId) return;
    onMove(drag.id, drag.finish);
    setDrag(null);
  };
  const onKeyDown = (e, dish) => {
    const step = { ArrowLeft: -SNAP, ArrowDown: -SNAP, ArrowRight: SNAP, ArrowUp: SNAP, PageDown: -60, PageUp: 60 }[e.key];
    if (!step) return;
    e.preventDefault();
    onMove(dish.id, dish.finish + step);
  };

  const hours = Array.from({ length: minutes / 60 }, (_, i) => range.start + i * 60);
  const grid = (
    <div aria-hidden="true" className="absolute inset-0 pointer-events-none">
      {hours.map((time) => <span key={time} className="absolute inset-y-0 border-l-2 border-border opacity-50" style={{ left: left(time) }} />)}
      <span className="absolute inset-y-0 border-l-2 border-heading" style={{ left: left(0) }} />
    </div>
  );

  const busiest = peak(dishes);
  const active = drag?.id ?? focused;

  return (
    <div ref={scroller} className="pixel-panel overflow-auto max-h-[85dvh]">
      <div ref={canvas} className="relative" style={{ width: `max(100%, ${minutes * MIN_PX_PER_MINUTE}px)` }}>
        <div aria-hidden="true" className="sticky top-0 z-10 h-7 overflow-hidden bg-bg border-b-2 border-border">
          {hours.map((time, i) => (
            <span key={time} className="absolute top-1.5 pl-1 font-pixel text-pixel whitespace-nowrap" style={{ left: left(time) }}>
              {clock(clockStart + i * 60).slice(0, 5)}
            </span>
          ))}
          <span className="absolute inset-y-0 border-l-2 border-heading" style={{ left: left(0) }} />
        </div>

        <div className="relative py-2">
          {grid}
          <ul className="relative flex flex-col gap-3">
            {dishes.map((dish) => {
              const parts = spans(dish);
              const bar = { start: parts[0].start, end: dish.finish };
              const times = `${clock(dinner + bar.start)} to ${clock(dinner + bar.end)}`;
              return (
                <li key={dish.id}>
                  <div className="sticky left-0 w-fit max-w-[calc(100vw-2.5rem)] px-1">
                    <button className="flex items-center gap-2 px-1 bg-bg text-left cursor-pointer hover:text-accent" onClick={() => onEdit(dish)} aria-label={`Edit ${dish.name}`}>
                      <span className="text-sm text-heading truncate">{dish.name}</span>
                      <span className="font-pixel text-pixel whitespace-nowrap">{times.replace(' to ', '–')}</span>
                      <Icon svg={pencilSvg} className="w-3 h-3 shrink-0" />
                    </button>
                  </div>
                  <div className="relative h-9 pointer-coarse:h-11 mt-0.5">
                    <div
                      role="slider"
                      tabIndex={0}
                      aria-label={`Move ${dish.name}`}
                      aria-valuemin={range.start + totalMinutes(dish)}
                      aria-valuemax={range.end}
                      aria-valuenow={dish.finish}
                      aria-valuetext={times}
                      className="absolute inset-y-0 flex select-none touch-none cursor-grab before:absolute before:-inset-y-1 before:left-1/2 before:-translate-x-1/2 before:w-full before:min-w-12 active:cursor-grabbing outline-offset-2 focus-visible:outline-2 outline-accent"
                      style={place(bar)}
                      onPointerDown={(e) => startDrag(e, dish)}
                      onPointerMove={moveDrag}
                      onPointerUp={endDrag}
                      onPointerCancel={cancelDrag}
                      onKeyDown={(e) => onKeyDown(e, dish)}
                      onPointerEnter={() => setFocused(dish.id)}
                      onPointerLeave={() => setFocused(null)}
                      onFocus={() => setFocused(dish.id)}
                      onBlur={() => setFocused(null)}
                    >
                      {parts.map(({ step }) => (
                        <span
                          key={step.id}
                          className="pixel-block flex items-center px-1"
                          data-fill={placeOf(step).fill}
                          style={{ width: `${(step.minutes / totalMinutes(dish)) * 100}%` }}
                          title={`${stepName(step)}, ${duration(step.minutes)}`}
                        >
                          {stepName(step)} {duration(step.minutes)}
                        </span>
                      ))}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="sticky bottom-0 z-10 bg-bg border-t-2 border-border">
          <p className="label sticky left-0 w-fit px-2 pt-2">Cooking at once</p>
          <div
            role="img"
            aria-label={busiest.count ? `At most ${busiest.count} cooking at once, from ${clock(dinner + busiest.start)}` : 'Nothing cooking'}
            className="relative mt-2"
            style={{ height: Math.max(busiest.count, 3) * LEVEL_PX }}
          >
            {grid}
            {stack(dishes).map((block) => (
              <span
                key={`${block.dish.id} ${block.step.id} ${block.start}`}
                className="pixel-block absolute px-1"
                data-fill={placeOf(block.step).fill}
                data-active={block.dish.id === active || undefined}
                style={{ ...place(block), bottom: block.level * LEVEL_PX, height: LEVEL_PX }}
                title={`${block.dish.name}: ${stepName(block.step)}`}
              >
                {block.dish.name}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

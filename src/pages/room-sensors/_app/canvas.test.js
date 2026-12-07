import { describe, test, expect } from 'vitest';
import { FP300, parseRoom, perimeterPoint } from './geometry.js';
import { sampleScene, seenByAny, hiddenByDoor } from './scoring.js';
import { EMPTY } from './plan.js';
import { WORLD, drawPlan } from './canvas.js';

// One canvas px per centimetre of the plan.
const PX = 100;

function recordingCanvas(px = PX) {
  const texts = [];
  const fills = [];
  const noop = () => {};
  const ctx = new Proxy({}, {
    get: (_, key) => {
      if (key === 'fillText') return (text, x, y) => texts.push({ text, x: x / px, y: y / px });
      if (key === 'fillRect') return (x, y, w, h) => fills.push({ x: x / px, y: y / px, w: w / px, h: h / px });
      if (key === 'measureText') return (text) => ({ width: text.length * 8 });
      return noop;
    },
    set: () => true,
  });
  return { canvas: { width: WORLD.width * px, height: WORLD.height * px, getContext: () => ctx }, texts, fills };
}

const pt = (x, y) => ({ x, y });
const UP = -Math.PI / 2;
const DOWN = Math.PI / 2;

describe('drawPlan', () => {
  test('numbers each piece of furniture, seat and sensor from 1, in the order it is stored in the plan', () => {
    const room = parseRoom([pt(1, 1), pt(6, 1), pt(6, 6), pt(1, 6)]);
    const plan = {
      ...EMPTY,
      room,
      furniture: [{ x: 2, y: 2, w: 1, h: 1, tall: false }, { x: 4, y: 2, w: 1, h: 1, tall: true }],
      seats: [{ x: 2, y: 5, facing: UP }, { x: 3.5, y: 5, facing: UP }, { x: 5, y: 5, facing: UP }],
      sensors: [{ ...FP300, edge: 0, t: 0.3, facing: DOWN }, { ...FP300, edge: 0, t: 0.7, facing: DOWN }],
    };
    const samples = sampleScene(plan);
    const flags = seenByAny(room, samples, plan.sensors);
    const view = { samples, flags, hidden: hiddenByDoor(room, samples, flags, plan.sensors) };
    const { canvas, texts } = recordingCanvas();

    drawPlan(canvas, { plan, view, gesture: null, handles: [] });

    const nearest = (p) => texts.reduce((a, b) => (Math.hypot(a.x - p.x, a.y - p.y) <= Math.hypot(b.x - p.x, b.y - p.y) ? a : b));
    const numbered = (items) => items.map((p) => nearest(p).text);
    expect(numbered(plan.furniture.map(({ x, y, w, h }) => pt(x + w / 2, y + h / 2)))).toEqual(['1', '2']);
    expect(numbered(plan.seats)).toEqual(['1', '2', '3']);
    expect(numbered(plan.sensors.map((sensor) => perimeterPoint(room, sensor).point))).toEqual(['1', '2']);
    expect(texts.filter(({ x, y }) => x > 0.5 && y > 0.5)).toHaveLength(7);
  });

  test('draws room hidden while the door is open sparser than room seen, and unseen room not at all', () => {
    const cell = (x, y) => ({ kind: 'room', point: pt(x, y) });
    const view = { samples: [cell(2.125, 2.125), cell(3.125, 2.125), cell(4.125, 2.125)], flags: [1, 1, 0], hidden: [0, 1, 0] };
    const { canvas, fills } = recordingCanvas();

    drawPlan(canvas, { plan: EMPTY, view, gesture: null, handles: [] });

    const inCell = ({ point }) => fills.filter(({ x, y }) => Math.abs(x - point.x) < 0.1 && Math.abs(y - point.y) < 0.1).length;
    const [seen, hidden, unseen] = view.samples.map(inCell);
    expect(hidden).toBeGreaterThan(0);
    expect(hidden).toBeLessThan(seen);
    expect(unseen).toBe(0);
  });

  test('draws a handle around what it marks, never over it, so a seat still shows whether it is seen', () => {
    const at = pt(2.5, 2.5);
    const { canvas, fills } = recordingCanvas();

    drawPlan(canvas, { plan: EMPTY, view: null, gesture: null, handles: [{ part: 'body', at }] });

    const [background, ...drawn] = fills;
    expect(background).toMatchObject({ w: WORLD.width, h: WORLD.height });
    const covers = ({ x, y, w, h }, p, by) => x < p.x + by && p.x - by < x + w && y < p.y + by && p.y - by < y + h;
    const handle = drawn.filter((fill) => covers(fill, at, 0.2));
    expect(handle).not.toHaveLength(0);
    expect(handle.filter((fill) => covers(fill, at, 0.07))).toEqual([]);
  });

  test('marks the metres along the top and left edges, inside the plan', () => {
    const { canvas, texts } = recordingCanvas();

    drawPlan(canvas, { plan: EMPTY, view: null, gesture: null, handles: [] });

    const top = texts.filter(({ y }) => y < 0.5);
    const left = texts.filter(({ y }) => y >= 0.5);
    expect(top.map(({ text }) => text)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
    expect(left.map(({ text }) => text)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    top.slice(1, -1).forEach(({ text, x }) => expect(x).toBe(Number(text)));
    left.slice(0, -1).forEach(({ text, y }) => expect(y).toBe(Number(text)));
    texts.forEach(({ x, y }) => {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(WORLD.width);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(WORLD.height);
    });
  });

  test('marks every other metre where a mark for each would collide', () => {
    const { canvas, texts } = recordingCanvas(20);

    drawPlan(canvas, { plan: EMPTY, view: null, gesture: null, handles: [] });

    expect(texts.map(({ text }) => text)).toEqual(['0', '2', '4', '6', '8', '10', '12', '2', '4', '6', '8']);
  });

  test('keeps the number at the end, kept inside the plan, clear of its neighbour', () => {
    const { canvas, texts } = recordingCanvas(30);

    drawPlan(canvas, { plan: EMPTY, view: null, gesture: null, handles: [] });

    expect(texts.map(({ text }) => text)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '12', '1', '2', '3', '4', '5', '6', '7', '8']);
  });

  test.each([
    ['too small for a step to fit down the left edge', 2],
    ['not yet laid out, so zero wide', 0],
  ])('numbers only lines that are there on a plan %s', (_, px) => {
    const { canvas, texts } = recordingCanvas(px);

    drawPlan(canvas, { plan: EMPTY, view: null, gesture: null, handles: [] });

    expect(texts.map(({ text }) => text)).toEqual(['0']);
  });
});

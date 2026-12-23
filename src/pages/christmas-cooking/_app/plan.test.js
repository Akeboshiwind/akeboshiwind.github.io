import { describe, test, expect } from 'vitest';
import { clock, duration, parseClock, parseDraft, parsePlan, peak, stack, timeRange, spans, EMPTY_PLAN, EXAMPLE_PLAN } from './plan.js';

const dish = (id, finish, ...steps) => ({
  id, name: id, finish,
  steps: steps.map(([where, minutes], i) => ({ id: `${id}${i}`, name: '', where, minutes })),
});

describe('clock', () => {
  test.each([[900, '15:00'], [65, '01:05'], [-30, '23:30 (day before)'], [1450, '00:10 (day after)'], [-1500, '23:00 (2 days before)']])('%i is %s', (minutes, text) => {
    expect(clock(minutes)).toBe(text);
  });
  test('reads back a time field, and refuses a blank one', () => {
    expect(parseClock('15:05')).toBe(905);
    expect(parseClock('')).toBeNull();
  });
});

test.each([[45, '45m'], [60, '1h'], [210, '3h 30m']])('duration of %i is %s', (minutes, text) => {
  expect(duration(minutes)).toBe(text);
});

test('steps run back to back and end when the dish finishes', () => {
  expect(spans(dish('potatoes', -10, ['hob', 10], ['oven', 60])).map(({ start, end }) => [start, end])).toEqual([[-80, -70], [-70, -10]]);
});

describe('stack', () => {
  const shape = (dishes) => stack(dishes).map(({ step, start, end, level }) => [step.id, start, end, level]);

  test('overlapping steps sit on different levels', () => {
    expect(shape([dish('a', 0, ['oven', 60]), dish('b', 0, ['oven', 60])])).toEqual([['a0', -60, 0, 0], ['b0', -60, 0, 1]]);
  });
  test('steps that only touch share a level', () => {
    expect(shape([dish('a', -30, ['oven', 30]), dish('b', 0, ['oven', 30])])).toEqual([['a0', -60, -30, 0], ['b0', -30, 0, 0]]);
  });
  test('a step drops down when the one beneath it ends', () => {
    expect(shape([dish('a', -30, ['oven', 30]), dish('b', 0, ['oven', 60])])).toEqual([['a0', -60, -30, 0], ['b0', -60, -30, 1], ['b0', -30, 0, 0]]);
  });
  test('a step that starts later goes on top, so nothing already cooking is pushed up', () => {
    expect(shape([dish('a', 0, ['oven', 10]), dish('b', 0, ['oven', 60])])).toEqual([['b0', -60, 0, 0], ['a0', -10, 0, 1]]);
  });
  test('resting is not cooking', () => {
    expect(shape([dish('a', 0, ['oven', 60], ['none', 30])])).toEqual([['a0', -90, -30, 0]]);
  });
});

describe('peak', () => {
  const dishes = [dish('a', 0, ['oven', 60]), dish('b', -10, ['hob', 20]), dish('c', 0, ['oven', 5])];
  test('counts the most at once and says when it first happens', () => {
    expect(peak(dishes)).toEqual({ count: 2, start: -30, end: -10 });
  });
  test('can be asked about one appliance', () => {
    expect(peak(dishes, 'oven')).toEqual({ count: 2, start: -5, end: 0 });
    expect(peak(dishes, 'air-fryer').count).toBe(0);
  });
  test('runs on through a swap of equal height', () => {
    expect(peak([dish('a', -30, ['oven', 30]), dish('b', 0, ['oven', 30])])).toEqual({ count: 1, start: -60, end: 0 });
  });
});

test('the time range starts and ends on the hour, with room to drag and dinner in view', () => {
  const { start, end } = timeRange({ dinner: 915, dishes: [dish('a', -60, ['oven', 30])] });
  expect([915 + start, 915 + end]).toEqual([720, 960]);
});

describe('parseDraft', () => {
  const draft = { id: 'a', name: ' Turkey ', finish: 0, steps: [{ id: 's', name: ' Roast ', where: 'oven', minutes: '180' }] };
  test('trims the names and reads the minutes', () => {
    expect(parseDraft(draft)).toEqual({ id: 'a', name: 'Turkey', finish: 0, steps: [{ id: 's', name: 'Roast', where: 'oven', minutes: 180 }] });
  });
  test.each([
    ['no name', { name: ' ' }],
    ['no steps', { steps: [] }],
    ...['', '0', '-5', '1.5', '99999'].map((minutes) => [`"${minutes}" minutes`, { steps: [{ ...draft.steps[0], minutes }] }]),
    ['an unknown appliance', { steps: [{ ...draft.steps[0], where: 'bbq' }] }],
  ])('refuses %s', (_, change) => {
    expect(parseDraft({ ...draft, ...change })).toBeNull();
  });
});

describe('parsePlan', () => {
  test('round-trips a saved plan', () => {
    expect(parsePlan(JSON.parse(JSON.stringify(EXAMPLE_PLAN)))).toEqual(EXAMPLE_PLAN);
  });
  test('falls back to an empty plan, and drops only the broken dishes', () => {
    expect(parsePlan(null)).toEqual(EMPTY_PLAN);
    const good = dish('a', 0, ['oven', 10]);
    expect(parsePlan({ dinner: 800, dishes: [good, null, { id: 'b' }] })).toEqual({ dinner: 800, dishes: [good] });
  });
});

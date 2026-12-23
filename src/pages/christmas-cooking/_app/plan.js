/**
 * A plan is `{ dinner, dishes }`, `dinner` being minutes after midnight.
 * A dish is `{ id, name, finish, steps }`: its steps run back to back and end at `finish`.
 * `finish`, and every `start` and `end` here, is in minutes relative to dinner, so 0 is dinner and -60 an hour before.
 */

const DAY = 24 * 60;
const MAX_MINUTES = 2 * DAY;

/** Where a step happens. `none` is resting or waiting: it holds a dish up but isn't cooking. */
export const PLACES = [
  { id: 'oven', name: 'Oven', fill: 'solid' },
  { id: 'air-fryer', name: 'Air fryer', fill: 'stripe' },
  { id: 'hob', name: 'Hob', fill: 'line' },
  { id: 'none', name: 'Rest', fill: undefined },
];
export const COOKERS = PLACES.filter(({ id }) => id !== 'none');
export const placeOf = (step) => PLACES.find(({ id }) => id === step.where);
export const stepName = (step) => step.name || placeOf(step).name;

export const EMPTY_PLAN = { dinner: 15 * 60, dishes: [] };

const example = (name, finish, ...steps) => ({
  id: name,
  name,
  finish,
  steps: steps.map(([stepName, where, minutes], i) => ({ id: `${name} ${i}`, name: stepName, where, minutes })),
});

export const EXAMPLE_PLAN = {
  dinner: 15 * 60,
  dishes: [
    example('Turkey', 0, ['Roast', 'oven', 180], ['Rest', 'none', 45]),
    example('Roast potatoes', 0, ['Parboil', 'hob', 10], ['Roast', 'oven', 60]),
    example('Parsnips', 0, ['Roast', 'oven', 40]),
    example('Stuffing', 0, ['Bake', 'oven', 30]),
    example('Pigs in blankets', 0, ['Air fry', 'air-fryer', 20]),
    example('Sprouts', 0, ['Boil', 'hob', 10]),
    example('Christmas pudding', 60, ['Steam', 'hob', 120]),
  ],
};

export function clock(minutes) {
  const day = Math.floor(minutes / DAY);
  const inDay = minutes - day * DAY;
  const time = [Math.floor(inDay / 60), inDay % 60].map((n) => String(n).padStart(2, '0')).join(':');
  if (day === 0) return time;
  const days = Math.abs(day) === 1 ? 'day' : `${Math.abs(day)} days`;
  return `${time} (${days} ${day < 0 ? 'before' : 'after'})`;
}

export function parseClock(text) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text);
  return match && Number(match[1]) * 60 + Number(match[2]);
}

export function duration(minutes) {
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return [h && `${h}h`, m && `${m}m`].filter(Boolean).join(' ');
}

export const totalMinutes = (dish) => dish.steps.reduce((sum, { minutes }) => sum + minutes, 0);

export function spans(dish) {
  let start = dish.finish - totalMinutes(dish);
  return dish.steps.map((step) => {
    const span = { dish, step, start, end: start + step.minutes };
    start = span.end;
    return span;
  });
}

/** Cooking steps cut wherever one starts or ends: `[{ start, end, live }]`, in time order, `live` with the earliest started first. */
function slices(dishes) {
  const cooking = dishes.flatMap(spans)
    .filter(({ step }) => step.where !== 'none')
    .sort((a, b) => a.start - b.start);
  const cuts = [...new Set(cooking.flatMap(({ start, end }) => [start, end]))].sort((a, b) => a - b);
  return cuts.slice(1).map((end, i) => ({
    start: cuts[i],
    end,
    live: cooking.filter((span) => span.start <= cuts[i] && span.end >= end),
  }));
}

/** Every cooking step piled up over time: blocks of `{ dish, step, start, end, level }`, level 0 at the bottom. */
export function stack(dishes) {
  const blocks = [];
  const latest = new Map();
  for (const { start, end, live } of slices(dishes)) {
    live.forEach(({ dish, step }, level) => {
      const previous = latest.get(step);
      if (previous?.level === level) {
        previous.end = end;
        return;
      }
      const block = { dish, step, start, end, level };
      latest.set(step, block);
      blocks.push(block);
    });
  }
  return blocks;
}

/** The most steps cooking at once, and the first stretch of time that happens; `where` narrows it to one cooker. */
export function peak(dishes, where) {
  let best = { count: 0, start: 0, end: 0 };
  for (const { start, end, live } of slices(dishes)) {
    const count = where ? live.filter(({ step }) => step.where === where).length : live.length;
    if (count > best.count) best = { count, start, end };
    else if (count > 0 && count === best.count && start === best.end) best.end = end;
  }
  return best;
}

/** The stretch of time to draw, starting and ending on a clock hour. */
export function timeRange({ dinner, dishes }) {
  const first = Math.min(0, ...dishes.map((dish) => dish.finish - totalMinutes(dish)));
  const last = Math.max(0, ...dishes.map((dish) => dish.finish));
  return {
    start: Math.floor((dinner + first - 60) / 60) * 60 - dinner,
    end: Math.ceil((dinner + last + 30) / 60) * 60 - dinner,
  };
}

const parseText = (value) => (typeof value === 'string' ? value.trim() : '');

function parseStep(raw) {
  const minutes = Number(raw?.minutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES) return null;
  if (typeof raw.id !== 'string' || !PLACES.some(({ id }) => id === raw.where)) return null;
  return { id: raw.id, name: parseText(raw.name), where: raw.where, minutes };
}

/** A dish from what was typed or saved, or null if it has no name, no steps or a step without a valid time. */
export function parseDraft(raw) {
  const name = parseText(raw?.name);
  if (!name || typeof raw.id !== 'string' || !Number.isInteger(raw.finish) || !Array.isArray(raw.steps)) return null;
  const steps = raw.steps.map(parseStep);
  if (steps.length === 0 || steps.includes(null)) return null;
  return { id: raw.id, name, finish: raw.finish, steps };
}

export function parsePlan(raw) {
  const { dinner } = raw ?? {};
  return {
    dinner: Number.isInteger(dinner) && dinner >= 0 && dinner < DAY ? dinner : EMPTY_PLAN.dinner,
    dishes: Array.isArray(raw?.dishes) ? raw.dishes.map(parseDraft).filter(Boolean) : [],
  };
}

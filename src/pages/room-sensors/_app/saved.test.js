import { describe, test, expect } from 'vitest';
import { EMPTY, edit } from './plan.js';
import { parseSaved } from './saved.js';

const room = [[0, 0], [4, 0], [4, 4], [0, 4]]
  .map(([x, y]) => ({ type: 'corner', point: { x, y } }))
  .concat({ type: 'close' })
  .reduce(edit, EMPTY);
const thumbnail = 'data:image/png;base64,AAAA';
const stored = (value) => JSON.parse(JSON.stringify(value));

describe('the saved plans', () => {
  test('come back as they were stored, in order', () => {
    const saved = [
      { id: 'a', plan: room, thumbnail },
      { id: 'b', plan: EMPTY, thumbnail },
    ];
    expect(parseSaved(stored(saved))).toEqual(saved);
  });

  test.each([['nothing', null], ['an object', {}], ['a string', 'saved']])('are none where %s was stored', (_, value) => {
    expect(parseSaved(value)).toEqual([]);
  });

  test.each([
    ['nothing', null],
    ['a plan with no id', { plan: room, thumbnail }],
    ['a plan with no picture', { id: 'x', plan: room }],
    ['a picture that is not an image', { id: 'x', plan: room, thumbnail: 'https://example.com/x.png' }],
    ['a plan that no longer parses', { id: 'x', plan: { ...room, room: 'square' }, thumbnail }],
    ['no plan', { id: 'x', thumbnail }],
  ])('drop %s, and keep the rest', (_, broken) => {
    const kept = { id: 'k', plan: room, thumbnail };
    expect(parseSaved(stored([broken, kept]))).toEqual([kept]);
  });
});

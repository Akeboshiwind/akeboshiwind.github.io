import { describe, test, expect } from 'vitest';
import { EMPTY, edit } from './plan.js';
import { nextName, parseSaved } from './saved.js';

const room = [[0, 0], [4, 0], [4, 4], [0, 4]]
  .map(([x, y]) => ({ type: 'corner', point: { x, y } }))
  .concat({ type: 'close' })
  .reduce(edit, EMPTY);
const thumbnail = 'data:image/png;base64,AAAA';
const stored = (value) => JSON.parse(JSON.stringify(value));

describe('the saved plans', () => {
  test('come back as they were stored, in order', () => {
    const saved = [
      { id: 'a', name: 'Lounge', plan: room, thumbnail },
      { id: 'b', name: 'Room 2', plan: EMPTY, thumbnail },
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
    const kept = { id: 'k', name: 'Kept', plan: room, thumbnail };
    expect(parseSaved(stored([broken, kept]))).toEqual([kept]);
  });

  test('saved before they had names are named after the next unused room number', () => {
    const saved = [
      { id: 'a', plan: room, thumbnail },
      { id: 'b', name: 'Room 1', plan: room, thumbnail },
      { id: 'c', name: '', plan: room, thumbnail },
      { id: 'd', name: 7, plan: room, thumbnail },
    ];
    expect(parseSaved(stored(saved)).map(({ name }) => name)).toEqual(['Room 2', 'Room 1', 'Room 3', 'Room 4']);
  });
});

describe('the name for the next save', () => {
  test.each([
    [[], 'Room 1'],
    [['Room 1', 'Room 2'], 'Room 3'],
    [['Room 2', 'Lounge'], 'Room 1'],
    [['Room 1', 'Room 3'], 'Room 2'],
  ])('after %j is %s', (names, name) => {
    expect(nextName(names)).toBe(name);
  });
});

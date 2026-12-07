import { describe, test, expect } from 'vitest';
import { start, record, undo, redo } from './history.js';

const a = { name: 'a' };
const b = { name: 'b' };
const c = { name: 'c' };

const through = (...plans) => plans.reduce((history, plan) => record(history, plan), start(a));

describe('history', () => {
  test('starts with nothing to undo or redo', () => {
    expect(start(a)).toEqual({ past: [], present: a, future: [], gesture: null });
  });

  test('undoes each edit in turn, and redoes them', () => {
    const edited = through(b, c);
    expect(undo(edited).present).toBe(b);
    expect(undo(undo(edited)).present).toBe(a);
    expect(redo(undo(undo(edited))).present).toBe(b);
    expect(redo(redo(undo(undo(edited))))).toEqual(edited);
  });

  test('with nothing to undo or redo, stays as it is', () => {
    const history = start(a);
    expect(undo(history)).toBe(history);
    expect(redo(history)).toBe(history);
  });

  test('an edit after an undo drops what could be redone', () => {
    const edited = record(undo(through(b)), c);
    expect(edited.future).toEqual([]);
    expect(undo(edited).present).toBe(a);
  });

  test('an edit that leaves the plan as it was adds nothing to undo', () => {
    const history = through(b);
    expect(record(history, b)).toBe(history);
    expect(record(undo(history), a).future).toEqual([b]);
  });

  describe('a gesture', () => {
    const drag = {};

    test('is undone in one step, however many edits it makes', () => {
      const dragged = [b, c].reduce((h, plan) => record(h, plan, drag), start(a));
      expect(dragged.present).toBe(c);
      expect(undo(dragged).present).toBe(a);
      expect(undo(dragged).past).toEqual([]);
    });

    test('is a step of its own, apart from the edit before it and the gesture after it', () => {
      const dragged = record(record(record(start(a), b), c, drag), b, {});
      expect(undo(dragged).present).toBe(c);
      expect(undo(undo(dragged)).present).toBe(b);
    });

    test('whose first edit changes nothing still starts its own step', () => {
      const next = {};
      const dragged = record(record(record(start(a), b, drag), b, next), c, next);
      expect(undo(dragged).present).toBe(b);
    });

    test('carried on after an undo is a new step', () => {
      const dragged = record(undo(record(record(start(a), b), c, drag)), c, drag);
      expect(undo(dragged).present).toBe(b);
    });
  });
});

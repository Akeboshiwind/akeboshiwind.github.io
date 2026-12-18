import { describe, test, expect } from 'vitest';
import { frameAtTime, seekTime, formatTime } from './frames.js';

const constant = (fps, count) => ({ count, fps, timeOf: (n) => n / fps });
const variable = { count: 4, fps: 30, timeOf: (n) => [0, 0.1, 0.15, 0.4][n] };

describe('frameAtTime', () => {
  test('the frame showing at a time', () => {
    const s = constant(25, 50);
    expect(frameAtTime(s, 0)).toBe(0);
    expect(frameAtTime(s, 0.039)).toBe(0);
    expect(frameAtTime(s, 0.04)).toBe(1);
    expect(frameAtTime(s, 1.5)).toBe(37);
  });

  test('follows uneven frame times', () => {
    expect(frameAtTime(variable, 0.12)).toBe(1);
    expect(frameAtTime(variable, 0.3)).toBe(2);
    expect(frameAtTime(variable, 0.4)).toBe(3);
  });

  test('clamps to the first and last frame', () => {
    expect(frameAtTime(constant(25, 50), -1)).toBe(0);
    expect(frameAtTime(constant(25, 50), 99)).toBe(49);
  });

  test('a rounded timestamp just short of a frame still names it', () => {
    expect(frameAtTime(constant(30, 60), 1 / 30 - 1e-7)).toBe(1);
  });
});

describe('seekTime', () => {
  test('the middle of a frame, so a seek cannot land on the frame before', () => {
    expect(seekTime(variable, 1)).toBeCloseTo(0.125);
    expect(frameAtTime(variable, seekTime(variable, 2))).toBe(2);
  });

  test('the last frame lasts one frame interval', () => {
    expect(seekTime(variable, 3)).toBeCloseTo(0.4 + 1 / 60);
  });

  test('round-trips every frame', () => {
    const s = constant(29.97, 300);
    for (let n = 0; n < s.count; n++) expect(frameAtTime(s, seekTime(s, n))).toBe(n);
  });
});

describe('formatTime', () => {
  test('minutes, seconds and milliseconds', () => {
    expect(formatTime(0)).toBe('0:00.000');
    expect(formatTime(65.4321)).toBe('1:05.432');
  });

  test('hours once the video needs them', () => {
    expect(formatTime(3725.5)).toBe('1:02:05.500');
  });
});

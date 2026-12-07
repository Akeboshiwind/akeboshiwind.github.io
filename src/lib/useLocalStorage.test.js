import { describe, test, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useLocalStorage } from './useLocalStorage.js';

describe('useLocalStorage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test('returns initial value when localStorage is empty', () => {
    const { result } = renderHook(() => useLocalStorage('key', 'default'));
    expect(result.current[0]).toBe('default');
  });

  test('returns stored value when localStorage has data', () => {
    localStorage.setItem('key', JSON.stringify('stored'));
    const { result } = renderHook(() => useLocalStorage('key', 'default'));
    expect(result.current[0]).toBe('stored');
  });

  test('updates localStorage when value changes', () => {
    const { result } = renderHook(() => useLocalStorage('key', 'initial'));
    act(() => { result.current[1]('updated'); });
    expect(result.current[0]).toBe('updated');
    expect(JSON.parse(localStorage.getItem('key'))).toBe('updated');
  });

  test('uses prefix when provided', () => {
    const { result } = renderHook(() =>
      useLocalStorage('key', 'initial', { prefix: 'app_' })
    );
    act(() => { result.current[1]('value'); });
    expect(JSON.parse(localStorage.getItem('app_key'))).toBe('value');
    expect(localStorage.getItem('key')).toBeNull();
  });

  test('reads what was stored through parse, and stores what it read back', () => {
    localStorage.setItem('key', JSON.stringify([1, 'two', 3]));
    const { result } = renderHook(() =>
      useLocalStorage('key', [], { parse: (v) => v.filter(Number.isInteger) })
    );
    expect(result.current[0]).toEqual([1, 3]);
    expect(JSON.parse(localStorage.getItem('key'))).toEqual([1, 3]);
  });

  test('lets an error thrown by parse through, leaving what was stored', () => {
    localStorage.setItem('key', JSON.stringify([1]));
    const parse = () => { throw new Error('bug'); };
    expect(() => renderHook(() => useLocalStorage('key', [], { parse }))).toThrow('bug');
    expect(localStorage.getItem('key')).toBe('[1]');
  });

  test('falls back to initial value if JSON parse fails', () => {
    localStorage.setItem('key', 'not-json{');
    const { result } = renderHook(() => useLocalStorage('key', 'default'));
    expect(result.current[0]).toBe('default');
  });
});

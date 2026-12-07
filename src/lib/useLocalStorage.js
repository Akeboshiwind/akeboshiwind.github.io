import { useState, useEffect } from 'react';

export const useLocalStorage = (key, initialValue, { prefix = '', parse = (v) => v } = {}) => {
  const fullKey = prefix + key;
  const [value, setValue] = useState(() => {
    let stored;
    try {
      const item = localStorage.getItem(fullKey);
      if (item === null) return initialValue;
      stored = JSON.parse(item);
    } catch { return initialValue; }
    return parse(stored);
  });
  useEffect(() => {
    try { localStorage.setItem(fullKey, JSON.stringify(value)); }
    catch { /* quota exceeded */ }
  }, [value, fullKey]);
  return [value, setValue];
};

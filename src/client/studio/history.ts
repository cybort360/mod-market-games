import { useCallback, useReducer } from 'react';

// Undo/redo for the whole project spec. Rapid edits to the same field are coalesced.
interface H<T> { past: T[]; present: T; future: T[]; lastKey: string | null; lastAt: number }
type A<T> = { type: 'set'; next: T; key?: string } | { type: 'undo' } | { type: 'redo' } | { type: 'reset'; next: T };

function reducer<T>(s: H<T>, a: A<T>): H<T> {
  switch (a.type) {
    case 'set': {
      const now = Date.now();
      if (a.key && a.key === s.lastKey && now - s.lastAt < 1200) return { ...s, present: a.next, future: [], lastAt: now };
      return { past: [...s.past, s.present].slice(-100), present: a.next, future: [], lastKey: a.key ?? null, lastAt: now };
    }
    case 'undo': return s.past.length ? { past: s.past.slice(0, -1), present: s.past.at(-1)!, future: [s.present, ...s.future], lastKey: null, lastAt: 0 } : s;
    case 'redo': return s.future.length ? { past: [...s.past, s.present], present: s.future[0]!, future: s.future.slice(1), lastKey: null, lastAt: 0 } : s;
    case 'reset': return { past: [], present: a.next, future: [], lastKey: null, lastAt: 0 };
  }
}

export function useHistory<T>(initial: T) {
  const [s, dispatch] = useReducer(reducer<T>, { past: [], present: initial, future: [], lastKey: null, lastAt: 0 });
  return {
    value: s.present,
    set: useCallback((next: T, key?: string) => dispatch({ type: 'set', next, ...(key ? { key } : {}) }), []),
    undo: useCallback(() => dispatch({ type: 'undo' }), []),
    redo: useCallback(() => dispatch({ type: 'redo' }), []),
    reset: useCallback((next: T) => dispatch({ type: 'reset', next }), []),
    canUndo: s.past.length > 0,
    canRedo: s.future.length > 0,
  };
}

import { describe, expect, it } from 'vitest';
import { DEFAULT_HANDLE_VISIBILITY, HANDLE_SETTINGS_KEY, normalizeHandleVisibility, readHandleVisibility, toggleHandleVisibility } from './handle-settings';
import type { HandleVisibility } from './handle-settings';

describe('handle placement preferences', () => {
  it('defaults to click/focus and toolbar handles', () => {
    expect(normalizeHandleVisibility(null)).toEqual({ hover: false, options: true, focused: true });
  });
  it('keeps at least one placement enabled for every valid combination', () => {
    for (let mask = 1; mask < 8; mask++) {
      const settings = { hover: !!(mask & 1), options: !!(mask & 2), focused: !!(mask & 4) };
      if (settings.hover && settings.focused) continue;
      for (const key of Object.keys(settings) as (keyof HandleVisibility)[]) {
        const next = toggleHandleVisibility(settings, key);
        expect(Object.values(next).some(Boolean)).toBe(true);
        expect(next.hover && next.focused).toBe(false);
        if (Object.values(settings).filter(Boolean).length === 1 && settings[key]) expect(next).toBe(settings);
      }
    }
  });
  it('restores valid saved combinations exactly', () => {
    for (let mask = 1; mask < 8; mask++) {
      const settings = { hover: !!(mask & 1), options: !!(mask & 2), focused: !!(mask & 4) };
      if (settings.hover && settings.focused) continue;
      expect(readHandleVisibility({ getItem: key => key === HANDLE_SETTINGS_KEY ? JSON.stringify(settings) : null })).toEqual(settings);
    }
  });
  it('switches gutter modes while keeping the toolbar independent', () => {
    expect(toggleHandleVisibility({ hover: true, options: true, focused: false }, 'focused')).toEqual({ hover: false, options: true, focused: true });
    expect(toggleHandleVisibility({ hover: false, options: false, focused: true }, 'hover')).toEqual({ hover: true, options: false, focused: false });
    expect(normalizeHandleVisibility({ hover: true, options: true, focused: true })).toEqual({ hover: true, options: true, focused: false });
  });
  it('recovers from invalid or all-disabled saved preferences', () => {
    expect(readHandleVisibility({ getItem: () => '{broken' })).toEqual(DEFAULT_HANDLE_VISIBILITY);
    expect(normalizeHandleVisibility({ hover: false, options: false, focused: false })).toEqual(DEFAULT_HANDLE_VISIBILITY);
    expect(readHandleVisibility({ getItem: () => { throw new Error('Storage unavailable'); } })).toEqual(DEFAULT_HANDLE_VISIBILITY);
  });
});

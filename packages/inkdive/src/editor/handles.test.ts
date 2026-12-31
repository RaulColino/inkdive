import { describe, expect, it } from 'vitest';
import { resolveHandleVisibility } from './handles';

describe('handle visibility for embedded editors', () => {
  it('shows the handle on click or focus by default', () => {
    expect(resolveHandleVisibility()).toEqual({ hover: false, options: true, focused: true });
  });
  it('replaces the default gutter mode when hover is requested', () => {
    expect(resolveHandleVisibility({ hover: true })).toEqual({ hover: true, options: true, focused: false });
  });
  it('keeps every explicit choice', () => {
    expect(resolveHandleVisibility({ hover: false, options: false, focused: false })).toEqual({ hover: false, options: false, focused: false });
  });
});

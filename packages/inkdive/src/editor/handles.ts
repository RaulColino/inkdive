/** Where the six-dot handle for moving blocks appears. */
export interface HandleVisibility {
  /** Beside the block under the pointer. */
  hover: boolean;
  /** In the formatting toolbar. */
  options: boolean;
  /** Beside the block being edited. */
  focused: boolean;
}
export const DEFAULT_HANDLE_VISIBILITY: HandleVisibility = { hover: false, options: true, focused: true };

/** Fills in the defaults. Hover and focused share the gutter, so asking for one turns off the other's default. */
export function resolveHandleVisibility(handles: Partial<HandleVisibility> = {}): HandleVisibility {
  const settings = { ...DEFAULT_HANDLE_VISIBILITY, ...handles };
  if (handles.hover && handles.focused === undefined) settings.focused = false;
  if (handles.focused && handles.hover === undefined) settings.hover = false;
  return settings;
}

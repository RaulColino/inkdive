/** Where the six-dot handle for moving blocks appears. */
export interface HandleVisibility {
  /** Beside the block under the pointer. */
  hover: boolean;
  /** In the formatting toolbar. */
  options: boolean;
  /** Beside the block being edited. */
  focused: boolean;
}
export const DEFAULT_HANDLE_VISIBILITY: HandleVisibility = { hover: true, options: true, focused: false };

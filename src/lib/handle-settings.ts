export interface HandleVisibility {
  hover: boolean;
  options: boolean;
  focused: boolean;
}

export const HANDLE_SETTINGS_KEY = 'inkdive.handleVisibility';
export const DEFAULT_HANDLE_VISIBILITY: HandleVisibility = {
  hover: true,
  options: true,
  focused: false,
};

export function normalizeHandleVisibility(value: unknown): HandleVisibility {
  if (!value || typeof value !== 'object') return { ...DEFAULT_HANDLE_VISIBILITY };
  const saved = value as Partial<HandleVisibility>;
  const settings = { ...DEFAULT_HANDLE_VISIBILITY };
  for (const key of Object.keys(settings) as (keyof HandleVisibility)[]) {
    if (typeof saved[key] === 'boolean') settings[key] = saved[key];
  }
  if (settings.hover && settings.focused) {
    if (saved.focused === true && saved.hover !== true) settings.hover = false;
    else settings.focused = false;
  }
  return Object.values(settings).some(Boolean) ? settings : { ...DEFAULT_HANDLE_VISIBILITY };
}

export function readHandleVisibility(storage: Pick<Storage, 'getItem'> = localStorage): HandleVisibility {
  try {
    return normalizeHandleVisibility(JSON.parse(storage.getItem(HANDLE_SETTINGS_KEY) || 'null'));
  } catch {
    return { ...DEFAULT_HANDLE_VISIBILITY };
  }
}

export function toggleHandleVisibility(settings: HandleVisibility, key: keyof HandleVisibility): HandleVisibility {
  const next = { ...settings, [key]: !settings[key] };
  if (key === 'hover' && next.hover) next.focused = false;
  if (key === 'focused' && next.focused) next.hover = false;
  return Object.values(next).some(Boolean) ? next : settings;
}

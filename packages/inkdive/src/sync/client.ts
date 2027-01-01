import { ConflictError } from '../session';
import type { Store } from '../session';
import { DEFAULT_URL, HEADER } from './protocol';

export interface SyncOptions {
  /** File to edit, relative to the plugin's `root`. */
  path: string;
  /** Address of the plugin. Default: `/__inkdive`. */
  url?: string;
}
async function answer(request: Promise<Response>, unavailable: () => string): Promise<{ status: number; content?: string | null; error?: string }> {
  let response: Response;
  try { response = await request; } catch { throw new Error(unavailable()); }
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error(unavailable());
  try { return { status: response.status, ...await response.json() }; } catch { throw new Error(unavailable()); }
}
/**
 * Some frameworks, Astro among them, reload the page when a content file changes. The editor already shows
 * that change, and a reload would interrupt typing, so the page skips a reload that follows one.
 */
let lastChange = 0, guarded = false;
function skipReloads(url: string) {
  if (guarded) return;
  guarded = true;
  import(/* @vite-ignore */ url + '/client.js').then(module => module.skipReloads(() => Date.now() - lastChange < 3000), () => { guarded = false; });
}
// One connection per plugin address, however many editors are on the page.
const streams = new Map<string, { source: EventSource; listeners: Set<(path: string) => void> }>();
function listen(url: string, listener: (path: string) => void) {
  let stream = streams.get(url);
  if (!stream) {
    const source = new EventSource(url + '/events'), listeners = new Set<(path: string) => void>();
    source.onmessage = event => {
      let data: { path?: string };
      try { data = JSON.parse(event.data); } catch { return; }
      if (typeof data?.path !== 'string') return;
      lastChange = Date.now();
      listeners.forEach(each => each(data.path!));
    };
    // After a lost connection, changes may have been missed.
    let opened = false;
    source.onopen = () => { if (opened) listeners.forEach(each => each('*')); opened = true; };
    streams.set(url, stream = { source, listeners });
  }
  const { source, listeners } = stream;
  listeners.add(listener);
  return () => { listeners.delete(listener); if (!listeners.size) { source.close(); streams.delete(url); } };
}
/** `unavailable` explains, in the editor's language, that nothing answers. */
export function fileStore({ path, url = DEFAULT_URL }: SyncOptions, unavailable: () => string): Store {
  const headers = { [HEADER]: '1', 'content-type': 'application/json' };
  return {
    async read() {
      const { status, content, error } = await answer(fetch(url + '/file?path=' + encodeURIComponent(path), { headers }), unavailable);
      if (status === 404) return null;
      if (status !== 200) throw new Error(error || unavailable());
      return content ?? '';
    },
    async write(source, expected) {
      lastChange = Date.now();
      const { status, content, error } = await answer(fetch(url + '/file', { method: 'PUT', headers, body: JSON.stringify({ path, content: source, expected }), keepalive: source.length < 20_000 }), unavailable);
      if (status === 409) throw new ConflictError(content ?? null);
      if (status !== 200) throw new Error(error || unavailable());
    },
    watch(changed) {
      skipReloads(url);
      return listen(url, changedPath => { if (changedPath === path || changedPath === '*') changed(); });
    },
  };
}
/** Images next to the page come from the plugin. Those from the site root are already served. */
export const syncImage = ({ path, url = DEFAULT_URL }: SyncOptions) => (src: string) =>
  src.startsWith('/') ? src : `${url}/image?path=${encodeURIComponent(path)}&src=${encodeURIComponent(src)}`;

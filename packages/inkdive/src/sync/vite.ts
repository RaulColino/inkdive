import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { Plugin } from 'vite';
import { DEFAULT_URL, HEADER } from './protocol';

export interface InkdivePluginOptions {
  /** Folder with the .md and .mdx files that may be edited, relative to the project. */
  root: string;
  /** Address used by the editor's `sync` option. Default: `/__inkdive`. */
  url?: string;
  /** Also accept other devices, when the dev server is exposed with `--host`. They can then change your files. Default: false. */
  network?: boolean;
}
const prepared = ['@tiptap/react', '@tiptap/core', '@tiptap/pm/state', '@tiptap/pm/transform', '@tiptap/starter-kit', '@tiptap/extension-node-range', '@tiptap/extension-code', '@tiptap/extension-code-block', '@tiptap/extension-heading', '@tiptap/extension-image', '@tiptap/extension-link', '@tiptap/extension-list', '@tiptap/extension-table', '@floating-ui/dom', 'lucide-react', 'acorn', 'unified', 'remark-parse', 'remark-gfm', 'remark-mdx', 'remark-frontmatter', 'remark-stringify'];
const MAX_BYTES = 5_000_000;
const MAX_IMAGE_BYTES = 10_000_000;
const images: Record<string, string> = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif' };

class Refused extends Error { constructor(readonly status: number, message: string) { super(message); } }

/** Find a file inside `root` without following links out of it. */
export function locate(root: string, relative: unknown, allowed: RegExp): string {
  if (typeof relative !== 'string' || !relative || relative.length > 1000 || /[\0\\]/.test(relative)) throw new Refused(400, 'Choose a file inside the content folder.');
  const parts = relative.split('/');
  // No hidden files, and no way up.
  if (parts.some(part => !part || part.startsWith('.')) || path.isAbsolute(relative) || /^[a-z]:/i.test(relative)) throw new Refused(400, 'Choose a file inside the content folder.');
  if (!allowed.test(relative)) throw new Refused(400, 'This type of file cannot be edited here.');
  let current: string;
  try {
    current = fs.realpathSync(root);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Refused(404, 'The content folder does not exist.');
    }
    throw error;
  }
  for (const part of parts) {
    current = path.join(current, part);
    if (fs.lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Refused(400, 'Links are not followed.');
  }
  return current;
}
const readText = (file: string) => {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  if (!stat.isFile()) throw new Refused(400, 'Choose a file inside the content folder.');
  if (stat.size > MAX_BYTES) throw new Refused(413, 'This file is too large.');
  return fs.readFileSync(file, 'utf8');
};
/** Check and replace without a pause in between, so no other request can slip in. */
function replace(file: string, content: string, expected: string | null): { conflict: string | null } | undefined {
  const disk = readText(file);
  if (disk !== expected) return { conflict: disk };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = path.join(path.dirname(file), '.inkdive-' + randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temporary, content, { flag: 'wx', mode: disk === null ? 0o644 : fs.statSync(file).mode });
    fs.renameSync(temporary, file);
  } catch (error) { fs.rmSync(temporary, { force: true }); throw error; }
}
async function body(request: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) { if ((size += chunk.length) > MAX_BYTES) throw new Refused(413, 'This file is too large.'); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new Refused(400, 'This request is not readable.'); }
}
const isLocal = (address = '') => /^(?:::1|(?:::ffff:)?127\.\d+\.\d+\.\d+)$/.test(address);

/** Only pages of this dev server, on this computer, may read or change files. */
function guard(request: IncomingMessage, needsHeader: boolean, network: boolean) {
  const { headers } = request, site = headers['sec-fetch-site'];
  if (!network && !isLocal(request.socket.remoteAddress)) throw new Refused(403, 'Inkdive only accepts requests from this computer. See the "network" option.');
  if (site && site !== 'same-origin' && site !== 'none') throw new Refused(403, 'Requests from other sites are refused.');
  if (headers.origin) {
    let host = '';
    try { host = new URL(headers.origin).host; } catch { /* Refused below. */ }
    if (host !== headers.host) throw new Refused(403, 'Requests from other sites are refused.');
  }
  if (needsHeader && headers[HEADER] !== '1') throw new Refused(403, 'Requests from other sites are refused.');
}

/** Lets an editor with `sync` read and save files in `root` while the dev server runs. It adds nothing to the built site. */
export function inkdive({ root, url = DEFAULT_URL, network = false }: InkdivePluginOptions): Plugin {
  let folder = '';
  return {
    name: 'inkdive',
    apply: 'serve',
    // Astro loads a component from an .astro file by its path, which skips the preparation of its dependencies.
    config: () => ({ optimizeDeps: { include: prepared.map(name => 'inkdive > ' + name) } }),
    configResolved(config) { folder = path.resolve(config.root, root); },
    configureServer(server) {
      if (!fs.existsSync(folder)) server.config.logger.warn(`Inkdive: the content folder ${folder} does not exist.`);
      const open = new Set<ServerResponse>();
      const changed = (file: string) => {
        const relative = path.relative(folder, path.resolve(file)).split(path.sep).join('/');
        if (relative.startsWith('..') || !/\.mdx?$/i.test(relative)) return;
        for (const response of open) response.write('data: ' + JSON.stringify({ path: relative }) + '\n\n');
      };
      server.watcher.add(folder);
      for (const event of ['add', 'change', 'unlink'] as const) server.watcher.on(event, changed);
      server.httpServer?.on('close', () => {
        for (const response of open) response.end();
        open.clear();
      });

      server.middlewares.use(url, async (request, response, next) => {
        const send = (status: number, value: object) => {
          response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
          response.end(JSON.stringify(value));
        };
        try {
          const address = new URL(request.url || '/', 'http://localhost');
          const route = `${request.method} ${address.pathname}`;
          const query = address.searchParams;
          if (route === 'GET /file') {
            guard(request, true, network);
            const content = readText(locate(folder, query.get('path'), /\.mdx?$/i));
            return content === null ? send(404, { error: 'This file does not exist.' }) : send(200, { content });
          }
          if (route === 'PUT /file') {
            guard(request, true, network);
            const { path: file, content, expected } = await body(request);
            if (typeof content !== 'string' || !(expected === null || typeof expected === 'string')) {
              throw new Refused(400, 'This request is not readable.');
            }
            const result = replace(locate(folder, file, /\.mdx?$/i), content, expected);
            return result ? send(409, { content: result.conflict }) : send(200, {});
          }
          if (route === 'GET /image') {
            guard(request, false, network);
            const page = query.get('path') || '';
            const source = (query.get('src') || '').replace(/[?#].*$/, '');
            const relative = path.posix.join(path.posix.dirname(page), source);
            const file = locate(folder, relative, /\.(?:svg|png|jpe?g|gif|webp|avif)$/i);
            let stat: fs.Stats;
            try {
              stat = fs.statSync(file);
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Refused(404, 'This image does not exist.');
              throw error;
            }
            if (!stat.isFile()) throw new Refused(404, 'This image does not exist.');
            if (stat.size > MAX_IMAGE_BYTES) throw new Refused(413, 'This image is too large.');
            const headers = {
              'content-type': images[path.extname(file).toLowerCase()],
              'cache-control': 'no-cache',
              'x-content-type-options': 'nosniff',
              'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
            };
            const stream = fs.createReadStream(file);
            stream.on('open', () => {
              response.writeHead(200, headers);
              stream.pipe(response);
            });
            stream.on('error', error => {
              server.config.logger.error('Inkdive: ' + error.message);
              if (!response.headersSent) send(404, { error: 'This image does not exist.' });
              else response.destroy();
            });
            return;
          }
          if (route === 'GET /client.js') {
            // Vite skips a reload when a listener throws.
            response.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
            return void response.end(`import { createHotContext } from ${JSON.stringify(server.config.base + '@vite/client')};
export const skipReloads = skip => createHotContext(${JSON.stringify(url + '/client.js')}).on('vite:beforeFullReload', () => {
  if (skip()) throw new Error('Inkdive skipped a page reload, because the editor already shows this change.');
});
`);
          }
          if (route === 'GET /events') {
            guard(request, false, network);
            response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
            response.write(':\n\n');
            open.add(response);
            return void request.on('close', () => open.delete(response));
          }
          next();
        } catch (error) {
          if (error instanceof Refused) return send(error.status, { error: error.message });
          server.config.logger.error('Inkdive: ' + (error as Error).message);
          send(500, { error: 'The file could not be read or saved. The dev server log has the details.' });
        }
      });
    },
  };
}
export default inkdive;

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createServer } from 'vite';
import type { ViteDevServer } from 'vite';
import { inkdive } from './vite';

let server: ViteDevServer, project: string, docs: string, port: number;
beforeAll(async () => {
  project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'inkdive-'))); docs = path.join(project, 'docs');
  fs.mkdirSync(docs);
  server = await createServer({ root: project, configFile: false, logLevel: 'silent', server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { noDiscovery: true }, plugins: [inkdive({ root: 'docs' })] });
  await server.listen();
  port = (server.httpServer!.address() as { port: number }).port;
});
afterAll(async () => { await server.close(); fs.rmSync(project, { recursive: true }); });
beforeEach(() => {
  for (const name of fs.readdirSync(docs)) fs.rmSync(path.join(docs, name), { recursive: true });
  fs.mkdirSync(path.join(docs, 'guides'), { recursive: true });
  fs.writeFileSync(path.join(docs, 'index.mdx'), '# Home\n'); fs.writeFileSync(path.join(docs, '.env'), 'SECRET'); fs.writeFileSync(path.join(docs, 'config.json'), '{}');
  fs.writeFileSync(path.join(docs, 'guides/a.svg'), '<svg/>'); fs.writeFileSync(path.join(project, 'outside.mdx'), 'outside');
});
/** fetch() hides or rewrites some headers, so send exactly these. */
function call(method: string, address: string, body?: object, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; json: any }>((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, method, path: '/__inkdive' + address, headers: { 'x-inkdive': '1', ...headers } }, response => {
      let text = ''; response.on('data', chunk => { text += chunk; }).on('end', () => { let json; try { json = JSON.parse(text); } catch { json = text; } resolve({ status: response.statusCode!, headers: response.headers, json }); });
    });
    request.on('error', reject); request.end(body && JSON.stringify(body));
  });
}
const get = (file: string, headers?: Record<string, string>) => call('GET', '/file?path=' + encodeURIComponent(file), undefined, headers);
const put = (file: string, content: string, expected: string | null, headers?: Record<string, string>) => call('PUT', '/file', { path: file, content, expected }, headers);
const read = (file: string) => fs.readFileSync(path.join(docs, file), 'utf8');

it('reads and saves a file', async () => {
  expect(await get('index.mdx')).toMatchObject({ status: 200, json: { content: '# Home\n' } });
  expect((await put('index.mdx', '# New\n', '# Home\n')).status).toBe(200);
  expect(read('index.mdx')).toBe('# New\n');
  expect(fs.readdirSync(docs).filter(name => name.includes('.tmp'))).toEqual([]);
});
it('refuses to save over a version the editor has not seen', async () => {
  expect(await put('index.mdx', 'mine', 'old')).toMatchObject({ status: 409, json: { content: '# Home\n' } });
  expect(await put('gone.mdx', 'mine', 'old')).toMatchObject({ status: 409, json: { content: null } });
  expect(await put('index.mdx', 'mine', null)).toMatchObject({ status: 409 });
  expect(read('index.mdx')).toBe('# Home\n');
});
it('creates a file, with its folder', async () => {
  expect((await get('new/page.mdx')).status).toBe(404);
  expect((await put('new/page.mdx', 'x', null)).status).toBe(200);
  expect(read('new/page.mdx')).toBe('x');
});
describe('stays inside the content folder', () => {
  it.each(['../outside.mdx', 'guides/../../outside.mdx', '/etc/hosts.md', 'guides\\..\\..\\outside.mdx', './index.mdx', '.env', 'config.json', '.git/x.md', '', 'a\0.mdx', 'C:/x.mdx'])('refuses %j', async file => {
    expect((await get(file)).status).toBe(400);
    expect((await put(file, 'x', null)).status).toBe(400);
    expect(fs.readFileSync(path.join(project, 'outside.mdx'), 'utf8')).toBe('outside');
  });
  it('does not follow links', async () => {
    fs.symlinkSync(path.join(project, 'outside.mdx'), path.join(docs, 'link.mdx')); fs.symlinkSync(project, path.join(docs, 'up'));
    for (const file of ['link.mdx', 'up/outside.mdx']) { expect((await get(file)).status).toBe(400); expect((await put(file, 'x', 'outside')).status).toBe(400); }
    expect(fs.readFileSync(path.join(project, 'outside.mdx'), 'utf8')).toBe('outside');
  });
});
it('refuses requests that another site could make', async () => {
  const attempts: Record<string, string>[] = [{ 'x-inkdive': '' }, { origin: 'https://evil.example' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }];
  for (const headers of attempts) {
    expect((await put('index.mdx', 'x', '# Home\n', headers)).status).toBe(403);
    expect((await get('index.mdx', headers)).status).toBe(403);
  }
  // A rebound name reaches this computer, but Vite knows it is not this server's.
  expect((await get('index.mdx', { host: 'evil.example' })).status).toBe(403);
  expect((await call('GET', '/image?path=index.mdx&src=guides/a.svg', undefined, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  expect(read('index.mdx')).toBe('# Home\n');
  expect((await put('index.mdx', 'x', '# Home\n', { origin: 'http://127.0.0.1:' + port, 'sec-fetch-site': 'same-origin', host: '127.0.0.1:' + port })).status).toBe(200);
});
it('serves images next to a page, and nothing else', async () => {
  const image = await call('GET', '/image?path=guides/page.mdx&src=./a.svg');
  expect(image).toMatchObject({ status: 200, headers: { 'content-type': 'image/svg+xml', 'x-content-type-options': 'nosniff' } });
  expect(image.headers['content-security-policy']).toContain('sandbox');
  for (const src of ['../../outside.mdx', '../config.json', '../../../../etc/x.png']) expect((await call('GET', '/image?path=guides/page.mdx&src=' + encodeURIComponent(src))).status).toBe(400);
});
it('reports outside changes', async () => {
  const event = new Promise<string>((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/__inkdive/events' }, response => {
      response.on('data', chunk => { if (String(chunk).startsWith('data:')) { resolve(String(chunk)); response.destroy(); } });
      setTimeout(() => fs.writeFileSync(path.join(docs, 'index.mdx'), 'changed'), 200);
    }).on('error', reject);
  });
  expect(await event).toContain('"path":"index.mdx"');
});
it('reads, writes, and watches uppercase .MDX files', async () => {
  fs.writeFileSync(path.join(docs, 'README.MDX'), '# Upper\n');
  expect(await get('README.MDX')).toMatchObject({ status: 200, json: { content: '# Upper\n' } });
  let writing = false;
  let saved: Promise<{ status: number; headers: http.IncomingHttpHeaders; json: any }> | undefined;
  const event = new Promise<string>((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/__inkdive/events' }, response => {
      response.on('data', chunk => {
        if (writing && String(chunk).startsWith('data:')) {
          resolve(String(chunk));
          response.destroy();
        }
      });
      setTimeout(() => {
        writing = true;
        saved = put('README.MDX', '# Updated\n', '# Upper\n');
      }, 200);
    }).on('error', reject);
  });
  expect(await event).toContain('"path":"README.MDX"');
  expect((await saved)?.status).toBe(200);
  expect(read('README.MDX')).toBe('# Updated\n');
});
it('returns 404 when the configured root folder does not exist', async () => {
  const missingServer = await createServer({
    root: project,
    configFile: false,
    logLevel: 'silent',
    server: { host: '127.0.0.1', port: 0 },
    optimizeDeps: { noDiscovery: true },
    plugins: [inkdive({ root: 'missing-docs' })],
  });
  await missingServer.listen();
  const missingPort = (missingServer.httpServer!.address() as { port: number }).port;
  try {
    const result = await new Promise<{ status: number; json: any }>((resolve, reject) => {
      const request = http.request({ host: '127.0.0.1', port: missingPort, method: 'GET', path: '/__inkdive/file?path=index.mdx', headers: { 'x-inkdive': '1' } }, response => {
        let text = '';
        response.on('data', chunk => { text += chunk; }).on('end', () => resolve({ status: response.statusCode!, json: JSON.parse(text) }));
      });
      request.on('error', reject);
      request.end();
    });
    expect(result.status).toBe(404);
  } finally {
    await missingServer.close();
  }
});
it('refuses oversized text files, directory images, and oversized images', async () => {
  fs.writeFileSync(path.join(docs, 'huge.mdx'), 'a'.repeat(5_000_001));
  expect((await get('huge.mdx')).status).toBe(413);

  fs.mkdirSync(path.join(docs, 'guides/folder.png'));
  expect((await call('GET', '/image?path=guides/page.mdx&src=./folder.png')).status).toBe(404);

  fs.writeFileSync(path.join(docs, 'guides/huge.png'), Buffer.alloc(10_000_001));
  expect((await call('GET', '/image?path=guides/page.mdx&src=./huge.png')).status).toBe(413);

  // Server remains healthy afterward.
  expect((await get('index.mdx')).status).toBe(200);
});

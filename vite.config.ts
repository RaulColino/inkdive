import { defineConfig } from 'vite';
import type { Connect } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const editor = (file: string) => fileURLToPath(new URL('./packages/inkdive/src/' + file, import.meta.url));

// In the app, src-tauri/src/lib.rs serves draw.io. This does the same for the preview in a browser.
const types: Record<string, string> = { html: 'text/html', js: 'text/javascript', css: 'text/css', txt: 'text/plain; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', gif: 'image/gif' };
const drawio: Connect.NextHandleFunction = (request, response, next) => {
  const folder = path.resolve('src-tauri/drawio'), file = path.join(folder, decodeURIComponent(new URL(request.url!, 'http://localhost').pathname));
  if (!file.startsWith(folder + path.sep) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return next();
  response.setHeader('Content-Type', types[path.extname(file).slice(1)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(response);
};

export default defineConfig({
  plugins: [react(), {
    name: 'drawio',
    configureServer: server => { server.middlewares.use('/drawio', drawio); },
    configurePreviewServer: server => { server.middlewares.use('/drawio', drawio); },
  }],
  // The app is built from the source of the editor package, so it does not need to be built first.
  resolve: { alias: { 'inkdive/app': editor('app.ts'), 'inkdive/styles.css': editor('styles.css') } },
  clearScreen: false,
  server: { watch: { ignored: ['**/src-tauri/**'] }, port: 1420, strictPort: true, host: '127.0.0.1' },
  envPrefix: ['VITE_', 'TAURI_'],
  build: { target: 'safari15' },
});

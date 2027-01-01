// Builds dist/: one file per entry, type declarations, and the stylesheet.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = path.dirname(fileURLToPath(import.meta.url)), dist = path.join(root, 'dist');
const { dependencies, peerDependencies } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const external = [...Object.keys(dependencies), ...Object.keys(peerDependencies)].map(name => new RegExp('^' + name + '($|/)'));
await build({
  root, configFile: false, logLevel: 'warn', publicDir: false,
  build: {
    outDir: dist, emptyOutDir: true, minify: false, target: 'es2022',
    lib: { entry: { index: 'src/index.ts', engine: 'src/engine/index.ts', blocks: 'src/blocks/index.ts', vite: 'src/sync/vite.ts' }, formats: ['es'] },
    rollupOptions: { external: [/^node:/, ...external], output: { chunkFileNames: '[name].js' } },
  },
});
// Next.js and other server renderers need to know that the component runs in the browser.
const index = path.join(dist, 'index.js');
fs.writeFileSync(index, "'use client';\n" + fs.readFileSync(index, 'utf8'));
fs.copyFileSync(path.join(root, 'src/styles.css'), path.join(dist, 'styles.css'));

const tsc = path.join(path.dirname(fileURLToPath(import.meta.resolve('typescript/package.json'))), 'bin/tsc');
const { status } = spawnSync(process.execPath, [tsc, '-p', path.join(root, 'tsconfig.json')], { stdio: 'inherit' });
if (status) process.exit(status);
// Declarations keep imports as written. Add the file names that stricter resolution needs.
for (const name of fs.readdirSync(dist, { recursive: true }).map(String).filter(name => name.endsWith('.d.ts'))) {
  const file = path.join(dist, name);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/(from |import\()(['"])(\.[^'"]*)\2/g, (_, lead, quote, target) => {
    const folder = fs.existsSync(path.join(path.dirname(file), target, 'index.d.ts'));
    return lead + quote + target + (folder ? '/index.js' : '.js') + quote;
  }));
}
console.log('Built ' + path.relative(process.cwd(), dist));

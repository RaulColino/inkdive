import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function buildManifest({ version, tag, repo, asset, signature, notes = '', pubDate = new Date().toISOString() }) {
  const cleanSignature = String(signature || '').trim();
  if (!cleanSignature) throw new Error('Updater signature is empty.');
  if (!version || !tag || !repo || !asset) throw new Error('Missing required manifest fields.');
  const url = `https://github.com/${repo}/releases/download/${tag}/${asset}`;
  return {
    version,
    notes: String(notes || '').trim(),
    pub_date: pubDate,
    platforms: {
      'darwin-aarch64': { signature: cleanSignature, url },
      'darwin-x86_64': { signature: cleanSignature, url },
    },
  };
}

function readArgs(argv) {
  const values = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    if (!key?.startsWith('--') || i + 1 >= argv.length) {
      throw new Error(`Invalid argument: ${key}`);
    }
    values[key.slice(2)] = argv[i + 1];
  }
  return values;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = readArgs(process.argv.slice(2));
  const signature = fs.readFileSync(args.sig, 'utf8');
  const notes = args['notes-file'] ? fs.readFileSync(args['notes-file'], 'utf8') : args.notes || '';
  const manifest = buildManifest({
    version: args.version,
    tag: args.tag,
    repo: args.repo,
    asset: args.asset,
    signature,
    notes,
  });
  fs.writeFileSync(args.out, JSON.stringify(manifest, null, 2) + '\n');
}

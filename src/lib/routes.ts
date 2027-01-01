/** Page URLs, such as /docs/guides/start, that Fumadocs derives from file paths. */
const pageFile = /\.mdx?$/i;
const split = (path: string) => path.split('/').filter(Boolean);

function slugs(path: string): string[] {
  const parts = split(path.replace(pageFile, '')).filter(part => !/^\(.*\)$/.test(part));
  if (parts.at(-1) === 'index') parts.pop();
  return parts;
}
/** The open folder may be the content folder itself, or a project that contains one. */
function contentRoots(path: string): string[] {
  const folders = path.split('/').slice(0, -1);
  return ['', ...folders.flatMap((name, index) => name === 'docs' || name === 'content' ? [folders.slice(0, index + 1).join('/')] : [])];
}
const inside = (path: string, root: string) => !root || path.startsWith(root + '/');
const below = (path: string, root: string) => root ? path.slice(root.length + 1) : path;

/**
 * Plan updates for site links. The real base URL is set in project code, so only the conventional ones
 * ("/", "/docs", and the content folder's name) are rewritten. Anything less certain becomes a warning.
 */
export function createRoutes(paths: Iterable<string>, moved: (path: string) => string, warnings: string[]) {
  const urls = new Map<string, Array<{ page: string; root: string; base: string }>>();
  const movedTails: string[] = [];
  for (const page of paths) {
    if (!pageFile.test(page)) continue;
    for (const root of contentRoots(page)) {
      const tail = slugs(below(page, root));
      if (moved(page) !== page && tail.length) movedTails.push('/' + tail.join('/'));
      for (const base of new Set(['', 'docs', root.split('/').pop()!])) {
        const url = '/' + [base, ...tail].filter(Boolean).join('/');
        urls.set(url, [...urls.get(url) || [], { page, root, base }]);
      }
    }
  }
  /** `undefined` when no page has this URL, `null` when the link can stay as it is. */
  return (value: string, doc: string): string | null | undefined => {
    const suffixAt = value.search(/[?#]/);
    const path = suffixAt < 0 ? value : value.slice(0, suffixAt), suffix = suffixAt < 0 ? '' : value.slice(suffixAt);
    let url: string;
    try { url = '/' + split(decodeURIComponent(path)).join('/'); } catch { return undefined; }
    const matches = urls.get(url);
    if (!matches) {
      if (movedTails.some(tail => url.endsWith(tail))) warnings.push(doc + ': ' + value + ' may point to a moved page. Review it.');
      return undefined;
    }
    const match = matches.find(({ page }) => moved(page) !== page);
    if (!match) return null;
    if (matches.some(({ page }) => page !== match.page)) { warnings.push(doc + ': ' + value + ' matches more than one page. Review it.'); return null; }
    const target = moved(match.page);
    if (!pageFile.test(target) || !inside(target, match.root)) { warnings.push(doc + ': ' + value + ' points to a page that leaves the content folder. Review it.'); return null; }
    const next = '/' + [match.base, ...slugs(below(target, match.root))].filter(Boolean).map(encodeURIComponent).join('/');
    if (decodeURIComponent(next) === url) return null;
    return next + (path.length > 1 && path.endsWith('/') && next !== '/' ? '/' : '') + suffix;
  };
}

export function titleFromSource(source: string, fallback: string) {
  return source.match(/^title:\s*["']?(.+?)["']?\s*$/m)?.[1]
    ?? source.match(/^#\s+(.+)$/m)?.[1]
    ?? fallback.replace(/\.mdx?$/i, '').replace(/[-_]/g, ' ');
}

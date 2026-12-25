export { components, parse, serialize } from '../engine';
export const syntaxError = (error: unknown) => error instanceof Error ? error.message : String(error);

export function titleFromSource(source: string, fallback: string) {
  return source.match(/^title:\s*["']?(.+?)["']?\s*$/m)?.[1]
    ?? source.match(/^#\s+(.+)$/m)?.[1]
    ?? fallback.replace(/\.mdx?$/, '').replace(/[-_]/g, ' ');
}

import { expect, it } from 'vitest';
import { planMove } from './references';

it('repairs incoming links and outgoing assets when a page moves', () => {
  const files = [
    { path: 'index.mdx', content: '[Start](./guides/start.mdx#install)\n' },
    { path: 'guides/start.mdx', content: '![Diagram](./diagram.svg)\n\n[Other](../other.mdx)\n' },
    { path: 'other.mdx', content: '# Other\n' },
  ];
  const plan = planMove(files, 'guides/start.mdx', 'start.mdx', ['guides', 'guides/diagram.svg']);
  expect(plan.patches.find(p => p.path === 'index.mdx')?.content).toContain('./start.mdx#install');
  expect(plan.patches.find(p => p.path === 'guides/start.mdx')?.content).toContain('./guides/diagram.svg');
  expect(plan.patches.find(p => p.path === 'guides/start.mdx')?.content).toContain('other.mdx');
});
it('repairs JSX attributes and static imports, and reports dynamic paths', () => {
  const files = [
    { path: 'index.mdx', content: 'import Demo from "./Demo";\n\n<img src="./image.svg" />\n\n<Thing href={route} />\n' },
    { path: 'Demo.tsx', content: 'export default () => null;\n' },
  ];
  const modulePlan = planMove(files, 'Demo.tsx', 'Example.tsx');
  expect(modulePlan.patches[0].content).toContain('"./Example"');
  const imagePlan = planMove(files, 'image.svg', 'diagram.svg');
  expect(imagePlan.patches[0].content).toContain('src="./diagram.svg"');
  expect(imagePlan.warnings.some(w => w.includes('dynamic href'))).toBe(true);
});
it('updates metadata while keeping sibling order', () => {
  const files = [{ path: 'meta.json', content: '{"title":"Docs","pages":["index","guides","about"]}' }, { path: 'index.mdx', content:'# Index' }];
  const plan = planMove(files, 'guides', 'tutorials', ['guides']);
  expect(JSON.parse(plan.patches[0].content).pages).toEqual(['index', 'tutorials', 'about']);
});
it('moves a folder and preserves references inside it', () => {
  const files = [{path:'guides/a.mdx',content:'[B](./b.mdx)\n'}, {path:'guides/b.mdx',content:'# B\n'}, {path:'index.mdx',content:'[A](guides/a)\n'}];
  const plan = planMove(files, 'guides', 'tutorials', ['guides']);
  expect(plan.patches.find(p => p.path === 'index.mdx')?.content).toContain('tutorials/a');
  expect(plan.patches.some(p => p.path === 'guides/a.mdx')).toBe(false);
});
it('does not rewrite links inside code or external URLs', () => {
  const source = 'Inline \u0060[x](./a.mdx)\u0060 and [web](https://example.com/a).\n';
  expect(planMove([{path:'index.mdx',content:source},{path:'a.mdx',content:'# A'}], 'a.mdx', 'b.mdx').patches).toEqual([]);
});
const contentOf = (plan: ReturnType<typeof planMove>, path: string) => plan.patches.find(p => p.path === path)?.content;
it('repairs site links when the content folder is open', () => {
  const files = [
    { path: 'index.mdx', content: '[A](/docs/guides/start#install) [B](/guides/start) [C](/docs/guides)\n\n<Card href="/docs/guides/start/" />\n' },
    { path: 'guides/start.mdx', content: '# Start\n' }, { path: 'guides/index.mdx', content: '# Guides\n' },
  ];
  const plan = planMove(files, 'guides/start.mdx', 'guides/begin.mdx', ['guides']);
  expect(contentOf(plan, 'index.mdx')).toBe('[A](/docs/guides/begin#install) [B](/guides/begin) [C](/docs/guides)\n\n<Card href="/docs/guides/begin/" />\n');
  expect(contentOf(planMove(files, 'guides', 'learn', ['guides']), 'index.mdx')).toBe('[A](/docs/learn/start#install) [B](/learn/start) [C](/docs/learn)\n\n<Card href="/docs/learn/start/" />\n');
});
it('repairs site links when the whole project is open, ignoring route groups', () => {
  const files = [
    { path: 'content/docs/index.mdx', content: '[A](/docs/start)\n' }, { path: 'content/docs/(basics)/start.mdx', content: '[Home](/docs)\n' },
  ];
  expect(contentOf(planMove(files, 'content/docs/(basics)/start.mdx', 'content/docs/more/start.mdx'), 'content/docs/index.mdx')).toBe('[A](/docs/more/start)\n');
  expect(planMove(files, 'content/docs/(basics)/start.mdx', 'content/docs/(other)/start.mdx').patches).toEqual([]);
});
it('warns instead of guessing about site links it cannot be sure of', () => {
  const files = [{ path: 'index.mdx', content: '[A](/handbook/guides/start)\n' }, { path: 'guides/start.mdx', content: '# Start\n' }];
  const plan = planMove(files, 'guides/start.mdx', 'guides/begin.mdx', ['guides']);
  expect(plan.patches).toEqual([]);
  expect(plan.warnings).toEqual(['index.mdx: /handbook/guides/start may point to a moved page. Review it.']);
});
it('leaves unrelated site links alone, without warnings', () => {
  const files = [{ path: 'a.mdx', content: '[B](/docs/b) [Blog](/blog/post) [Home](/)\n' }, { path: 'b.mdx', content: '# B\n' }, { path: 'index.mdx', content: '# Home\n' }];
  expect(planMove(files, 'a.mdx', 'c.mdx')).toEqual({ patches: [], warnings: [] });
});
it('repairs links to files in the public folder', () => {
  const files = [{ path: 'content/docs/index.mdx', content: '![A](/images/a.png)\n' }];
  const plan = planMove(files, 'public/images/a.png', 'public/art/a b.png', ['public', 'public/images', 'public/images/a.png']);
  expect(plan.patches[0].content).toBe('![A](/art/a%20b.png)\n');
});
it('updates extracted folders and links in metadata', () => {
  const files = [{ path: 'meta.json', content: '{"pages":["index","...guides","[Start](/docs/guides/a)","..."]}' }, { path: 'guides/a.mdx', content: '# A\n' }];
  expect(JSON.parse(planMove(files, 'guides', 'learn', ['guides']).patches[0].content).pages).toEqual(['index', '...learn', '[Start](/docs/learn/a)', '...']);
});
it('rewrites only the real link destination when link text contains brackets or the target URL', () => {
  const files = [
    { path: 'index.mdx', content: '[![./guides/start.mdx](./img.png)](./guides/start.mdx)\n\n[see `[a](b)`](./guides/start.mdx)\n' },
    { path: 'guides/start.mdx', content: '# Start\n' },
    { path: 'img.png', content: '' },
  ];
  const plan = planMove(files, 'guides/start.mdx', 'guides/begin.mdx', ['guides']);
  expect(contentOf(plan, 'index.mdx')).toBe('[![./guides/start.mdx](./img.png)](./guides/begin.mdx)\n\n[see `[a](b)`](./guides/begin.mdx)\n');
});
it('rewrites angle-bracketed and backslash-escaped destinations', () => {
  const angle = [
    { path: 'index.mdx', content: '[Start](<./guides/start.mdx>)\n' },
    { path: 'guides/start.mdx', content: '# Start\n' },
  ];
  expect(contentOf(planMove(angle, 'guides/start.mdx', 'guides/begin.mdx', ['guides']), 'index.mdx')).toBe('[Start](<./guides/begin.mdx>)\n');

  const escaped = [
    { path: 'index.mdx', content: '[Start](./guides/a\\(1\\).mdx)\n' },
    { path: 'guides/a(1).mdx', content: '# A\n' },
  ];
  expect(contentOf(planMove(escaped, 'guides/a(1).mdx', 'guides/b(1).mdx', ['guides']), 'index.mdx')).toBe('[Start](./guides/b%281%29.mdx)\n');
});
it('repairs links to uppercase .MDX files', () => {
  const files = [
    { path: 'INDEX.MDX', content: '[Start](./guides/START.MDX)\n' },
    { path: 'guides/START.MDX', content: '# Start\n' },
  ];
  const plan = planMove(files, 'guides/START.MDX', 'guides/BEGIN.MDX', ['guides']);
  expect(contentOf(plan, 'INDEX.MDX')).toBe('[Start](./guides/BEGIN.MDX)\n');
});

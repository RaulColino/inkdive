import { Node, mergeAttributes } from '@tiptap/core';
import type { AnyExtension, Attribute as NodeAttribute } from '@tiptap/core';
import { Selection } from '@tiptap/pm/state';
import { StarterKit } from '@tiptap/starter-kit';
import { Code } from '@tiptap/extension-code';
import { CodeBlock } from '@tiptap/extension-code-block';
import { Heading } from '@tiptap/extension-heading';
import { Image } from '@tiptap/extension-image';
import { Link } from '@tiptap/extension-link';
import { BulletList, ListItem, OrderedList, TaskItem, TaskList } from '@tiptap/extension-list';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { hasLine } from './components';
import type { Specs } from './components';

/** An attribute that survives copy and paste, which passes through HTML. */
function stored(name: string, fallback: unknown): Partial<NodeAttribute> {
  const key = 'data-mdx-' + name;
  return {
    default: fallback,
    parseHTML: element => { try { return JSON.parse(element.getAttribute(key) ?? ''); } catch { return fallback; } },
    renderHTML: attributes => JSON.stringify(attributes[name]) === JSON.stringify(fallback) ? {} : { [key]: JSON.stringify(attributes[name]) },
  };
}
const spread = { spread: stored('spread', false) };
const align = {
  align: {
    default: null,
    parseHTML: (element: HTMLElement) => element.style.textAlign || null,
    renderHTML: ({ align }: Record<string, unknown>) => align ? { style: 'text-align:' + align } : {},
  },
};

/** Source blocks: `frontmatter`, imports, expressions, unknown components, and everything else without a visual form. */
export const sourceBlocks = ['frontmatter', 'mdxjsEsm', 'mdxFlowExpression', 'mdxJsxFlowElement', 'verbatim'];
const source = (name: string, inline: boolean) => Node.create({
  name, group: inline ? 'inline' : 'block', inline, atom: true, selectable: true, draggable: false,
  addAttributes: () => ({ value: stored('value', '') }),
  parseHTML: () => [{ tag: (inline ? 'code' : 'pre') + `[data-mdx-source="${name}"]`, priority: 70 }],
  renderHTML: ({ node, HTMLAttributes }) => [inline ? 'code' : 'pre', mergeAttributes(HTMLAttributes, { 'data-mdx-source': name }), String(node.attrs.value)],
  renderText: ({ node }) => String(node.attrs.value),
});

/** A draw.io diagram, stored as XML in a ```drawio code block. */
const Diagram = Node.create({
  name: 'drawio', group: 'block', atom: true, selectable: true, draggable: false,
  addAttributes: () => ({ value: stored('value', ''), meta: stored('meta', null) }),
  parseHTML: () => [{ tag: 'pre[data-mdx-drawio]', priority: 70 }],
  renderHTML: ({ node, HTMLAttributes }) => ['pre', mergeAttributes(HTMLAttributes, { 'data-mdx-drawio': '' }), String(node.attrs.value)],
  renderText: ({ node }) => String(node.attrs.value),
});

const InlineRegion = Node.create({
  name: 'mdxInlineRegion', content: 'text*', marks: '', selectable: false, defining: true, isolating: true,
  parseHTML: () => [{ tag: 'div[data-mdx-region-inline]' }],
  renderHTML: () => ['div', { 'data-mdx-region-inline': '' }, 0],
  addKeyboardShortcuts() {
    return {
      // A title is one line, so Enter continues in the text below it.
      Enter: ({ editor }) => {
        const { state, view } = editor, { $from } = state.selection;
        if ($from.parent.type !== this.type) return false;
        const next = Selection.findFrom(state.doc.resolve($from.after()), 1, true);
        if (next) view.dispatch(state.tr.setSelection(next).scrollIntoView());
        return true;
      },
    };
  },
});
const BlockRegion = Node.create({
  name: 'mdxBlockRegion', content: 'block+', selectable: false, defining: true, isolating: true,
  parseHTML: () => [{ tag: 'div[data-mdx-region-block]' }],
  renderHTML: () => ['div', { 'data-mdx-region-block': '' }, 0],
});
const componentNodes = (specs: Specs, childNames = new Set([...specs.values()].map(spec => spec.child))) => [...specs.values()].map(spec => Node.create({
  name: spec.name,
  group: childNames.has(spec.name) ? undefined : 'block',
  content: spec.child ? spec.child + '+' : hasLine(specs, spec) ? 'mdxInlineRegion mdxBlockRegion' : 'mdxBlockRegion',
  defining: true,
  addAttributes: () => ({
    attributes: stored('attributes', []),
    // How the source was laid out: 'block', 'inline' (<Tab>text</Tab>), or 'attribute' (the body is an attribute).
    form: stored('form', 'block'),
    // Children stand on consecutive lines, without blank lines between them.
    tight: stored('tight', true),
  }),
  parseHTML: () => [{ tag: `div[data-mdx-component="${spec.name}"]` }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-mdx-component': spec.name }), 0],
}));

export function editorExtensions(specs: Specs): AnyExtension[] {
  return [
    // Markdown has no underline. The other disabled parts are replaced below.
    StarterKit.configure({ underline: false, code: false, codeBlock: false, heading: false, link: false, bulletList: false, orderedList: false, listItem: false }),
    Heading,
    // Code may also be bold or linked, as in [`name`](./page).
    Code.extend({ excludes: '' }),
    CodeBlock.extend({ addAttributes() { return { ...this.parent?.(), meta: stored('meta', null) }; } }),
    Link.extend({
      inclusive: false,
      addAttributes: () => ({
        href: { default: null, parseHTML: element => element.getAttribute('href') },
        title: { default: null },
        // Set for bare URLs, which are written back without [text](url).
        bare: stored('bare', false),
      }),
    }).configure({ openOnClick: false }),
    Image.configure({ inline: true, allowBase64: true }),
    BulletList.extend({ addAttributes() { return { ...this.parent?.(), ...spread }; } }),
    OrderedList.extend({ addAttributes() { return { ...this.parent?.(), ...spread }; } }),
    ListItem.extend({ addAttributes() { return { ...this.parent?.(), ...spread }; } }),
    TaskList.extend({ addAttributes() { return { ...this.parent?.(), ...spread }; } }),
    TaskItem.extend({ addAttributes() { return { ...this.parent?.(), ...spread }; } }).configure({ nested: true }),
    Table.configure({ resizable: false }),
    TableRow,
    TableHeader.extend({ addAttributes() { return { ...this.parent?.(), ...align }; } }),
    TableCell.extend({ addAttributes() { return { ...this.parent?.(), ...align }; } }),
    ...sourceBlocks.map(name => source(name, false)),
    source('inlineSource', true),
    Diagram,
    InlineRegion,
    BlockRegion,
    ...componentNodes(specs),
  ];
}

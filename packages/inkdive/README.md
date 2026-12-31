# inkdive

A visual editor for MDX that you can add to your own React or Astro site. People edit a page, not markup, and everything they don’t touch is written back byte for byte.

- Headings, lists, checklists, tables, code, images, quotes, and Callout, Cards, and Tabs components
- draw.io diagrams, stored in the page
- Your own components, described in a few lines
- A dev server plugin that saves edits straight to your files
- Light and dark themes, and styles that stay out of your site’s way

It is an early version. Keep your content in git.

## Install

```sh
npm install inkdive
```

It works with React 18 and 19.

## React

```tsx
import { InkdiveEditor } from 'inkdive';
import 'inkdive/styles.css';

export function PageEditor({ source, save }) {
  return <InkdiveEditor defaultValue={source} onSave={save} />;
}
```

`onSave` receives the full MDX after a pause in typing, and on ⌘S or Ctrl+S. Return a promise and the editor shows whether it saved; if it rejects, the text is kept and people can try again.

## Astro

Add React with `npx astro add react`, then make a component:

```tsx
// src/components/Editor.tsx
import { InkdiveEditor } from 'inkdive';
import 'inkdive/styles.css';

export default function Editor({ path }: { path: string }) {
  return <InkdiveEditor sync={{ path }} />;
}
```

```astro
---
// src/pages/edit.astro
import Editor from '../components/Editor';
---
<Editor client:only="react" path="index.mdx" />
```

The component is needed because an `.astro` file cannot pass functions, such as `onSave`, to the browser. The editor is a large download, about 330 KB compressed, so use it on an editing page and not on every page.

## Save to your files during development

Add the plugin, with the folder that holds your content:

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import { inkdive } from 'inkdive/vite';

export default defineConfig({
  integrations: [react()],
  vite: { plugins: [inkdive({ root: 'src/content/docs' })] },
});
```

In a plain Vite project, put `inkdive({ root: 'content' })` in `plugins` of `vite.config.js`.

Then `sync={{ path: 'guides/start.mdx' }}` edits that file. Changes from git or your code editor appear in the open page. If you both changed the file, the editor asks which version to keep.

The plugin only runs in the dev server, and adds nothing to the built site. It only opens `.md` and `.mdx` files inside `root`, does not follow links, and refuses requests from other sites and other devices.

| Option | Default | |
| --- | --- | --- |
| `root` | | Content folder, relative to the project |
| `url` | `/__inkdive` | Address of the plugin. Set the same `url` in `sync` |
| `network` | `false` | Also accept other devices when you use `--host`. They can then change your files |

## Save from a published site

A published site has no plugin, so use `onSave` to send the text to your own server:

```tsx
<InkdiveEditor
  defaultValue={source}
  onSave={async source => {
    const response = await fetch('/api/pages/start', { method: 'PUT', body: source });
    if (!response.ok) throw new Error('The server did not accept the page.');
  }}
/>
```

Your server must check who is signed in. MDX can contain code that runs when the site is built, so only accept it from people you trust.

## Your own components

Components without a description stay in the page as source. Describe one to edit it visually:

```tsx
import type { ComponentSpec } from 'inkdive';

const components: ComponentSpec[] = [
  { name: 'Accordion', title: 'title', body: true, template: '<Accordion title="Question">\n  Answer.\n</Accordion>' },
  { name: 'Steps', child: 'Step', template: '<Steps>\n  <Step>First.</Step>\n</Steps>' },
  { name: 'Step', body: true },
];

<InkdiveEditor components={components} />
```

| Field | |
| --- | --- |
| `name` | Name used in MDX |
| `title` | Attribute edited as a one-line title |
| `body` | The component holds free content |
| `bodyAttribute` | Attribute shown as the body when there are no children |
| `child` | The only component allowed inside |
| `labels` | Attribute that lists the children’s labels, like `items` in Tabs |
| `template` | MDX to insert from the menus |

Other attributes are kept as they are.

## Images

To insert an image, people give its address and a description, which are saved as `![description](address)`. Screen readers read the description to people who cannot see the image. It is optional.

## Diagrams

Diagrams made with [draw.io](https://www.drawio.com) are code blocks with the language `drawio` that hold the drawing as text. The draw.io extension for VS Code uses the same format. To show and edit them:

```tsx
<InkdiveEditor drawio />
```

This loads draw.io from its own site, `embed.diagrams.net`, in a frame. The drawing is passed to that page in the browser. To avoid the outside site, host the `src/main/webapp` folder of a [draw.io release](https://github.com/jgraph/drawio) and give its address:

```tsx
<InkdiveEditor drawio="/drawio/index.html" />
```

If your site has a content security policy, allow the address in `frame-src`, and `data:` in `img-src`. Options in the address are kept, such as `?lang=es` for draw.io in Spanish.

Without the `drawio` prop, nothing is loaded and diagrams stay in the page as they are. Your published pages need their own way to show these blocks.

## Another language

The editor is in English, and Spanish is included:

```tsx
// src/components/Editor.tsx
import { InkdiveEditor, labelsEs } from 'inkdive';
import 'inkdive/styles.css';

export default function Editor({ path }: { path: string }) {
  return <InkdiveEditor sync={{ path }} labels={labelsEs} drawio="https://embed.diagrams.net/?lang=es" />;
}
```

In Astro, set `labels` in this component and not in the `.astro` file, because some of the texts are functions. draw.io has its own texts, so its language is part of its address.

Texts that you leave out are in English, so you can also change only a few:

```tsx
<InkdiveEditor labels={{ saved: 'Published', imageNotFound: path => `There is no image at ${path}.` }} />
```

To add a language, translate `defaultLabels` into an object with the type `EditorLabels`. TypeScript then tells you if a text is missing.

The names of components, and the text they start with, come from their descriptions. To translate that text in a built-in component, describe it again in `components` with your own `template`. Messages from the MDX parser and the dev server are in English.

## Props

| Prop | |
| --- | --- |
| `defaultValue` | MDX to start with |
| `value` | MDX to show, for a controlled editor |
| `onChange` | Called with the full MDX after every edit |
| `onSave` | Called after a pause in typing, and on ⌘S or Ctrl+S |
| `sync` | `{ path, url }` of a file to edit through the dev server |
| `saveDelay` | Milliseconds without typing before saving. Default: 700 |
| `components` | Your own components. Read once |
| `resolveImage` | Turns an image path from the MDX into an address the browser can load |
| `drawio` | Shows and edits diagrams. `true`, or the address of your own copy of draw.io |
| `theme` | `auto`, `light`, or `dark`. `auto` follows the system, not your site’s own switch |
| `handles` | `{ hover, options, focused }`: where the handle for moving blocks appears |
| `labels` | Texts of the editor, such as `labelsEs` for Spanish. Those you leave out are in English |
| `className`, `style` | For the outer element |

## Styles

The editor uses your site’s font. Change any of its variables:

```css
.inkdive {
  --ink-bg: transparent;
  --ink-heading-font: inherit;
  --ink-width: 720px;
  --ink-min-height: 500px;
}
```

If your theme rules load first, write `.inkdive.inkdive` to win. All variables are at the top of `inkdive/styles.css`.

## Without the interface

`inkdive/engine` reads and writes MDX, in the browser or in Node:

```ts
import { parse, serialize } from 'inkdive/engine';

const { doc, snapshot } = parse(source); // doc is TipTap JSON
serialize(doc, snapshot) === source;
```

Use `createEngine(components)` to include your own components.

## License

[MIT](LICENSE)

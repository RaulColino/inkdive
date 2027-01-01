# inkdive

A visual editor for MDX that you can add to your own React or Astro site. People edit a page, not markup, and everything they don’t touch is written back byte for byte.

- Headings, lists, checklists, tables, code, images, quotes, and Callout, Cards, and Tabs components
- Images that people choose, paste, or drop, uploaded to your own server
- A description for every image and diagram, for people who cannot see it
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

An image is saved as `![description](path)`. Screen readers read the description to people who cannot see the image.

To insert an image, people give its address and a description. To let them add image files too, say how your site stores one:

```tsx
<InkdiveEditor
  defaultValue={source}
  uploadImage={async file => {
    const response = await fetch('/api/images', { method: 'POST', body: file });
    if (!response.ok) throw new Error('The server did not accept the image.');
    return (await response.json()).path; // Such as images/42.png
  }}
  resolveImage={path => '/api/' + path}
/>
```

`uploadImage` receives a file and returns the path to write in the MDX. `resolveImage` turns that path into an address the browser can load. With `uploadImage`:

- The image button in the toolbar asks for files instead of an address.
- Images that are pasted or dropped are uploaded too. A paste is an image when the clipboard holds image files and no formatted text, so cells copied from a spreadsheet stay text.
- Each image gets a line of its own: the empty line with the caret, or else the line below the block with the caret. A dropped image goes above or below the block under the pointer. A table cell has no lines, so an image for a cell goes below the table.
- A placeholder keeps the place of an image while it uploads, and people can go on typing below it. The placeholder is not part of the MDX, so `onChange` and `onSave` never receive it.
- Several images can upload at once. They keep their order.
- If the promise rejects, the placeholder goes away and the editor shows the message of the error.
- If the place of an image is deleted before the image arrives, or the page is replaced by other text, the image is left out and the editor says so.

An uploaded image has no description yet. It is saved as `![](images/42.png)` until someone [describes it](#descriptions).

`onUploadsChange` tells you how many images are still uploading. Wait for zero before you publish a page or take the editor away:

```tsx
const latest = useRef(source), uploads = useRef({ pending: 0, done: () => {} });

<InkdiveEditor
  defaultValue={source}
  uploadImage={uploadImage}
  onChange={text => { latest.current = text; }}
  onUploadsChange={pending => {
    uploads.current.pending = pending;
    if (!pending) uploads.current.done();
  }}
/>

async function publish() {
  if (uploads.current.pending) await new Promise<void>(done => { uploads.current.done = done; });
  await send(latest.current); // The text with every image
}
```

`onChange` receives the MDX with an image before that image stops counting. `onSave` follows after its usual pause, so publish the text from `onChange`. Keep that text in a ref, because a function that waits still has the state from before the wait.

### Descriptions

Every image has a field below it with its description. That goes for an image that was uploaded, inserted by its address, or already in the page, also inside a list, a quote, a table, or a component.

- What people type goes to the page at once. `onChange` has it before the field loses the keyboard, so a page that is published right after a click has the description.
- An image without a description says so in the field, next to a warning sign: “Describe this image for people who cannot see it.” The editor does not refuse such a page. That is up to your site.
- Enter leaves the field and puts the caret on an empty line below the image. When text follows the image in the same paragraph, the caret goes in front of that text. Tab and Shift+Tab reach the field like any other field.
- Undo and redo in the field are those of the page, and a burst of typing is one step.
- A description is one line. A line break that is pasted becomes a space, and the spaces around the text go when the field loses the keyboard.
- Characters that mean something in Markdown come back as they were typed. `a ] b` is saved as `![a \] b](path)`.
- When an uploaded image arrives, the keyboard stays where it is.

To find the images without a description before you publish, read the page with `inkdive/engine`:

```ts
import { parse } from 'inkdive/engine';

const imagesIn = node => node.type === 'image' ? [node] : (node.content ?? []).flatMap(imagesIn);
const undescribed = imagesIn(parse(page).doc).filter(image => !image.attrs.alt?.trim());
```

This does not find an image inside a block that the editor keeps as source, such as a component that it does not know.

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

### Descriptions of diagrams

A diagram has the same field below it as an image. Its description is saved as `alt` on the first line of the diagram, after the word `drawio`:

````md
```drawio alt="The tables and their keys" width=640
<mxfile>…</mxfile>
```
````

- A diagram can do without a description, so an empty field has a hint and no warning sign. In the editor, the picture of a diagram without a description has the words of the drawing as its text.
- A description of one word is written without quotes, as `alt=Overview`. Whatever shows your pages must read both forms.
- The description ends at the next straight quote, so it cannot hold one. A straight quote that people type or paste is written as a curly one: `"Save"` becomes `“Save”`. A line break becomes a space.
- An emptied field removes `alt` from the line. Other settings on the line are kept.
- Describing a diagram keeps its [picture](#pictures-of-diagrams). Only a change of the drawing removes `png=…`.

### Pictures of diagrams

A site or an app that cannot run draw.io can show a picture of each diagram. `drawDiagram` draws one in the browser, with the same copy of draw.io:

```ts
import { drawDiagram } from 'inkdive';

const png = await drawDiagram(xml, '/drawio/index.html'); // A Blob of type image/png
```

The picture has light colors on a white background, and twice as many pixels as the drawing is wide and high, for sharp screens. Without an address, draw.io's own site draws it. The promise rejects with a `DrawingError` when the diagram is empty, when draw.io cannot read it, and when draw.io does not start or answer. Its message is in English. For [another language](#another-language), use its `reason`.

draw.io runs in a frame that is out of sight, and that closes a minute after its last picture. `closeDrawio()` closes it at once, or as soon as it has drawn the pictures that are waiting.

A diagram names its picture on its first line, after the word `drawio`:

````md
```drawio png=images/42.png width=640
<mxfile>…</mxfile>
```
````

`inkdive/engine` finds the diagrams of a page and writes that setting, in the browser or in Node:

```ts
import { drawDiagram } from 'inkdive';
import { diagrams, withDiagramPng } from 'inkdive/engine';

/** `latest` returns the text of the last onChange. */
async function withPictures(latest: () => string) {
  const paths = new Map<string, string>();
  for (const { xml, png } of diagrams(latest())) {
    if (png || paths.has(xml)) continue;
    const picture = await drawDiagram(xml, '/drawio/index.html');
    paths.set(xml, await uploadImage(new File([picture], 'diagram.png', { type: picture.type })));
  }
  // People may have typed meanwhile, so the paths go into the newest text.
  let page = latest();
  diagrams(page).forEach(({ xml, png }, index) => {
    const path = paths.get(xml);
    if (!png && path) page = withDiagramPng(page, index, path);
  });
  return page;
}
```

- `diagrams(page)` lists the diagrams in the order of the page, also those inside lists, quotes, and components. Each one is `{ xml, meta, png }`: the drawing, the rest of its first line, and the path of its picture. `png` is missing when there is no picture.
- `withDiagramPng(page, index, path)` returns the page with `png=path` on the first line of that diagram. Other settings on the line are kept, such as `width=640`, and every other block is written back byte for byte. Without a path, the setting is removed.
- When people change a drawing in the editor, the editor removes `png=…` from it, because the picture no longer shows the drawing. So a diagram without `png` needs a picture. Undo brings back the drawing together with its picture.
- When someone changes a drawing by hand in the editor's source view, the editor removes `png=…` once they go back to the page, and `onChange` receives that text. While the source view is open, the text is as they typed it. So a page that is published from the source view can still name the old picture.
- If you change a drawing in the MDX yourself, outside the editor, remove `png=…` too.

The editor does not notice text that you change yourself. Pass the result of `withPictures` back as `value` right away, or the next edit is saved without the pictures. A new `value` replaces the page and starts a new undo history, so do this when no image is uploading.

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

The names of components, and the text they start with, come from their descriptions. To translate that text in a built-in component, describe it again in `components` with your own `template`. Messages from the MDX parser and the dev server are in English. The editor shows the message of an error from your own `uploadImage` or `onSave` as it is, so write those in your language.

`drawDiagram` runs outside the editor and does not know its language. The `DrawingError` that it rejects with has an English message, and a `reason` that names the text with the same meaning in any set of labels:

```ts
import { drawDiagram, DrawingError, labelsEs } from 'inkdive';

try {
  await drawDiagram(xml, '/drawio/index.html');
} catch (error) {
  show(error instanceof DrawingError ? labelsEs[error.reason] : String(error));
}
```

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
| `uploadImage` | Stores an image file and returns the path to write in the MDX. With it, people can choose, paste, and drop images |
| `onUploadsChange` | Called with the number of images that are still uploading, whenever it changes |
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

## Published content for native apps

`inkdive/blocks` turns the engine's document into portable blocks for native apps:

```ts
import { parse } from 'inkdive/engine';
import { toBlocks } from 'inkdive/blocks';

const result = toBlocks(parse(source).doc);
if (result.ok) await publish(result.blocks);
else showProblems(result.problems);
```

A failed conversion returns every detected problem, with a code and a JSON Pointer into the parsed document, and no partial body. Syntax errors come from `parse` before conversion. Images retain their sources and links retain their targets; your app supplies image resolution, navigation, and publishing policy. Leading front matter stays outside the body. Unsupported source, computed component properties, and diagrams without a PNG are refused.

The converter runs in Node or a browser without the editor UI. It has depth and size limits; see the [version 1 block contract](contract/blocks/v1/README.md) for options, producer types, supported properties, and the shared fixtures. The [Flutter package](../inkdive_flutter/README.md) decodes these blocks and displays them with native widgets, with host-controlled images and navigation.

## Without the interface

`inkdive/engine` reads and writes MDX, in the browser or in Node:

```ts
import { parse, serialize } from 'inkdive/engine';

const { doc, snapshot } = parse(source); // doc is TipTap JSON
serialize(doc, snapshot) === source;
```

Use `createEngine(components)` to include your own components. `diagrams` and `withDiagramPng` are described under [Pictures of diagrams](#pictures-of-diagrams).

## License

[MIT](LICENSE)

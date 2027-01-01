# Inkdive

A visual editor for [Fumadocs](https://fumadocs.dev) MDX files, for Mac. Write in a clean document view and keep your source exactly as it was everywhere you didn’t edit.

![Inkdive on macOS, with the project's pages in the sidebar and a page open in the visual editor](docs/screenshot.png)

## Install

**[Download Inkdive.dmg](../../releases/latest/download/Inkdive.dmg)** for Apple Silicon and Intel, on macOS 12 or later.

1. Open the DMG and drag **Inkdive** to **Applications**.
2. Open Inkdive. macOS blocks it the first time because this build is not notarized by Apple. Click **Done**, then go to **System Settings → Privacy & Security** and click **Open Anyway** next to Inkdive. You only do this once.

Inkdive is an early version. Keep your docs in git, or make a copy, before editing them.

## What it does

- **Visual and source editing.** Headings, lists, tables, code, images, and the Fumadocs Callout, Cards, and Tabs components. Anything else, such as your own components and footnotes, is kept as source.
- **Diagrams.** See and edit draw.io diagrams that are stored in the page itself. The editor is included and works offline.
- **PDF download.** Export the current page with formatted text, images, tables, and diagrams, in the editor's light theme. Choose **Download PDF** in the page toolbar or page options, then choose where to save it.
- **Your source is preserved.** Editing one block leaves the rest of the file byte for byte the same.
- **Moves repair links.** Rename or move a page and Inkdive updates links, images, imports, and `meta.json`, after showing you which files will change.
- **Local and safe.** Your files stay on your Mac. Changes made by git or another editor are detected before Inkdive saves over them.

## Use the editor in your own site

The same editor is available as a package for React and Astro sites:

~~~tsx
import { InkdiveEditor } from 'inkdive';
import 'inkdive/styles.css';

<InkdiveEditor defaultValue={source} onSave={save} />
~~~

It can also save straight to your files while you develop. See the [package guide](packages/inkdive/README.md). The [block contract and shared fixtures](packages/inkdive/contract/blocks/v1/README.md) define the published content shown by the [native Flutter reader](packages/inkdive_flutter/README.md).

## Edit a project

The first launch opens a writable copy of the bundled samples. **Open folder** chooses a local documentation folder. Inkdive remembers the last project.

- Use the sidebar to create, rename, move, or delete files and folders. Missing parent folders are created for you.
- Click **Editing** to switch between visual editing and MDX source.
- Select text to show the formatting toolbar beside it.
- Press **/** on an empty paragraph, or use the bottom toolbar, to insert a block.
- Click a block to reveal its six-dot drag handle. Drag to reorder, or click it for **Move up** and **Move down**.
- Pages autosave after a short pause. The status beside the filename reports saves, errors, conflicts, and pages deleted on disk.

Open **Editor settings** using the sliders button in the sidebar footer, **Workspace options → Editor settings**, or **⌘,**. Under **Block handles**, choose any combination of:

- **Show handle on hover** — fade in beside the block under the pointer, and fade out when the pointer leaves.
- **Show handle in options toolbar** — in the floating formatting toolbar when text is selected.
- **Show handle on click or focus** — reveal the active block’s handle, then fade out when the pointer moves away. Returning to that active block reveals it again.

Hover and click/focus are mutually exclusive: selecting one turns the other off. The toolbar handle is independent. The default is click/focus plus toolbar handles. Preferences save automatically and survive relaunch, and the final enabled placement cannot be unchecked. The same six-dot icon is used everywhere; toolbar dragging moves the selected block range together.

Visual editing supports headings, paragraphs, formatting, lists, checklists, tables, code blocks, images, quotes, dividers, Fumadocs Callout, Cards/Card, and Tabs/Tab. Custom JSX, expressions, imports, and footnotes remain available in source. Custom project components are preserved; their JavaScript is never executed by the editor.

The MDX engine retains untouched source using parse-time snapshots. Editing one block does not intentionally reformat the rest of the document. Syntax errors keep the entered source and are shown in the source view.

## Diagrams

Press **/** and choose **Diagram** to draw one with [draw.io](https://www.drawio.com). Double-click a diagram to change it. Every change goes to the page while you draw, and **Undo** on the page takes it back.

The page keeps the drawing as text, in a code block:

~~~md
```drawio
<mxfile>…</mxfile>
```
~~~

The draw.io extension for VS Code uses the same format for diagrams in Markdown. Use `drawio width=640` on the opening code fence to set the width of the picture. A diagram with several pages shows its first page.

- Your published site needs its own way to show these blocks. Without one, it shows the text.
- Exported `.drawio.svg` files work as ordinary images, which every site can show. Inkdive shows them but does not edit them.
- Inside Inkdive, draw.io runs apart from the app. It cannot reach your files or the internet, so images from the web do not appear in diagrams.

## File moves and recovery

Renames and moves show a review step before applying changes. Inkdive repairs:

- relative Markdown links and images, and literal JSX `href`, `src`, and `poster` attributes
- site links such as `/docs/guides/start`, when the base URL is `/`, `/docs`, or the content folder’s name
- links to files in `public/`
- relative module imports
- page and folder entries in `meta.json`, keeping their order

Links with another base URL that may point to a moved page, dynamic expressions, and unresolved relative paths are listed for manual review. Links inside `.tsx` components, package imports, and project aliases are not rewritten. Symlinks are excluded from file operations.

Writes check the expected file contents and replace files through a temporary file. When a file changes on disk:

- **You have no unsaved edits:** Inkdive loads the new version. Undo does not go back past it.
- **You have unsaved edits:** Inkdive asks whether to **Use disk version** or **Keep my edits**.
- **The file was deleted or moved:** the page stays open so you can **Save it again** or **Discard edits**.

Unsaved edits are kept as drafts and reopened the next time you open the project.

Moves use a recovery journal. Deletes move items into `.inkdive-trash` inside the project, so add that folder to your `.gitignore`. Use **Undo** or **Workspace options → Restore last deletion** to restore the most recent deletion. Recovery data is not automatically purged.

## Shortcuts

| Action | Shortcut |
| --- | --- |
| Search pages | ⌘K |
| Editor settings | ⌘, |
| New page | ⌘N |
| New folder | ⇧⌘N |
| Save | ⌘S |
| Toggle sidebar | ⌘\ |
| Bold / italic | ⌘B / ⌘I |
| Move current block up/down | ⌥⌘↑ / ⌥⌘↓ |
| Insert a block | / on an empty paragraph |

## Develop

You need Node.js 22.22 or 24.15 and later, [rustup](https://rustup.rs), and the Xcode Command Line Tools. The Rust version is pinned in `rust-toolchain.toml`.

~~~sh
npm ci
npm run desktop   # download draw.io the first time, and run the app with live reload
npm run dmg       # build a DMG for this Mac
npm run build:package   # build the package for websites
~~~

Run the checks:

~~~sh
npm test
npm run build     # also downloads draw.io, which the next step needs
cd src-tauri && cargo test --lib
~~~

| Path | Contents |
| --- | --- |
| `src/App.tsx` | The open folder, menus, shortcuts, and layout |
| `src/lib/use-documents.ts` | Open pages: saving, conflicts, and recovery drafts |
| `src/lib/documents.ts` | The rules behind them: what a page becomes after each event |
| `src/lib/use-file-dialog.ts` | Creating, moving, and deleting files |
| `src/components/` | File tree, dialogs, search, and settings |
| `packages/inkdive/` | The editor package, used by the app and by websites |
| `packages/inkdive/src/engine/` | MDX engine: editor nodes, parsing, and writing source back |
| `packages/inkdive/src/editor/` | Editor controls, component views, and moving blocks |
| `packages/inkdive/src/drawio/` | Diagrams: pictures, the draw.io window, and its messages |
| `packages/inkdive/src/sync/` | Dev server plugin that saves to files |
| `src/lib/references.ts`, `src/lib/routes.ts` | Link analysis and move plans |
| `src/lib/drafts.ts` | Recovery drafts |
| `src/lib/bridge.ts` | Native commands, and a sample-only browser preview |
| `src-tauri/src/lib.rs` | Folder access, watching, writes, moves, deletion, and recovery. Also serves draw.io |
| `scripts/drawio.mjs` | Downloads draw.io, fixed to one version. The files are not kept in git |

### Release

Set the same version in `package.json` and `src-tauri/tauri.conf.json`, then push a matching tag such as `v0.1.1`. GitHub Actions runs the tests, builds a universal DMG, and publishes the release.

The package has its own version, in `packages/inkdive/package.json`. Publish it with `npm publish -w inkdive`.

To remove the first-launch warning, join the Apple Developer Program and add these repository secrets: `APPLE_CERTIFICATE` (a base64 `.p12`), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (an app-specific password), and `APPLE_TEAM_ID`. The next release is then signed and notarized.

## License

[MIT](LICENSE). The app includes the draw.io editor, which has its own terms, listed in `THIRD_PARTY_NOTICES.md`. Inkdive has no affiliation with draw.io.

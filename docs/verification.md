# Verification

The [2026-12-31 verification report](verification-report.md) records the current automated, browser and packaged macOS checks, fixes and remaining gaps.

## Automated

`npm test` covers:

- the version 1 block contract: public producer types, shared MDX/JSON fixtures, all block kinds, semantic constraints, unsupported source, and fixture cases for newer or malformed reader input
- portable conversion: all shared MDX/output pairs, aggregated nested diagnostics without partial output, static attributes without execution, malformed input, source and link preservation, input immutability, cycles, and resource limits
- the MDX engine: untouched source, single-block edits, file style, escaping, components, and list and divider edge cases
- compilation of the samples with the standard MDX compiler
- undo and caret behavior when a page is reloaded from disk or repaired in source view
- autosave, conflicts, pages deleted on disk, draft recovery across restarts, and full draft storage, using the real app over a simulated disk
- reference repair, site links, `public/` files, and metadata ordering
- block selection, dragging, and handle preferences
- diagrams: exact text, editing, undo, unreadable drawings, and messages from other windows, with a stand-in for draw.io
- pictures of diagrams: finding the diagrams of a page, writing and removing `png=…` without changing other blocks, forgetting it when a drawing changes in the editor or by hand in source view, and drawing a PNG, with the same stand-in
- image uploads: placeholders, pasting, dropping, and choosing files, several images at once, failed uploads, and pages that change meanwhile, with stand-ins for the clipboard, the pointer, and the file chooser
- descriptions of images and diagrams: typing that reaches the page at once, the caret in the middle of a text, Enter, undo and redo, words that are being composed, pasted line breaks, quotes in a diagram's description, pages that cannot be edited, and characters that are special in Markdown, which come back unchanged from every place an image can stand
- the editor's texts: none is left outside the labels, Spanish has every one, and the language can change while a page is open, also for an image that is uploading
- error boundaries and resilience: crash recovery in both `InkdiveEditor` and the desktop app shell, safe `localStorage` fallback on corrupted data, `beforeunload` warning while image uploads are pending, safe URL scheme checks in the link/image popover, and `DrawingError('drawioUnreadable')` on malformed draw.io base64
- desktop auto-updater: automatic silent launch checks, manual checks and progress state, save-conflict guards before download and restart, fallback to `ready` when conflicts occur mid-download, and `latest.json` manifest generation for `darwin-aarch64` and `darwin-x86_64`
- the website component: server rendering, controlled use, saving, errors, custom components, and forms
- the dev server plugin on a real server: conflicts, paths outside the content folder, links, requests from other sites, oversized text/image limits, and directory-as-image handling

`cargo test --lib` covers root boundaries, symlinks, stale writes, missing files, parent folder creation, capitalization-only renames, moves, interrupted-move recovery, tree depth/entry limits, write size limits, workspace text byte limits, and which files the draw.io address gives out.

CI also verifies the packed `inkdive` tarball contents and entrypoint imports (`engine`, `blocks`, `vite`) and runs `dart pub publish --dry-run` for `packages/inkdive_flutter`.

The release workflow also checks the finished DMG: its signature, both processor architectures, the bundled samples and draw.io, and the license notices.

## Flutter reader

In `packages/inkdive_flutter`, `flutter analyze` and `flutter test` check the
Dart decoder, native widgets, and standalone example. The suite reads the
same original JSON fixtures as the TypeScript converter: exact known-content
round trips, unknown and malformed blocks, nested fallback positions,
immutable models, cycles, and resource limits. Widget checks cover all block
kinds, host-controlled images and link targets, pointer and keyboard actions,
semantics, tab selection, keyboard navigation (tabs and horizontal code/table scrolling), nested container widths at 360×900 and 610×900, dark-mode diagram fallback contrast, system text-scaling preservation in the example, automated WCAG tap-target/label/contrast guidelines in light and dark modes, and a 360×480 viewport at 200% text. The standalone
example has a web release build, and CI pins Flutter 3.50.4 for these checks.

## Not covered

- The native folder picker was checked in the packaged app. Pointer dragging passed in Chromium; native block/file-tree dragging still needs a manual packaged-app check because pointer automation failed in the current environment.
- Real file-chooser dialogs and OS file drops for image uploads have not run in a real browser. Synthetic clipboard paste uploads and `drawDiagram` PNG export (including the solid white `#ffffff` background at 2× resolution) were checked in real Chrome.
- Real hardware input-method (IME) composition inside description fields has not run in a real browser. Layout, auto-grow height, middle-of-text caret stability, mouse text selection without dragging the image, warning state, `Tab` focus order, and `Enter` continuation were checked in real Chrome.
- Windows and Linux builds of the Tauri app are not configured.
- Flutter checks use headless native widget tests and a web release build. Full iOS/Android app runs, manual screen-reader audits, and every platform/font combination have not been verified.

## Real Chrome check (2027-01-01)

Run against the live Vite dev server (`http://127.0.0.1:1420/`) with the bundled draw.io 33.0.9:

- **Hover block handle (`HoverBlockHandle`):** enabling **Show handle on hover** turned off click/focus; the handle tracked headings, paragraphs, checklist items, tables, callout titles, and callout body paragraphs; stayed hidden over frontmatter/import preamble blocks; faded out on pointer leave; and pointer-dragged paragraphs reordered in visual and MDX source modes with undo restoring the original order.
- **Image and diagram description fields:** in `guides/writing.mdx`, the field below `./workflow.svg` grew vertically as text wrapped (26 px → 62 px, unclipped), kept the caret at the edited position, allowed mouse text selection (97 chars) without dragging the image, showed the warning state when cleared, returned focus to prose below the image on `Enter`, and was reachable via `Tab`. In `components.mdx`, the draw.io diagram rendered via `/drawio/index.html`, converted straight quotes to curly quotes (`alt="Overview “Save” flow"`), and kept its XML and preview intact.
- **`drawDiagram` and `uploadImage`:** `drawDiagram` returned a 2× PNG (`204×104`, 3,251 bytes) with solid white corner pixels (`rgb(255, 255, 255)`) and blue fill pixels matching the drawing, and `closeDrawio()` removed the iframe. A pasted PNG `File` with a delayed `uploadImage` showed the uploading placeholder, resolved to the returned image path and `<img>` preview with an undescribed warning field below it, and emitted `![](uploaded/test.png)` via `onChange`.

## One-time diagram check

The app was built for Linux, where it also uses WebKit, and run with the real draw.io 33.0.9: showing, editing, and saving diagrams, formulas, compressed and unreadable drawings, and a file that changes while its diagram is open. The draw.io frame could not reach the app, its files, or the internet. The website component was checked in Chrome with a self-hosted copy. `embed.diagrams.net` itself was not tested.

## One-time engine check

Before 0.1.0 the engine was also run on outside material that is not part of this repository:

- All 626 MDX pages in the Fumadocs repository came back byte for byte when nothing was edited.
- Random edits, moves, and deletions on those pages, and generated pages full of Markdown syntax characters, were written, read again, and compared.

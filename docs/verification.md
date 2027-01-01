# Verification

The [2026-12-31 verification report](verification-report.md) records the current automated, browser and packaged macOS checks, fixes and remaining gaps.

## Automated

`npm test` covers:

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
- the website component: server rendering, controlled use, saving, errors, custom components, and forms
- the dev server plugin on a real server: conflicts, paths outside the content folder, links, and requests from other sites

`cargo test --lib` covers root boundaries, symlinks, stale writes, missing files, parent folder creation, capitalization-only renames, moves, interrupted-move recovery, and which files the draw.io address gives out.

The release workflow also checks the finished DMG: its signature, both processor architectures, the bundled samples and draw.io, and the license notices.

## Not covered

- The native folder picker was checked in the packaged app. Pointer dragging passed in Chromium; native block/file-tree dragging still needs a manual packaged-app check because pointer automation failed in the current environment.
- Image uploads and `drawDiagram` have not run in a real browser. The tests stand in for the clipboard, the place under the pointer, the file chooser, and draw.io, so the white background that draw.io is asked for has not been seen in a picture.
- The description fields of images and diagrams have not run in a real browser either. The tests type into them in jsdom, which has no layout, no input methods, and no drag and drop. So these were not seen: how the field looks and grows with its text, the caret while typing, a word that is composed with a real input method, the order in which Tab reaches the fields, and selecting text with the mouse in the field of an image that can be dragged.
- Windows and Linux builds are not configured.

## One-time diagram check

The app was built for Linux, where it also uses WebKit, and run with the real draw.io 33.0.9: showing, editing, and saving diagrams, formulas, compressed and unreadable drawings, and a file that changes while its diagram is open. The draw.io frame could not reach the app, its files, or the internet. The website component was checked in Chrome with a self-hosted copy. `embed.diagrams.net` itself was not tested.

## One-time engine check

Before 0.1.0 the engine was also run on outside material that is not part of this repository:

- All 626 MDX pages in the Fumadocs repository came back byte for byte when nothing was edited.
- Random edits, moves, and deletions on those pages, and generated pages full of Markdown syntax characters, were written, read again, and compared.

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
- the website component: server rendering, controlled use, saving, errors, custom components, and forms
- the dev server plugin on a real server: conflicts, paths outside the content folder, links, and requests from other sites

`cargo test --lib` covers root boundaries, symlinks, stale writes, missing files, parent folder creation, capitalization-only renames, moves, interrupted-move recovery, and which files the draw.io address gives out.

The release workflow also checks the finished DMG: its signature, both processor architectures, the bundled samples and draw.io, and the license notices.

## Not covered

- The native folder picker was checked in the packaged app. Pointer dragging passed in Chromium; native block/file-tree dragging still needs a manual packaged-app check because pointer automation failed in the current environment.
- Windows and Linux builds are not configured.

## One-time diagram check

The app was built for Linux, where it also uses WebKit, and run with the real draw.io 33.0.9: showing, editing, and saving diagrams, formulas, compressed and unreadable drawings, and a file that changes while its diagram is open. The draw.io frame could not reach the app, its files, or the internet. The website component was checked in Chrome with a self-hosted copy. `embed.diagrams.net` itself was not tested.

## One-time engine check

Before 0.1.0 the engine was also run on outside material that is not part of this repository:

- All 626 MDX pages in the Fumadocs repository came back byte for byte when nothing was edited.
- Random edits, moves, and deletions on those pages, and generated pages full of Markdown syntax characters, were written, read again, and compared.

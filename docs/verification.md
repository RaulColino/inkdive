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
- pictures of diagrams: finding the diagrams of a page, writing and removing `png=…` without changing other blocks, forgetting it when a drawing changes, and drawing a PNG, with the same stand-in
- image uploads: placeholders, pasting, dropping, and choosing files, several images at once, failed uploads, and pages that change meanwhile, with stand-ins for the clipboard, the pointer, and the file chooser
- the website component: server rendering, controlled use, saving, errors, custom components, and forms
- the dev server plugin on a real server: conflicts, paths outside the content folder, links, and requests from other sites

`cargo test --lib` covers root boundaries, symlinks, stale writes, missing files, parent folder creation, capitalization-only renames, moves, interrupted-move recovery, and which files the draw.io address gives out.

The release workflow also checks the finished DMG: its signature, both processor architectures, the bundled samples and draw.io, and the license notices.

## Flutter reader

In `packages/inkdive_flutter`, `flutter analyze` and `flutter test` check the
Dart decoder, native widgets, and standalone example. The suite reads the
same original JSON fixtures as the TypeScript converter: exact known-content
round trips, unknown and malformed blocks, nested fallback positions,
immutable models, cycles, and resource limits. Widget checks cover all block
kinds, host-controlled images and link targets, pointer and keyboard actions,
semantics, tab selection, and a 360×480 viewport at 200% text. The standalone
example has a web release build, and CI pins Flutter 3.50.4 for these checks.

## Not covered

- The native folder picker was checked in the packaged app. Pointer dragging passed in Chromium; native block/file-tree dragging still needs a manual packaged-app check because pointer automation failed in the current environment.
- Image uploads and `drawDiagram` have not run in a real browser. The tests stand in for the clipboard, the place under the pointer, the file chooser, and draw.io, so the white background that draw.io is asked for has not been seen in a picture.
- Windows and Linux builds of the Tauri app are not configured.
- Flutter checks use headless native widget tests and a web release build. Full iOS/Android app runs, manual screen-reader audits, and every platform/font combination have not been verified.

## One-time diagram check

The app was built for Linux, where it also uses WebKit, and run with the real draw.io 33.0.9: showing, editing, and saving diagrams, formulas, compressed and unreadable drawings, and a file that changes while its diagram is open. The draw.io frame could not reach the app, its files, or the internet. The website component was checked in Chrome with a self-hosted copy. `embed.diagrams.net` itself was not tested.

## One-time engine check

Before 0.1.0 the engine was also run on outside material that is not part of this repository:

- All 626 MDX pages in the Fumadocs repository came back byte for byte when nothing was edited.
- Random edits, moves, and deletions on those pages, and generated pages full of Markdown syntax characters, were written, read again, and compared.

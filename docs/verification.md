# Verification

## Automated

`npm test` covers:

- the MDX engine: untouched source, single-block edits, file style, escaping, components, and list and divider edge cases
- compilation of the samples with the standard MDX compiler
- undo and caret behavior when a page is reloaded from disk or repaired in source view
- autosave, conflicts, pages deleted on disk, draft recovery across restarts, and full draft storage, using the real app over a simulated disk
- reference repair, site links, `public/` files, and metadata ordering
- block selection, dragging, and handle preferences

`cargo test --lib` covers root boundaries, symlinks, stale writes, missing files, parent folder creation, capitalization-only renames, moves, and interrupted-move recovery.

The release workflow also checks the finished DMG: its signature, both processor architectures, the bundled samples, and the license notices.

## Not covered

- Dragging blocks and the native folder picker need a manual check in the packaged app.
- Windows and Linux builds are not configured.

## One-time engine check

Before 0.1.0 the engine was also run on outside material that is not part of this repository:

- All 626 MDX pages in the Fumadocs repository came back byte for byte when nothing was edited.
- Random edits, moves, and deletions on those pages, and generated pages full of Markdown syntax characters, were written, read again, and compared.

# Verification pass — 2026-12-31

This report tracks checks of the current working tree. A passing automated check is distinguished from a real browser or packaged macOS check. Exhaustive verification of every possible input, operating system, and timing is not claimed.

## Coverage inventory

| Area | Scenarios | Evidence / status |
| --- | --- | --- |
| Build and distribution | TypeScript and web production build; package exports; Rust tests; freshly bundled Mac app; executable path and signature | Passed local builds, package import/SSR smoke checks, package dry run, and macOS signature verification. Universal DMG/Intel execution was not run. |
| Startup and workspaces | Bundled samples; native folder chooser and cancellation; empty project; remembered project; unavailable project and retry | Native: samples, folder selection/cancel, empty folder, workspace switches, remembered project on relaunch. Automated: unavailable project and retry. |
| Files and tabs | Open and close; multiple tabs; unsupported files; nested create; existing/invalid paths; rename and folder move; review/cancel/apply; case-only rename; delete/undo/restore; Finder reveal | Native: multiple tabs, nested create with inferred extension, rename review/back/retry/apply, move into missing folders, delete/restore, Finder selection. Browser: invalid path, delete/undo. Automated: folder moves, case-only rename, occupied paths and root/symlink boundaries. File-tree pointer drag remains a manual gap. |
| Source preservation | Untouched files; edit one block; CRLF/BOM/spacing; unknown JSX; expressions/imports/frontmatter/footnotes; malformed MDX and repair; edit/move/delete round trips | Passed automated corpus with 1,304 assertions. Native single-block edit was compared with the exact expected bytes on disk; imports, unknown JSX, expressions and footnotes survived. Native and browser malformed-page repair passed. |
| Visual editing | Headings/prose; bold/italic/strike/code/link; lists/checklists/quotes/dividers; table; code languages and copy; images; Callout/Cards/Tabs; slash and insert menus | Browser: formatting, links, checklist toggle, table insertion/Tab-added row, local/missing image, all heading levels, quote/code/divider/Callout/Cards/Tabs insertion, callout properties, language change/copy, slash filtering/Enter. Native: visual formatting, component rendering and tab switching. Copy was checked with clipboard-write allowed for the isolated local browser origin. |
| Undo and block controls | Typing undo/redo; external reload history; keyboard moves; pointer drag; selected block range; hover/focus/toolbar handle modes | Browser: formatting undo/redo, keyboard/menu moves, single-block and selected-range pointer drops, undo, Escape cancellation and hover/focus controls. Native: clean external reload could not be undone; diagram undo restored exact source. Native pointer dragging was blocked by the automation service (see limits). |
| Saving and recovery | Autosave/manual save; edits during save; external clean reload; dirty conflict and both resolutions; missing file/save again/discard; draft restart; full storage; close/switch with unsaved edits | Native: actual permission failure preserved disk and editor text; both conflict choices; external clean reload; missing file and Save it again; close warning, Keep editing, Close and recover later, relaunch recovery and subsequent autosave. Automated: edits during save, deleted dirty drafts/discard, repeated conflict restarts, storage-full behavior and save guards. |
| Reference repair | Incoming/outgoing links; images/imports/JSX; site routes/public files; metadata ordering; dynamic/unresolved warnings; stale move plan; interrupted recovery | Native move repaired incoming/outgoing links, image path and metadata, verified against files. Automated tests passed for the other listed reference and recovery cases. |
| Diagrams | Real bundled draw.io render/open/edit/save/undo; insert; width; malformed/empty input; multi-page preview; offline assets; external change while open; message isolation | Native: bundled draw.io loaded via its local protocol, rendered, edited, saved and undid a diagram. Preceding MDX was unchanged; undo restored the original file exactly. Automated: insertion, width, malformed/empty drawings, delayed save and message isolation. Formula, compressed/multi-page drawings and external changes while the real diagram editor is open were not newly exercised in this pass. |
| PDF export | Current unsaved content; rich blocks/images/diagrams/tabs; multipage/font fallback/panels; native save/cancel; errors/retry/duplicate prevention | Native save/cancel/retry passed. Exported Components PDF was parsed and rendered for visual inspection; both tabs, cards, callout and diagram were present without visible clipping or overlap. Automated: unsaved content, real multipage PDF/font embedding, fallback, panels, errors and duplicate prevention. |
| Navigation and settings | Search including empty/no results/keyboard; workspace/page/tree menus; shortcuts; sidebar toggle/resize/reset/persistence; settings combinations and persistence | Browser: search/no-results/Enter, settings combinations/last-choice protection/persistence, sidebar full toggle cycle. Native: search, menus, creation shortcuts and settings display. Automated: sidebar pointer/keyboard resize, bounds/reset/persistence and responsive navigation. |
| Layout and access | Initial native window; desktop and minimum/compact view; overflowing/long content; modal layering; focus order/Escape/return; reduced motion | Visually inspected the initial 1240×860 native window, component view, diagram modal, file modal, desktop browser and 360×480 insert menu. Browser compact search/settings fit, no page horizontal overflow; modal Tab wrapping and reduced-motion toggle passed. Native dialog backward wrap and Escape menu dismissal passed. Full screen-reader/contrast and every long-content combination were not audited. |
| Embedded package and sync | SSR/controlled/forms/custom components/themes; autosave/manual/errors; Vite real disk/read/write/create/watch/conflicts/images; root and request boundaries | Automated tests and built-package imports/SSR passed. Vite tests use a real server and disk. No separate real Astro/React 18 integration or public hosted draw.io endpoint was exercised. |

## Results

Final checks:

- `npm test`: **169 passed**, 17 test files.
- `cargo test --lib --locked`: **12 passed**.
- `npm run bundle`: passed; includes TypeScript/web production build and the macOS seal/signature check.
- `npm run build:package`: passed.
- `npm pack --dry-run --json -w inkdive`: passed; no publication performed.
- Built `inkdive`, `inkdive/engine` and `inkdive/vite` imports, server rendering and engine round trip: passed.
- `git diff --check`: passed.
- Final browser console check: no errors or warnings. The first navigation had a favicon 404; no application exception was observed.

The engine corpus crosses 18 supported or preserved block forms in 324 page combinations. It checks untouched source, an isolated text edit, block deletion and block movement, plus LF/CRLF and BOM variants: **1,304 assertions** inside three maintained regression tests.

## Issues reproduced and fixed

1. **Nested native moves failed when destination folders did not exist.** The move transaction now creates missing parents using the same validation as file creation and rejects a move into itself before creating folders. A Rust regression covers the real move, link patch, traversal and symlink rejection. Retested successfully in the rebuilt app.
2. **Tab left file and search modals.** Shared modal focus handling now traps forward/reverse Tab, gives delete/unsaved-close dialogs initial focus, and restores the opener. App regression and real browser checks passed; the file-dialog boundary was also checked in the rebuilt native app.
3. **Escape left editor toolbar menus open.** Escape now dismisses insert/list/more/link/block popovers. Regression and browser checks passed; the native insert menu was checked after rebuilding.

## Evidence and cleanup

Disposable workspace and local screenshots/PDF: `/tmp/inkdive-qa-20261231/`.

Build/test logs: `/tmp/inkdive-qa-final-vitest.log`, `/tmp/inkdive-qa-rust.log`, `/tmp/inkdive-qa-final-bundle.log`, `/tmp/inkdive-qa-final-package.log`.

The app was launched only by the workspace's absolute bundle path. The running executable was confirmed under `src-tauri/target/release/bundle/macos/Inkdive.app/Contents/MacOS/inkdive`. The original sample workspace was restored after native checks. Files in the disposable workspace were compared directly with expected content. The installed `/Applications` app was not replaced or removed.

## Limits

- macOS is the supported packaged target available for this pass; other operating systems and Intel hardware require separate runtime checks.
- Tests use disposable files; the installed application and user documentation are not replaced.
- This pass does not prove correctness for all input files, timing races, crash points, filesystem types or accessibility configurations.
- Native pointer automation repeatedly returned `noWindowsAvailable`/screen-capture errors, so native block drag, file-tree drag and minimum-window resizing were not signed off. Chromium pointer dragging and the underlying block-range tests passed.
- Full DMG installation/notarization, macOS 12 runtime, network volumes, very large projects, and real process termination during each transaction stage were not exercised.
- The production build still emits its existing advisory about large JavaScript chunks; it completes successfully.

A visual editor for Fumadocs MDX files, for Mac. One download works on Apple Silicon and Intel, on macOS 12 or later.

## What's new in 0.2.0

- **Image and diagram descriptions.** Edit alt text directly in a field below each image and diagram, with automatic curly-quote handling for draw.io `alt` attributes and a warning when an image has no description.
- **Smoother desktop file operations.** File reads, workspace scans, image loading, moves, and recovery now run off the main thread, with stricter case-insensitive folder self-move protection and monotonic trash entry IDs.
- **Case-insensitive extensions and safer link repair.** Uppercase `.MD`/`.MDX` pages and image assets work consistently across the desktop app and Vite plugin, and move planning uses proper Markdown destination scanning (supporting nested brackets, inline code spans, angle-bracketed URLs, and escaped parentheses).
- **Lighter block handles and faster serialization.** Replaced TipTap's hover drag handle with a custom pointer-based handle (removing unused Yjs/collaboration dependencies), skipped unnecessary escape checks on code/diagram/source blocks, and reduced per-transaction editor churn.

## Install

1. Download **Inkdive.dmg** below, open it, and drag **Inkdive** to **Applications**.
2. Open Inkdive. This build is not notarized by Apple, so macOS blocks it the first time. Click **Done**, go to **System Settings → Privacy & Security**, and click **Open Anyway** next to Inkdive. You only do this once.

This is an early version. Keep your docs in git, or make a copy, before editing them with Inkdive.

A visual editor for Fumadocs MDX files, for Mac. One download works on Apple Silicon and Intel, on macOS 12 or later.

## What's new in 0.2.1

- **Signed in-app auto-updates.** Inkdive now checks GitHub Releases automatically on launch (and on demand via **Editor settings → Updates** or the workspace menu), verifies updates with an Ed25519 signature, saves open files and guards against unresolved conflicts before restarting.
- **Crash recovery & safer storage.** Added React error boundaries in the desktop app and embedded editor, upload-aware unsaved warnings, safer link/image URL validation, and resilient `localStorage` fallbacks.
- **Desktop resource limits & macOS compatibility.** Added workspace tree depth/entry limits, symmetric 5 MB text file limits, 100 MB workspace text scan bounds, and fixed macOS `dyld` `__LINKEDIT` alignment on release builds.

## Install

1. Download **Inkdive.dmg** below, open it, and drag **Inkdive** to **Applications**.
2. Open Inkdive. This build is not notarized by Apple, so macOS blocks it the first time. Click **Done**, go to **System Settings → Privacy & Security**, and click **Open Anyway** next to Inkdive. You only do this once.

This is an early version. Keep your docs in git, or make a copy, before editing them with Inkdive.

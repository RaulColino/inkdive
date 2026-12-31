# Desktop previews

- Build the current workspace with `npm run bundle` before showing a packaged desktop preview.
- Launch the absolute path to `src-tauri/target/release/bundle/macos/Inkdive.app` in this workspace.
- Never launch Inkdive by app name or bundle identifier for previews: those can resolve to the stale copy in `/Applications/Inkdive.app`.
- Verify the running executable belongs to this workspace and the requested UI change is visible before reporting the preview ready.
- Do not replace or remove the installed app unless the user asks to install or update it.

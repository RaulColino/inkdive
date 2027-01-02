use base64::Engine;
use notify::{RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::{fs, path::{Component, Path, PathBuf}, sync::{Arc, Mutex}, time::{SystemTime, UNIX_EPOCH}};
use tauri::{http, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;

type Result<T> = std::result::Result<T, String>;
const MAX_TEXT_FILE_BYTES: u64 = 5_000_000;
const MAX_IMAGE_FILE_BYTES: u64 = 10_000_000;
const MAX_TREE_DEPTH: usize = 32;
const MAX_TREE_ENTRIES: usize = 10_000;
const MAX_WORKSPACE_TEXT_BYTES: usize = 100_000_000;
static LAST_STAMP: Mutex<u128> = Mutex::new(0);
#[derive(Default)]
struct Store { root: Option<PathBuf>, watcher: Option<notify::RecommendedWatcher> }
#[derive(Default)]
struct AppState(Arc<Mutex<Store>>);
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct Entry { path: String, name: String, directory: bool, children: Vec<Entry> }
#[derive(Serialize)]
struct Workspace { root: String, name: String, entries: Vec<Entry>, recovered: bool }
#[derive(Serialize, Deserialize, Clone, Debug)]
struct DiskFile { path: String, content: String }
#[derive(Serialize, Deserialize, Clone, Debug)]
struct Patch { path: String, expected: String, content: String }
#[derive(Serialize, Deserialize)]
struct Journal { from: String, to: String, patches: Vec<Patch> }
#[derive(Serialize, Deserialize)]
struct Deleted { id: String, path: String }

fn stamp() -> String {
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
    let mut last = LAST_STAMP.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let next = now.max(*last + 1);
    *last = next;
    next.to_string()
}
fn err(e: impl std::fmt::Display) -> String { e.to_string() }
fn rel(root: &Path, path: &Path) -> String { path.strip_prefix(root).unwrap_or(path).to_string_lossy().replace('\\', "/") }
fn internal(name: &str) -> bool { name.starts_with('.') || matches!(name, "node_modules" | "target" | "dist") }

fn path_in(root: &Path, path: &str, exists: bool) -> Result<PathBuf> {
    let root = root.canonicalize().map_err(err)?;
    let relative = Path::new(path);
    if path.is_empty() || relative.components().any(|c| !matches!(c, Component::Normal(_))) {
        return Err("Choose a path inside the open folder.".into());
    }
    if relative.components().any(|c| c.as_os_str().to_string_lossy().starts_with(".inkdive-")) {
        return Err("This path is reserved for recovery data.".into());
    }
    let joined = root.join(relative);
    let check = if exists { joined.clone() } else { joined.parent().ok_or("Invalid parent folder.")?.to_path_buf() };
    let canonical = check.canonicalize().map_err(|e| match (e.kind(), exists) {
        // The editor relies on this prefix to offer recovery for files removed by another program.
        (std::io::ErrorKind::NotFound, true) => "MISSING: This item no longer exists on disk.".to_string(),
        (std::io::ErrorKind::NotFound, false) => "The parent folder does not exist.".to_string(),
        _ => e.to_string(),
    })?;
    if !canonical.starts_with(&root) { return Err("Paths outside the open folder are not accessible.".into()); }
    // Do not follow symlinked files or directories for any mutation.
    let mut walk = root.clone();
    for c in relative.components() {
        walk.push(c);
        if let Ok(meta) = fs::symlink_metadata(&walk) {
            if meta.file_type().is_symlink() { return Err("Symlinks are not editable in this workspace.".into()); }
        }
    }
    Ok(joined)
}

/// Create the missing folders above `path`, refusing symlinks and reserved names.
fn ensure_parent(root: &Path, path: &str) -> Result<()> {
    let relative = Path::new(path);
    if path.is_empty() || relative.components().any(|c| !matches!(c, Component::Normal(_)) || c.as_os_str().to_string_lossy().starts_with(".inkdive-")) {
        return Err("Choose a path inside the open folder.".into());
    }
    let mut walk = root.canonicalize().map_err(err)?;
    for part in relative.parent().into_iter().flat_map(|p| p.components()) {
        walk.push(part);
        match fs::symlink_metadata(&walk) {
            Ok(meta) if meta.file_type().is_symlink() => return Err("Symlinks are not editable in this workspace.".into()),
            Ok(meta) if !meta.is_dir() => return Err("A file is in the way of that folder.".into()),
            Ok(_) => {}
            Err(_) => fs::create_dir(&walk).map_err(err)?,
        }
    }
    Ok(())
}

/// True when both paths name one item, as on a case-insensitive disk when only capitalization differs.
fn same_entry(a: &Path, b: &Path) -> bool {
    if a.to_string_lossy().to_lowercase() != b.to_string_lossy().to_lowercase() { return false; }
    match (a.canonicalize(), b.canonicalize()) { (Ok(a), Ok(b)) => a == b, _ => false }
}

fn list_bounded(root: &Path, folder: &Path, depth: usize, count: &mut usize, max_depth: usize, max_entries: usize) -> Result<Vec<Entry>> {
    if depth > max_depth {
        return Err(format!("This folder is nested more than {max_depth} levels deep. Open a smaller documentation subfolder."));
    }
    let mut entries = Vec::new();
    for child in fs::read_dir(folder).map_err(err)? {
        let child = child.map_err(err)?;
        let name = child.file_name().to_string_lossy().to_string();
        let kind = child.file_type().map_err(err)?;
        if internal(&name) || kind.is_symlink() { continue; }
        *count += 1;
        if *count > max_entries {
            return Err(format!("This folder has more than {max_entries} items. Open a smaller documentation subfolder."));
        }
        let path = child.path();
        entries.push(Entry { path: rel(root, &path), name, directory: kind.is_dir(),
            children: if kind.is_dir() { list_bounded(root, &path, depth + 1, count, max_depth, max_entries)? } else { vec![] } });
    }
    entries.sort_by(|a,b| b.directory.cmp(&a.directory).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(entries)
}

fn list(root: &Path, folder: &Path) -> Result<Vec<Entry>> {
    list_bounded(root, folder, 0, &mut 0, MAX_TREE_DEPTH, MAX_TREE_ENTRIES)
}

fn atomic_write(path: &Path, content: &str) -> Result<()> {
    let parent = path.parent().ok_or("Invalid file path.")?;
    let temp = parent.join(format!(".inkdive-write-{}", stamp()));
    use std::io::Write;
    let result = (|| {
        let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&temp).map_err(err)?;
        file.write_all(content.as_bytes()).map_err(err)?;
        file.sync_all().map_err(err)?;
        if let Ok(meta) = fs::metadata(path) { fs::set_permissions(&temp, meta.permissions()).map_err(err)?; }
        fs::rename(&temp, path).map_err(err)?;
        Ok(())
    })();
    if result.is_err() { let _ = fs::remove_file(&temp); }
    result
}

fn checked_write(root: &Path, path: &str, content: &str, expected: &str) -> Result<()> {
    if content.len() as u64 > MAX_TEXT_FILE_BYTES {
        return Err("This file is larger than the editor's 5 MB text limit.".into());
    }
    let target = path_in(root, path, true)?;
    let disk = fs::read_to_string(&target).map_err(err)?;
    if disk != expected { return Err("CONFLICT: This file changed on disk. Choose which version to keep.".into()); }
    atomic_write(&target, content)
}

fn recover(root: &Path) -> Result<bool> {
    let journal_path = root.join(".inkdive-journal.json");
    if !journal_path.exists() { return Ok(false); }
    let journal: Journal = serde_json::from_str(&fs::read_to_string(&journal_path).map_err(err)?).map_err(err)?;
    let from = path_in(root, &journal.from, false)?;
    let to = path_in(root, &journal.to, false)?;
    // Validate all contents before restoring anything.
    for patch in &journal.patches {
        let candidate = if !from.exists() && to.exists() && (patch.path == journal.from || patch.path.starts_with(&(journal.from.clone()+"/"))) {
            journal.to.clone() + &patch.path[journal.from.len()..]
        } else { patch.path.clone() };
        let path = path_in(root, &candidate, true)?;
        let current = fs::read_to_string(path).map_err(err)?;
        if current != patch.content && current != patch.expected {
            return Err("An interrupted move needs review: a recovered file also changed externally. Recovery data is in .inkdive-journal.json.".into());
        }
    }
    if (!from.exists() && to.exists()) || same_entry(&from, &to) { fs::rename(&to, &from).map_err(err)?; }
    else if from.exists() && to.exists() { return Err("An interrupted move has two destination paths. Review .inkdive-journal.json before continuing.".into()); }
    for patch in &journal.patches { atomic_write(&path_in(root, &patch.path, true)?, &patch.expected)?; }
    fs::remove_file(journal_path).map_err(err)?;
    Ok(true)
}

fn move_transaction(root: &Path, from: &str, to: &str, patches: &[Patch]) -> Result<()> {
    let root_canon = root.canonicalize().map_err(err)?;
    let source = path_in(root, from, true)?;
    if source.is_dir() {
        let mut walk = root_canon.clone();
        for part in Path::new(to).parent().into_iter().flat_map(|p| p.components()) {
            walk.push(part);
            if walk == source || same_entry(&source, &walk) {
                return Err("A folder cannot be moved inside itself.".into());
            }
        }
    }
    ensure_parent(root, to)?;
    let destination = path_in(root, to, false)?;
    let case_only = same_entry(&source, &destination);
    if destination.exists() && !case_only {
        return Err("A file or folder already exists at that path.".into());
    }
    if source.is_dir() && !case_only {
        let mut ancestor = destination.parent();
        while let Some(path) = ancestor {
            if path == source || same_entry(&source, path) {
                return Err("A folder cannot be moved inside itself.".into());
            }
            if path == root_canon {
                break;
            }
            ancestor = path.parent();
        }
    }
    for patch in patches {
        let current = fs::read_to_string(path_in(root, &patch.path, true)?).map_err(err)?;
        if current != patch.expected {
            return Err(format!("CONFLICT: {} changed while preparing this move.", patch.path));
        }
    }
    let journal = Journal { from: from.into(), to: to.into(), patches: patches.to_vec() };
    atomic_write(&root.join(".inkdive-journal.json"), &serde_json::to_string(&journal).map_err(err)?)?;
    let result = (|| {
        for patch in patches {
            atomic_write(&path_in(root, &patch.path, true)?, &patch.content)?;
        }
        fs::rename(&source, &destination).map_err(err)?;
        fs::remove_file(root.join(".inkdive-journal.json")).map_err(err)?;
        Ok(())
    })();
    if let Err(failure) = result {
        return match recover(root) {
            Ok(_) => Err(failure),
            Err(recovery) => Err(format!("{failure}\n{recovery}")),
        };
    }
    Ok(())
}

fn active(store: &Store) -> Result<PathBuf> { store.root.clone().ok_or("Open a folder first.".into()) }
fn recovery_dir(root: &Path) -> Result<PathBuf> {
    let path=root.join(".inkdive-trash");
    if let Ok(meta)=fs::symlink_metadata(&path) {
        if meta.file_type().is_symlink() || !meta.is_dir() { return Err("The recovery path must be a regular folder inside this workspace.".into()); }
    } else { fs::create_dir(&path).map_err(err)?; }
    if !path.canonicalize().map_err(err)?.starts_with(root.canonicalize().map_err(err)?) { return Err("Recovery path is outside this workspace.".into()); }
    Ok(path)
}

#[tauri::command]
async fn open_workspace(root: String, app: tauri::AppHandle, state: tauri::State<'_, AppState>) -> Result<Workspace> {
    let state = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(root).canonicalize().map_err(err)?;
        if !root.is_dir() {
            return Err("Choose a folder.".into());
        }
        let mut store = state.lock().map_err(err)?;
        let recovered = recover(&root)?;
        let entries = list(&root, &root)?;
        let watched_root = root.clone();
        let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
            // Some systems also report when a file is read.
            if let Some(event) = event.ok().filter(|event| !event.kind.is_access()) {
                let paths: Vec<String> = event.paths.iter().filter_map(|path| {
                    let relative = rel(&watched_root, path);
                    if relative.split('/').any(internal) { None } else { Some(relative) }
                }).collect();
                if !paths.is_empty() {
                    let _ = app.emit("workspace-changed", paths);
                }
            }
        }).map_err(err)?;
        watcher.watch(&root, RecursiveMode::Recursive).map_err(err)?;
        store.watcher = Some(watcher);
        store.root = Some(root.clone());
        Ok(Workspace {
            name: root.file_name().unwrap_or_default().to_string_lossy().into(),
            root: root.to_string_lossy().into(),
            entries,
            recovered,
        })
    }).await.map_err(err)?
}

#[tauri::command]
async fn list_workspace(state: tauri::State<'_, AppState>) -> Result<Vec<Entry>> {
    let state = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let root = {
            let store = state.lock().map_err(err)?;
            active(&store)?
        };
        list(&root, &root)
    }).await.map_err(err)?
}
#[tauri::command]
async fn read_file(path: String, state: tauri::State<'_, AppState>) -> Result<DiskFile> {
    let state = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let root = {
            let store = state.lock().map_err(err)?;
            active(&store)?
        };
        let file = path_in(&root, &path, true)?;
        if fs::metadata(&file).map_err(err)?.len() > MAX_TEXT_FILE_BYTES {
            return Err("This file is larger than the editor's 5 MB text limit.".into());
        }
        Ok(DiskFile { path, content: fs::read_to_string(file).map_err(err)? })
    }).await.map_err(err)?
}
/// Finder receives a validated path as one argument; filenames are never interpreted by a shell.
fn finder_command(root: &Path, path: &str) -> Result<std::process::Command> {
    let target = path_in(root, path, true)?;
    let mut command = std::process::Command::new("/usr/bin/open");
    command.arg("-R").arg(target);
    Ok(command)
}
#[tauri::command]
async fn show_in_finder(path: String, state: tauri::State<'_, AppState>) -> Result<()> {
    let state = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let root = {
            let store = state.lock().map_err(err)?;
            active(&store)?
        };
        let mut command = finder_command(&root, &path)?;
        let output = command.output().map_err(err)?;
        if output.status.success() {
            return Ok(());
        }
        let detail = String::from_utf8_lossy(&output.stderr).trim().to_string();
        Err(if detail.is_empty() { "Finder could not be opened.".into() } else { detail })
    }).await.map_err(err)?
}
#[tauri::command]
async fn write_file(path: String, content: String, expected: String, state: tauri::State<'_, AppState>) -> Result<()> {
    let state = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let store = state.lock().map_err(err)?;
        checked_write(&active(&store)?, &path, &content, &expected)
    }).await.map_err(err)?
}
#[tauri::command]
async fn create_entry(path: String, directory: bool, content: String, state: tauri::State<'_, AppState>) -> Result<()> {
    let state = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if !directory && content.len() as u64 > MAX_TEXT_FILE_BYTES {
            return Err("This file is larger than the editor's 5 MB text limit.".into());
        }
        let store = state.lock().map_err(err)?;
        let root = active(&store)?;
        ensure_parent(&root, &path)?;
        let target = path_in(&root, &path, false)?;
        if target.exists() {
            return Err("A file or folder already exists at that path.".into());
        }
        if directory {
            fs::create_dir(target).map_err(err)
        } else {
            use std::io::Write;
            let mut file = fs::OpenOptions::new().write(true).create_new(true).open(target).map_err(err)?;
            file.write_all(content.as_bytes()).map_err(err)
        }
    }).await.map_err(err)?
}
#[tauri::command]
async fn move_entry(from: String, to: String, patches: Vec<Patch>, state: tauri::State<'_, AppState>) -> Result<()> {
    let state = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let store = state.lock().map_err(err)?;
        move_transaction(&active(&store)?, &from, &to, &patches)
    }).await.map_err(err)?
}
#[tauri::command]
async fn delete_entry(path: String, state: tauri::State<'_, AppState>) -> Result<Deleted> {
    let state = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let store = state.lock().map_err(err)?;
        let root = active(&store)?;
        let target = path_in(&root, &path, true)?;
        let trash = recovery_dir(&root)?;
        let id = stamp();
        let deleted = Deleted { id: id.clone(), path };
        atomic_write(&trash.join(format!("{id}.json")), &serde_json::to_string(&deleted).map_err(err)?)?;
        fs::rename(target, trash.join(&id)).map_err(err)?;
        Ok(deleted)
    }).await.map_err(err)?
}
#[tauri::command]
async fn restore_entry(id: String, state: tauri::State<'_, AppState>) -> Result<String> {
    if !id.chars().all(|c| c.is_ascii_digit()) {
        return Err("Invalid recovery entry.".into());
    }
    let state = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let store = state.lock().map_err(err)?;
        let root = active(&store)?;
        let trash = recovery_dir(&root)?;
        let deleted: Deleted = serde_json::from_str(&fs::read_to_string(trash.join(format!("{id}.json"))).map_err(err)?).map_err(err)?;
        let target = path_in(&root, &deleted.path, false)?;
        if target.exists() {
            return Err("The original path is already occupied. Rename it before restoring.".into());
        }
        fs::rename(trash.join(&id), target).map_err(err)?;
        fs::remove_file(trash.join(format!("{id}.json"))).map_err(err)?;
        Ok(deleted.path)
    }).await.map_err(err)?
}
fn collect_text_bounded(root: &Path, entries: &[Entry], files: &mut Vec<DiskFile>, total: &mut usize, max_total_bytes: usize) -> Result<()> {
    for entry in entries {
        if entry.directory {
            collect_text_bounded(root, &entry.children, files, total, max_total_bytes)?;
        } else {
            let ext = Path::new(&entry.path).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
            if matches!(ext.as_str(), "md" | "mdx" | "json" | "js" | "jsx" | "ts" | "tsx" | "mjs") {
                let path = path_in(root, &entry.path, true)?;
                let len = fs::metadata(&path).map_err(err)?.len();
                if len <= MAX_TEXT_FILE_BYTES {
                    if total.saturating_add(len as usize) > max_total_bytes {
                        return Err("This folder contains more than 100 MB of text files. Open a smaller subfolder to move files with automatic link updates.".into());
                    }
                    // One file in another encoding must not block every move in the project.
                    if let Ok(content) = String::from_utf8(fs::read(path).map_err(err)?) {
                        *total = total.saturating_add(content.len());
                        files.push(DiskFile { path: entry.path.clone(), content });
                    }
                }
            }
        }
    }
    Ok(())
}
fn collect_text(root: &Path, entries: &[Entry], files: &mut Vec<DiskFile>) -> Result<()> {
    collect_text_bounded(root, entries, files, &mut 0, MAX_WORKSPACE_TEXT_BYTES)
}
#[tauri::command]
async fn read_workspace_text(state: tauri::State<'_, AppState>) -> Result<Vec<DiskFile>> {
    let state = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let root = {
            let store = state.lock().map_err(err)?;
            active(&store)?
        };
        let mut files = vec![];
        collect_text(&root, &list(&root, &root)?, &mut files)?;
        Ok(files)
    }).await.map_err(err)?
}
fn image_data_in(root: &Path, path: &str) -> Result<String> {
    let target = path_in(root, path, true)?;
    let ext = target.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let mime = match ext.as_str() {
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        _ => return Err("Unsupported image format.".into()),
    };
    if fs::metadata(&target).map_err(err)?.len() > MAX_IMAGE_FILE_BYTES {
        return Err("Image is too large.".into());
    }
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(fs::read(target).map_err(err)?)))
}
#[tauri::command]
async fn image_data(path: String, state: tauri::State<'_, AppState>) -> Result<String> {
    let state = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let root = {
            let store = state.lock().map_err(err)?;
            active(&store)?
        };
        image_data_in(&root, &path)
    }).await.map_err(err)?
}
#[tauri::command]
async fn export_pdf(app: tauri::AppHandle, name: String, data: Vec<u8>) -> Result<bool> {
    if !data.starts_with(b"%PDF-") { return Err("The PDF could not be generated.".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let name = Path::new(&name).file_name().and_then(|name| name.to_str()).unwrap_or("document.pdf");
        let selected = app.dialog().file().set_title("Download PDF").set_file_name(name).add_filter("PDF", &["pdf"]).blocking_save_file();
        let Some(selected) = selected else { return Ok(false); };
        let path = selected.into_path().map_err(err)?;
        fs::write(path, data).map_err(err)?;
        Ok(true)
    }).await.map_err(err)?
}
#[tauri::command]
async fn sample_path(app: tauri::AppHandle) -> Result<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let bundled = app.path().resource_dir().map_err(err)?.join("samples");
        if bundled.exists() {
            // Copy bundled samples to a writable per-user folder on first use.
            let target = app.path().app_data_dir().map_err(err)?.join("Sample documentation");
            if !target.exists() {
                copy_dir(&bundled, &target).map_err(err)?;
            }
            return Ok(target.to_string_lossy().into());
        }
        let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../samples");
        if dev.exists() {
            return Ok(dev.canonicalize().map_err(err)?.to_string_lossy().into());
        }
        Err("Sample files were not included in this build.".into())
    }).await.map_err(err)?
}
/// The bundled draw.io editor runs at drawio://localhost, apart from the app. It may only load its own files.
const DRAWIO_POLICY: &str = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; worker-src 'self' blob:; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'self'";
fn drawio_file(folder: &Path, path: &str) -> http::Response<Vec<u8>> {
    // A few icon names have spaces, which arrive encoded.
    let path = path.trim_start_matches('/').replace("%20", " ");
    let relative = Path::new(&path);
    let content = if relative.components().all(|c| matches!(c, Component::Normal(_))) { fs::read(folder.join(relative)).ok() } else { None };
    let ext = relative.extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase();
    let kind = match ext.as_str() {
        "html" => "text/html", "js" => "text/javascript", "css" => "text/css", "txt" => "text/plain; charset=utf-8", "json" => "application/json",
        "svg" => "image/svg+xml", "png" => "image/png", "gif" => "image/gif", "jpg" => "image/jpeg", "ico" => "image/x-icon", "ttf" => "font/ttf", "xml" => "text/xml", _ => "application/octet-stream",
    };
    let response = http::Response::builder().header("Content-Type", kind).header("Content-Security-Policy", DRAWIO_POLICY);
    match content { Some(body) => response.body(body), None => response.status(404).body(Vec::new()) }.unwrap_or_default()
}
fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    for e in fs::read_dir(from)? {
        let e = e?;
        if e.file_type()?.is_dir() { copy_dir(&e.path(), &to.join(e.file_name()))?; }
        else { fs::copy(e.path(), to.join(e.file_name()))?; }
    }
    Ok(())
}

pub fn run() {
    tauri::Builder::default().manage(AppState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .register_uri_scheme_protocol("drawio", |context, request| {
            let folder = context.app_handle().path().resource_dir().map(|folder| folder.join("drawio")).unwrap_or_default();
            drawio_file(&folder, request.uri().path())
        })
        .invoke_handler(tauri::generate_handler![open_workspace, list_workspace, read_file, show_in_finder, write_file, create_entry, move_entry, delete_entry, restore_entry, read_workspace_text, image_data, sample_path, export_pdf])
        .run(tauri::generate_context!()).expect("Inkdive could not start");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn finder_reveals_only_existing_workspace_items_with_literal_paths() {
        let dir = tempfile::tempdir().unwrap();
        let name = "notes 'quoted' $(literal).mdx";
        fs::write(dir.path().join(name), "# Notes").unwrap();
        let command = finder_command(dir.path(), name).unwrap();
        assert_eq!(command.get_program(), "/usr/bin/open");
        assert_eq!(command.get_args().collect::<Vec<_>>(), vec![std::ffi::OsStr::new("-R"), dir.path().canonicalize().unwrap().join(name).as_os_str()]);
        assert!(finder_command(dir.path(), "missing.mdx").unwrap_err().starts_with("MISSING:"));
        assert!(finder_command(dir.path(), "../outside.mdx").is_err());
        assert!(finder_command(dir.path(), "/etc/passwd").is_err());
        fs::create_dir(dir.path().join("guides")).unwrap();
        assert!(finder_command(dir.path(), "guides").is_ok());
    }
    #[test] fn rejects_traversal_and_outside_symlinks() {
        let dir = tempfile::tempdir().unwrap();
        assert!(path_in(dir.path(), "../secret", false).is_err());
        assert!(path_in(dir.path(), "/etc/passwd", true).is_err());
        #[cfg(unix)] { std::os::unix::fs::symlink("/tmp", dir.path().join("escape")).unwrap(); assert!(path_in(dir.path(), "escape/file", false).is_err()); }
    }
    #[test] fn serves_only_drawio_files() {
        let dir = tempfile::tempdir().unwrap(); fs::write(dir.path().join("secret.txt"), "secret").unwrap();
        let folder = dir.path().join("drawio"); fs::create_dir_all(folder.join("js")).unwrap(); fs::write(folder.join("js/main.js"), "run()").unwrap(); fs::write(folder.join("a b.svg"), "").unwrap();
        assert_eq!(drawio_file(&folder, "/a%20b.svg").status().as_u16(), 200);
        let found = drawio_file(&folder, "/js/main.js");
        assert_eq!((found.status().as_u16(), found.body().as_slice()), (200, b"run()".as_slice()));
        assert_eq!(found.headers()["content-type"], "text/javascript");
        assert!(found.headers()["content-security-policy"].to_str().unwrap().contains("connect-src 'self'"));
        for path in ["/../secret.txt", "/js/../../secret.txt", "/js", "/", "/missing.js"] { assert_eq!(drawio_file(&folder, path).status().as_u16(), 404, "{path}"); }
    }
    #[test] fn refuses_stale_writes() {
        let dir = tempfile::tempdir().unwrap(); fs::write(dir.path().join("a.mdx"), "disk").unwrap();
        assert!(checked_write(dir.path(), "a.mdx", "mine", "old").is_err());
        assert_eq!(fs::read_to_string(dir.path().join("a.mdx")).unwrap(), "disk");
        checked_write(dir.path(), "a.mdx", "mine", "disk").unwrap();
    }
    #[test] fn moves_with_reference_patches_and_rejects_stale_plans() {
        let dir = tempfile::tempdir().unwrap(); fs::write(dir.path().join("a.mdx"), "hello").unwrap(); fs::write(dir.path().join("index.mdx"), "[a](a.mdx)").unwrap();
        let patches = vec![Patch { path: "index.mdx".into(), expected: "[a](a.mdx)".into(), content: "[a](b.mdx)".into() }];
        move_transaction(dir.path(), "a.mdx", "b.mdx", &patches).unwrap();
        assert!(dir.path().join("b.mdx").exists());
        assert_eq!(fs::read_to_string(dir.path().join("index.mdx")).unwrap(), "[a](b.mdx)");
        assert!(move_transaction(dir.path(), "b.mdx", "c.mdx", &patches).is_err());
        assert!(dir.path().join("b.mdx").exists());
    }
    #[test] fn moves_into_new_parent_folders_without_following_symlinks() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("a.mdx"), "hello").unwrap();
        fs::write(dir.path().join("index.mdx"), "[a](a.mdx)").unwrap();
        let patches = vec![Patch { path: "index.mdx".into(), expected: "[a](a.mdx)".into(), content: "[a](guides/new/a.mdx)".into() }];
        move_transaction(dir.path(), "a.mdx", "guides/new/a.mdx", &patches).unwrap();
        assert_eq!(fs::read_to_string(dir.path().join("guides/new/a.mdx")).unwrap(), "hello");
        assert_eq!(fs::read_to_string(dir.path().join("index.mdx")).unwrap(), "[a](guides/new/a.mdx)");
        assert!(move_transaction(dir.path(), "guides", "guides/inside/new", &[]).is_err());
        assert!(!dir.path().join("guides/inside").exists());
        assert!(move_transaction(dir.path(), "guides/new/a.mdx", "../outside/a.mdx", &[]).is_err());
        #[cfg(unix)] {
            let outside = tempfile::tempdir().unwrap();
            std::os::unix::fs::symlink(outside.path(), dir.path().join("escape")).unwrap();
            assert!(move_transaction(dir.path(), "guides/new/a.mdx", "escape/new/a.mdx", &[]).is_err());
            assert!(!outside.path().join("new").exists());
        }
        assert!(dir.path().join("guides/new/a.mdx").exists());
    }
    #[test] fn recovers_interrupted_move_without_losing_source() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("b.mdx"), "new").unwrap();
        let journal = Journal { from:"a.mdx".into(), to:"b.mdx".into(), patches:vec![Patch{path:"a.mdx".into(),expected:"old".into(),content:"new".into()}] };
        fs::write(dir.path().join(".inkdive-journal.json"), serde_json::to_string(&journal).unwrap()).unwrap();
        assert!(recover(dir.path()).unwrap());
        assert_eq!(fs::read_to_string(dir.path().join("a.mdx")).unwrap(), "old");
        assert!(!dir.path().join("b.mdx").exists());
    }
    #[test] fn reports_missing_files_and_creates_parent_folders() {
        let dir = tempfile::tempdir().unwrap();
        assert!(checked_write(dir.path(), "gone.mdx", "mine", "old").unwrap_err().starts_with("MISSING"));
        ensure_parent(dir.path(), "a/b/page.mdx").unwrap();
        assert!(dir.path().join("a/b").is_dir());
        assert!(ensure_parent(dir.path(), "../outside/page.mdx").is_err());
        assert!(ensure_parent(dir.path(), ".inkdive-trash/page.mdx").is_err());
        fs::write(dir.path().join("file"), "x").unwrap();
        assert!(ensure_parent(dir.path(), "file/page.mdx").is_err());
        #[cfg(unix)] { std::os::unix::fs::symlink("/tmp", dir.path().join("escape")).unwrap(); assert!(ensure_parent(dir.path(), "escape/new/page.mdx").is_err()); }
    }
    #[test] fn renames_when_only_capitalization_changes() {
        let dir = tempfile::tempdir().unwrap(); fs::write(dir.path().join("Guide.mdx"), "hello").unwrap();
        move_transaction(dir.path(), "Guide.mdx", "guide.mdx", &[]).unwrap();
        let names: Vec<String> = fs::read_dir(dir.path()).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into()).collect();
        assert_eq!(names, vec!["guide.mdx"]);
    }
    #[test] fn move_never_replaces_another_file() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("a.mdx"), "a").unwrap(); fs::write(dir.path().join("b.mdx"), "b").unwrap();
        assert!(move_transaction(dir.path(), "a.mdx", "b.mdx", &[]).is_err());
        assert_eq!(fs::read_to_string(dir.path().join("b.mdx")).unwrap(), "b");
    }
    #[test] fn files_in_other_encodings_do_not_block_moves() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("latin.md"), [0x63, 0xe9]).unwrap(); fs::write(dir.path().join("ok.md"), "ok").unwrap();
        let mut files = vec![]; collect_text(dir.path(), &list(dir.path(), dir.path()).unwrap(), &mut files).unwrap();
        assert_eq!(files.len(), 1);
    }
    #[test] fn recovery_cannot_escape_through_a_symlink() {
        let dir=tempfile::tempdir().unwrap();
        #[cfg(unix)] { std::os::unix::fs::symlink("/tmp",dir.path().join(".inkdive-trash")).unwrap(); assert!(recovery_dir(dir.path()).is_err()); }
    }
    #[test] fn reads_uppercase_image_and_text_extensions() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("PHOTO.PNG"), b"\x89PNG").unwrap();
        fs::write(dir.path().join("Diagram.SVG"), "<svg/>").unwrap();
        fs::write(dir.path().join("IMAGE.AVIF"), b"avif").unwrap();
        fs::write(dir.path().join("README.MDX"), "# Hi").unwrap();
        fs::write(dir.path().join("NOTES.MD"), "# Notes").unwrap();
        assert!(image_data_in(dir.path(), "PHOTO.PNG").unwrap().starts_with("data:image/png;base64,"));
        assert!(image_data_in(dir.path(), "Diagram.SVG").unwrap().starts_with("data:image/svg+xml;base64,"));
        assert!(image_data_in(dir.path(), "IMAGE.AVIF").unwrap().starts_with("data:image/avif;base64,"));
        let mut files = vec![];
        collect_text(dir.path(), &list(dir.path(), dir.path()).unwrap(), &mut files).unwrap();
        let names: Vec<&str> = files.iter().map(|f| f.path.as_str()).collect();
        assert!(names.contains(&"README.MDX"));
        assert!(names.contains(&"NOTES.MD"));
    }
    #[test] fn renames_folder_when_only_capitalization_changes() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("Guide")).unwrap();
        fs::write(dir.path().join("Guide/index.mdx"), "# Guide").unwrap();
        move_transaction(dir.path(), "Guide", "guide", &[]).unwrap();
        let names: Vec<String> = fs::read_dir(dir.path()).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into()).collect();
        assert_eq!(names, vec!["guide"]);
        assert!(dir.path().join("guide/index.mdx").exists());
    }
    #[test] fn rejects_case_insensitive_folder_self_move_without_creating_parents() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("Guide")).unwrap();
        if same_entry(&dir.path().join("Guide"), &dir.path().join("guide")) {
            assert!(move_transaction(dir.path(), "Guide", "guide/inside/new", &[]).is_err());
            assert!(!dir.path().join("Guide/inside").exists());
        }
    }
    #[test] fn stamp_is_monotonic_and_digits_only() {
        let stamps: Vec<String> = (0..16).map(|_| stamp()).collect();
        for s in &stamps {
            assert!(!s.is_empty() && s.chars().all(|c| c.is_ascii_digit()));
        }
        for pair in stamps.windows(2) {
            let a: u128 = pair[0].parse().unwrap();
            let b: u128 = pair[1].parse().unwrap();
            assert!(b > a, "{b} should be greater than {a}");
        }
    }
    #[test] fn list_bounded_rejects_excessive_depth_and_entries() {
        let dir = tempfile::tempdir().unwrap();
        let nested = dir.path().join("a/b/c");
        fs::create_dir_all(&nested).unwrap();
        fs::write(nested.join("note.mdx"), "# Hi").unwrap();
        assert!(list_bounded(dir.path(), dir.path(), 0, &mut 0, 2, 100).unwrap_err().contains("levels deep"));
        assert!(list_bounded(dir.path(), dir.path(), 0, &mut 0, 5, 2).unwrap_err().contains("items"));
        assert_eq!(list_bounded(dir.path(), dir.path(), 0, &mut 0, 5, 10).unwrap().len(), 1);
    }
    #[test] fn checked_write_rejects_oversized_content_without_touching_disk() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("big.mdx"), "small").unwrap();
        let huge = "a".repeat((MAX_TEXT_FILE_BYTES + 1) as usize);
        assert!(checked_write(dir.path(), "big.mdx", &huge, "small").unwrap_err().contains("5 MB"));
        assert_eq!(fs::read_to_string(dir.path().join("big.mdx")).unwrap(), "small");
    }
    #[test] fn collect_text_bounded_rejects_oversized_workspace() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("a.mdx"), "123456").unwrap();
        fs::write(dir.path().join("b.mdx"), "123456").unwrap();
        let entries = list(dir.path(), dir.path()).unwrap();
        let mut files = vec![];
        assert!(collect_text_bounded(dir.path(), &entries, &mut files, &mut 0, 10).unwrap_err().contains("100 MB"));
        files.clear();
        collect_text_bounded(dir.path(), &entries, &mut files, &mut 0, 12).unwrap();
        assert_eq!(files.len(), 2);
    }
}

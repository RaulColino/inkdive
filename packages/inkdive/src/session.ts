/** Someone else changed the file. `disk` is its new text, or `null` when the file is gone. */
export class ConflictError extends Error {
  constructor(readonly disk: string | null) { super(disk === null ? 'The file no longer exists.' : 'The file was changed by something else.'); }
}
export interface Store {
  /** `null` when the file does not exist. Leave out when only saving is possible. */
  read?: () => Promise<string | null>;
  /** `expected` is the text this edit started from. Reject with ConflictError when the stored text differs. */
  write: (source: string, expected: string | null) => void | Promise<void>;
  /** Report outside changes. Returns a function that stops watching. */
  watch?: (changed: () => void) => () => void;
}
export type SaveStatus = 'loading' | 'saved' | 'modified' | 'saving' | 'conflict' | 'missing' | 'error';
export interface SessionState { source: string; status: SaveStatus; error?: string; disk?: string }

/** Saves edits after a pause, one write at a time, and never over text it has not seen. */
export class Session {
  private saved: string | null;
  private timer?: ReturnType<typeof setTimeout>;
  private writing?: Promise<void>;
  private listeners = new Set<() => void>();
  private unwatch?: () => void;
  state: SessionState;

  constructor(private store: Store, initial: string | undefined, private delay = 700) {
    this.saved = initial ?? null;
    this.state = initial === undefined ? { source: '', status: 'loading' } : { source: initial, status: 'saved' };
  }
  start() {
    this.unwatch = this.store.watch?.(() => void this.check());
    if (this.state.status === 'loading') void this.check();
  }
  /** Stop, and save what is left. */
  stop() {
    this.unwatch?.(); this.unwatch = undefined;
    if (this.state.status === 'modified') void this.save();
    clearTimeout(this.timer);
  }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private set(next: Partial<SessionState>) {
    this.state = { ...this.state, error: undefined, ...next };
    this.listeners.forEach(listener => listener());
  }
  private get blocked() { return ['loading', 'conflict', 'missing'].includes(this.state.status); }
  private schedule() { clearTimeout(this.timer); this.timer = setTimeout(() => void this.save(), this.delay); }

  edit(source: string) {
    if (this.blocked) { this.set({ source, disk: this.state.disk }); return; }
    if (source === this.saved && !this.writing) { clearTimeout(this.timer); this.set({ source, status: 'saved' }); return; }
    this.set({ source, status: 'modified' });
    this.schedule();
  }
  /** Start over from text that is already saved elsewhere. */
  reset(source: string) { clearTimeout(this.timer); this.saved = source; this.set({ source, status: 'saved', disk: undefined }); }
  async save(): Promise<void> {
    clearTimeout(this.timer);
    if (this.writing) { await this.writing; return this.save(); }
    if (this.blocked || this.state.source === this.saved) return;
    const { source } = this.state;
    this.set({ status: 'saving' });
    this.writing = (async () => {
      try {
        await this.store.write(source, this.saved);
        this.saved = source;
        if (this.state.source === source) this.set({ status: 'saved' });
        else { this.set({ status: 'modified' }); this.schedule(); }
      } catch (error) {
        if (!(error instanceof ConflictError)) this.set({ status: 'error', error: error instanceof Error ? error.message : String(error) });
        else this.differs(error.disk);
      }
    })();
    try { await this.writing; } finally { this.writing = undefined; }
  }
  /** The stored text is not the text this edit started from. */
  private differs(disk: string | null) {
    if (disk === null) this.set({ status: 'missing', disk: undefined });
    else if (disk === this.state.source) { this.saved = disk; this.set({ status: 'saved', disk: undefined }); }
    else this.set({ status: 'conflict', disk });
  }
  /** Look for outside changes. */
  async check(): Promise<void> {
    if (!this.store.read) return;
    if (this.writing) { await this.writing; return this.check(); }
    const before = this.saved, { status } = this.state;
    let disk: string | null;
    try { disk = await this.store.read(); } catch (error) {
      if (status === 'loading') this.set({ status: 'error', error: error instanceof Error ? error.message : String(error) });
      return;
    }
    if (this.saved !== before || this.writing) return; // A save finished meanwhile, and its own change follows.
    if (disk === null) { this.differs(null); return; }
    const settled = this.state.source === this.saved || status === 'loading' || (status === 'error' && this.saved === null);
    if (disk === this.saved) {
      if (this.blocked || this.state.status === 'error') { this.set({ status: settled ? 'saved' : 'modified', disk: undefined }); if (!settled) this.schedule(); }
    } else if (settled) { this.saved = disk; this.set({ source: disk, status: 'saved', disk: undefined }); }
    else { clearTimeout(this.timer); this.differs(disk); }
  }
  /** Settle a conflict, or a file that is gone, by keeping these edits. */
  async keepMine() { this.saved = this.state.status === 'missing' ? null : this.state.disk ?? null; this.set({ status: 'modified', disk: undefined }); await this.save(); }
  useDisk() { const { disk } = this.state; if (disk !== undefined) { this.saved = disk; this.set({ source: disk, status: 'saved', disk: undefined }); } }
}

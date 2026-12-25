export interface Entry { path: string; name: string; directory: boolean; children?: Entry[] }
export interface Workspace { root: string; name: string; entries: Entry[]; recovered?: boolean }
export interface DiskFile { path: string; content: string }
export interface DocumentTab { path: string; source: string; saved: string; mode: 'visual' | 'source'; status: 'saved' | 'modified' | 'saving' | 'error' | 'conflict' | 'missing'; error?: string; disk?: string }
export interface TextPatch { path: string; expected: string; content: string }
export interface MovePlan { patches: TextPatch[]; warnings: string[] }

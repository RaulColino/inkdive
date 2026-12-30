import { getSchema } from '@tiptap/core';
import type { AnyExtension, JSONContent } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';
import { createSpecs } from './components';
import type { ComponentSpec, Specs } from './components';
import { editorExtensions } from './extensions';
import { parseWith } from './parse';
import type { Snapshot } from './parse';
import { serializeWith } from './serialize';

export interface Engine {
  specs: Specs;
  schema: Schema;
  /** Fresh TipTap extensions for an editor that uses this engine. */
  extensions: () => AnyExtension[];
  /** Throws on MDX syntax errors. */
  parse: (source: string) => { doc: JSONContent; snapshot: Snapshot };
  /** With the snapshot from `parse`, everything that did not change is written back byte for byte. */
  serialize: (doc: JSONContent, snapshot?: Snapshot) => string;
}
export function createEngine(components?: ComponentSpec[]): Engine {
  const specs = createSpecs(components), extensions = () => editorExtensions(specs);
  const context = { specs, schema: getSchema(extensions()) };
  return { ...context, extensions, parse: source => parseWith(context, source), serialize: (doc, snapshot) => serializeWith(context, doc, snapshot) };
}
/** The engine with only the built-in components. */
export const defaultEngine = createEngine();
export const { parse, serialize, schema } = defaultEngine;

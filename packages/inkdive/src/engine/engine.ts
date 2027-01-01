import { getSchema } from '@tiptap/core';
import type { AnyExtension, JSONContent } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';
import { createSpecs } from './components';
import type { ComponentSpec, Specs } from './components';
import { diagramNodes, diagramOf, withSetting } from './diagrams';
import type { Diagram } from './diagrams';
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
  /** The draw.io diagrams of a page, in the order of the page. Throws on MDX syntax errors. */
  diagrams: (source: string) => Diagram[];
  /**
   * The page with `png=…` after the word `drawio` on the first line of one diagram: the path of a picture of that drawing.
   * `index` counts the diagrams as `diagrams` lists them. Without a path, the setting is removed.
   * The block with the diagram is written as the editor writes it, and every other block is kept byte for byte.
   */
  withDiagramPng: (source: string, index: number, png: string | undefined) => string;
}
export function createEngine(components?: ComponentSpec[]): Engine {
  const specs = createSpecs(components), extensions = () => editorExtensions(specs);
  const context = { specs, schema: getSchema(extensions()) };
  const parse: Engine['parse'] = source => parseWith(context, source), serialize: Engine['serialize'] = (doc, snapshot) => serializeWith(context, doc, snapshot);
  return {
    ...context, extensions, parse, serialize,
    diagrams: source => diagramNodes(parse(source).doc).map(diagramOf),
    withDiagramPng(source, index, png) {
      const { doc, snapshot } = parse(source), node = diagramNodes(doc)[index];
      if (!node) throw new RangeError(`Inkdive: this page has no diagram number ${index}.`);
      node.attrs = { ...node.attrs, meta: withSetting(node.attrs?.meta, 'png', png || undefined) };
      return serialize(doc, snapshot);
    },
  };
}
/** The engine with only the built-in components. */
export const defaultEngine = createEngine();
export const { parse, serialize, schema, diagrams, withDiagramPng } = defaultEngine;

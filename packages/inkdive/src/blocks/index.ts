/** The wire format version, independent of the npm and Flutter package versions. */
export const BLOCK_FORMAT_VERSION = 1;

export { toBlocks } from './convert';
export type { ConversionOptions, ConversionProblemCode, ConversionProblem, ConversionResult } from './convert';

/** Kinds emitted by a version 1 producer. Readers must also handle unknown kinds. */
export const blockTypes = [
  'heading', 'paragraph', 'list', 'checklist', 'table', 'code', 'quote',
  'divider', 'image', 'diagram', 'callout', 'cards', 'tabs',
] as const;

/** A source link target, passed unchanged to the host's navigation handler. */
export interface Link { url: string }

/** Literal Unicode text. Formatting flags are omitted when not set. */
export interface TextRun {
  text: string;
  bold?: true;
  italic?: true;
  strike?: true;
  code?: true;
  link?: Link;
}

export type Text = TextRun[];
export type CalloutKind = 'info' | 'warn' | 'error' | 'success';
export type Alignment = 'left' | 'center' | 'right' | null;

/**
 * One piece of published content. These types describe producer output, not a
 * runtime decoder. A reader starts with unknown JSON and validates each block.
 *
 * Image sources and link targets retain the strings written in the document.
 * The host supplies asset resolution, navigation, and application policy.
 * See contract/blocks/v1/README.md for compatibility and rendering rules.
 */
export type Block =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: Text }
  | { type: 'paragraph'; text: Text }
  | { type: 'list'; ordered: boolean; start?: number; items: Block[][] }
  | { type: 'checklist'; items: { checked: boolean; blocks: Block[] }[] }
  | { type: 'table'; align: Alignment[]; header: Text[]; rows: Text[][] }
  | { type: 'code'; language?: string; text: string }
  | { type: 'quote'; blocks: Block[] }
  | { type: 'divider' }
  | { type: 'image'; src: string; alt: string }
  | { type: 'diagram'; src: string; alt?: string }
  | { type: 'callout'; kind: CalloutKind; title?: string; blocks: Block[] }
  | { type: 'cards'; cards: { title: string; link?: Link; blocks: Block[] }[] }
  | { type: 'tabs'; tabs: { label: string; blocks: Block[] }[] };

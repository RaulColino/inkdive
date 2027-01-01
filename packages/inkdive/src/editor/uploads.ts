import { Extension } from '@tiptap/core';
import { Fragment, Slice } from '@tiptap/pm/model';
import type { Node, ResolvedPos } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import { dropPoint } from '@tiptap/pm/transform';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import type { EditorLabels } from '../labels';

/** Stores an image, and resolves to the path that the page names it by. */
export type UploadImage = (file: File) => Promise<string>;
/**
 * Why an image did not arrive. `reason` is the label that says so, whatever language the editor has when people read it.
 * `detail` is the message of the error that the upload ended with.
 */
export type UploadProblem = { reason: 'uploadFailed'; detail: string } | { reason: 'uploadWithoutPath' | 'uploadPlaceGone' };
/** What uploads need from the editor around the page. It is read when it is needed, so the editor can change it at any time. */
export interface UploadHost {
  /** Without it, images are inserted, pasted, and dropped as before. */
  upload?: UploadImage;
  /** False while the page has text that this view does not show, as after an edit in source view. */
  ready: boolean;
  /** The editor is gone, and so is the page that the images were for. */
  closed?: boolean;
  /** The texts of the editor, in the language that it has now. */
  labels: EditorLabels;
  /** Tells people why an image did not arrive. `null` takes the message away. */
  notice: (problem: UploadProblem | null) => void;
}
/** An image that is on its way: `pos` is the place between two blocks where it will stand. */
interface Waiting { id: number; pos: number }
/** An image is sent, it arrives or is given up, or an empty line is opened below the images that wait at a place. */
type Change = { add: Waiting } | { remove: number } | { below: number };

const key = new PluginKey<Waiting[]>('inkdiveUploads');
let sent = 0;
/** How many images are on their way into this page. */
export const uploadsIn = (state: EditorState) => key.getState(state)?.length ?? 0;

function placeholder(text: string) {
  const figure = document.createElement('figure'), box = figure.appendChild(document.createElement('div'));
  figure.className = 'ink-image-block ink-image-uploading';
  figure.contentEditable = 'false';
  figure.setAttribute('role', 'status');
  box.className = 'ink-image-missing';
  box.textContent = text;
  return figure;
}
/** The image files in a paste or a drop. */
function imagesIn(data: DataTransfer | null): File[] {
  const files = [...data?.files || []].filter(file => file.type.startsWith('image/'));
  // Text that comes with a picture of itself, as from a spreadsheet, is text. A copied image may come with its <img> tag, and a file with its name.
  const html = files.length ? data!.getData('text/html') : '';
  return html && new DOMParser().parseFromString(html, 'text/html').body.textContent!.trim() ? [] : files;
}

/** The nearest place at or after `$pos` where a paragraph can stand: an image gets a line of its own. */
export function lineAt($pos: ResolvedPos): number {
  const { doc } = $pos, { paragraph } = doc.type.schema.nodes, first = doc.firstChild;
  let at = doc.content.size, depth = $pos.depth;
  // A table cell is one line of Markdown, so an image for a place in a table goes below the table.
  for (let inside = depth; inside > 0; inside--) if ($pos.node(inside).type.name === 'table') depth = inside - 1;
  for (; depth >= 0; depth--) {
    const own = depth === $pos.depth, index = own ? $pos.index(depth) : $pos.indexAfter(depth);
    if (!$pos.node(depth).canReplaceWith(index, index, paragraph)) continue;
    at = own ? $pos.pos : $pos.after(depth + 1);
    break;
  }
  // Nothing can stand above frontmatter.
  return !at && first?.type.name === 'frontmatter' ? first.nodeSize : at;
}
/** For a drop: above or below the block under the pointer, whichever is closer, as for a block that is dragged. */
function lineUnder(view: EditorView, event: DragEvent): number {
  const { doc, schema } = view.state, at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? doc.content.size;
  return lineAt(doc.resolve(dropPoint(doc, at, new Slice(Fragment.from(schema.nodes.paragraph.create()), 0, 0)) ?? at));
}

/**
 * Uploads images to where the caret is: the empty line that it is on, or else below the block around it.
 * The caret ends up on an empty line below the images, so what is typed next follows them.
 */
export function sendAtCaret(view: EditorView, files: File[], host: UploadHost): void {
  if (!host.upload || !files.length) return;
  const { doc, schema: { nodes: { paragraph } }, selection: { $to }, tr } = view.state;
  const emptyLine = (node?: Node | null) => node?.type === paragraph && !node.content.size;
  if ($to.depth && emptyLine($to.parent)) return sendImages(view, files, lineAt(doc.resolve($to.before())), host);
  const at = lineAt($to);
  if (!emptyLine(doc.resolve(at).nodeAfter)) tr.insert(at, paragraph.create()).setMeta(key, { below: at } satisfies Change);
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView());
  sendImages(view, files, at, host);
}
/** Uploads images. A placeholder keeps the place of each one at `pos`, and becomes the image when its path has arrived. */
function sendImages(view: EditorView, files: File[], pos: number, host: UploadHost): void {
  const { upload } = host;
  if (!upload || !files.length) return;
  host.notice(null);
  for (const file of files) {
    const id = ++sent, waiting = () => key.getState(view.state)!.find(item => item.id === id);
    const give = (change: Change) => view.state.tr.setMeta(key, change);
    const gone = () => host.closed || view.isDestroyed;
    const lost = (problem: UploadProblem) => {
      if (gone()) return;
      if (waiting()) view.dispatch(give({ remove: id }));
      host.notice(problem);
    };
    view.dispatch(give({ add: { id, pos } }));
    // Inside a promise, so that a function that throws at once counts as a failed upload too.
    new Promise<string>(done => done(upload(file))).then(src => {
      if (gone()) return;
      if (!src || typeof src !== 'string') return lost({ reason: 'uploadWithoutPath' });
      const place = waiting();
      if (place && host.ready) {
        const { doc, schema } = view.state, image = schema.nodes.paragraph.create(null, schema.nodes.image.create({ src }));
        view.dispatch(give({ remove: id }).insert(lineAt(doc.resolve(place.pos)), image));
      }
      // Its place was deleted, the page was replaced by other text, or a rule of the page refused the image.
      if (!place || waiting()) lost({ reason: 'uploadPlaceGone' });
    }, error => lost({ reason: 'uploadFailed', detail: error instanceof Error ? error.message : String(error) }));
  }
}

/** Uploads the images that people paste or drop, when the host can store them. */
export const Uploads = (host: UploadHost) => Extension.create({
  name: 'inkdiveUploads',
  // Ahead of the paste rules for links, which would take the address that comes with a copied image.
  priority: 1000,
  addProseMirrorPlugins: () => [new Plugin<Waiting[]>({
    key,
    state: {
      init: () => [],
      apply(tr, waiting) {
        const change = tr.getMeta(key) as Change | undefined;
        if (!waiting.length && !change) return waiting;
        // Text that is loaded from outside replaces the page, and every place in it.
        if (tr.docChanged && tr.getMeta('preventUpdate')) return [];
        const arrived = change && 'remove' in change ? waiting.find(item => item.id === change.remove) : undefined;
        const next = waiting.flatMap(item => {
          if (item === arrived) return [];
          // Images keep the order in which they were sent. One that is still on its way stays in front of a later one
          // that arrives at the same place, and in front of the line that is opened for typing below them.
          const stays = arrived ? arrived.pos === item.pos && item.id < arrived.id : !!change && 'below' in change && change.below === item.pos;
          const place = tr.mapping.mapResult(item.pos, stays ? -1 : 1);
          return place.deletedAcross ? [] : [{ id: item.id, pos: place.pos }];
        });
        return change && 'add' in change ? [...next, change.add] : next;
      },
    },
    props: {
      decorations(state) {
        const waiting = key.getState(state)!, text = host.labels.uploadingImage;
        // The text is part of the key, so a placeholder is drawn again when the language of the editor changes.
        return waiting.length ? DecorationSet.create(state.doc, waiting.map(({ id, pos }) => Decoration.widget(pos, () => placeholder(text), { key: `upload${id} ${text}`, side: id }))) : null;
      },
      handlePaste(view, event) {
        const files = host.upload ? imagesIn(event.clipboardData) : [];
        sendAtCaret(view, files, host);
        return !!files.length;
      },
      handleDrop(view, event) {
        // An image of this page that is dragged to another place is moved, not uploaded again.
        const files = host.upload && !view.dragging ? imagesIn(event.dataTransfer) : [];
        if (files.length) sendImages(view, files, lineUnder(view, event), host);
        return !!files.length;
      },
    },
  })],
});

import { defaultLabels } from '../labels';
import { DRAWIO_SITE, frameAddress, listen, send, SANDBOX } from './protocol';

export interface Picture { src: string; width: number }
type Format = 'svg' | 'png';
/** A PNG is see-through where the diagram has no color of its own, unless it gets a `background`. */
interface Drawing { xml: string; dark: boolean; format: Format; background?: string }
interface Job extends Drawing { done: (picture: Picture) => void; fail: (error: Error) => void }

/**
 * Why there is no picture. `reason` names the text in `EditorLabels` that says so, and the message is that text in English.
 * The editor shows the text in its own language. A site that draws pictures itself can do the same: `labelsEs[error.reason]`.
 */
export class DrawingError extends Error {
  constructor(readonly reason: 'nothingToDraw' | 'drawioNotStarted' | 'drawioNotAnswering' | 'drawioUnreadable') { super(defaultLabels[reason]); }
}

const START = 30_000, DRAW = 15_000, IDLE = 60_000;
function decodeBase64(dataUrl: string): string {
  try {
    return atob(dataUrl.split(',')[1] || '');
  } catch {
    throw new DrawingError('drawioUnreadable');
  }
}
/** Formulas are typeset shortly after a diagram opens. Compressed diagrams do not show whether they have any. */
const needsTime = (xml: string) => !xml.includes('<mxGraphModel') || /\bmath="1"/.test(xml);

/** Draws pictures of diagrams with one hidden copy of draw.io. It opens when needed and closes after a while. */
class Previews {
  private pictures = new Map<string, Promise<Picture>>();
  private queue: Job[] = [];
  private busy = false;
  private frame?: { element: HTMLIFrameElement; ready: Promise<void>; close: () => void; receive?: (event: string, id: unknown, data?: string) => void };
  private idle?: ReturnType<typeof setTimeout>;
  private leaving = false;
  private count = 0;
  constructor(private address: string) {}

  draw(xml: string, dark: boolean, format: Format): Promise<Picture> {
    const key = format + (dark ? ' dark ' : ' light ') + xml, known = this.pictures.get(key);
    if (known) return known;
    const picture = this.once({ xml, dark, format });
    if (this.pictures.size > 200) this.pictures.clear();
    this.pictures.set(key, picture);
    // A failure may pass, for example without a connection, so the next request tries again.
    picture.catch(() => { if (this.pictures.get(key) === picture) this.pictures.delete(key); });
    return picture;
  }
  /** Draws a picture without keeping it for the next request. */
  once(drawing: Drawing): Promise<Picture> {
    const picture = new Promise<Picture>((done, fail) => this.queue.push({ ...drawing, done, fail }));
    void this.work();
    return picture;
  }
  /** Closes draw.io now, or as soon as it has drawn the pictures that are waiting. */
  release() {
    clearTimeout(this.idle);
    if (this.busy) this.leaving = true; else this.frame?.close();
  }

  private open() {
    const element = document.createElement('iframe');
    element.src = frameAddress(this.address, false, { configure: '1' });
    element.setAttribute('sandbox', SANDBOX);
    element.title = 'draw.io';
    element.inert = true;
    element.setAttribute('aria-hidden', 'true');
    // It needs a size to measure text, so it is moved out of sight instead of hidden.
    element.style.cssText = 'position:fixed;left:-3000px;top:0;width:1200px;height:900px;border:0;visibility:hidden';
    let started = () => {}, failed = (_error: Error) => {};
    const ready = new Promise<void>((done, fail) => { started = done; failed = fail; });
    const timer = setTimeout(() => failed(new DrawingError('drawioNotStarted')), START);
    const stop = listen(element, ({ event = '', message, data }) => {
      // Someone may be typing, so draw.io must not take the keyboard.
      if (event === 'configure') send(element, { action: 'configure', config: { noAutoFocus: true } });
      else if (event === 'init') started();
      else frame.receive?.(event, message?.id, data);
    });
    const close = () => {
      clearTimeout(timer); stop(); element.remove();
      if (this.frame === frame) this.frame = undefined;
    };
    ready.then(() => clearTimeout(timer), () => {});
    const frame: NonNullable<Previews['frame']> = { element, ready, close };
    document.body.append(element);
    return this.frame = frame;
  }

  private async picture({ xml, dark, format, background }: Job): Promise<Picture> {
    const frame = this.frame || this.open();
    await frame.ready;
    const id = ++this.count;
    // An empty diagram first: when draw.io cannot read the next one, it would go on showing the previous one.
    send(frame.element, { action: 'load', xml: '' });
    send(frame.element, { action: 'load', xml });
    if (needsTime(xml)) await new Promise(done => setTimeout(done, 400));
    const data = await new Promise<string>((done, fail) => {
      const timer = setTimeout(() => fail(new DrawingError('drawioNotAnswering')), DRAW);
      frame.receive = (event, answered, result) => { if (event === 'export' && answered === id) { clearTimeout(timer); done(result || ''); } };
      send(frame.element, { action: 'export', format, theme: dark ? 'dark' : 'light', scale: format === 'png' ? 2 : 1, background, id });
    });
    const bytes = decodeBase64(data);
    const width = format === 'svg' ? Number(bytes.match(/^[^>]*\bwidth="([\d.]+)px"/)?.[1])
      : data.startsWith('data:image/png;base64,') && bytes.length >= 24 ? new DataView(Uint8Array.from(bytes.slice(16, 20), c => c.charCodeAt(0)).buffer).getUint32(0) / 2 : 0;
    if (!(width > 1)) throw new DrawingError('drawioUnreadable');
    return { src: data, width };
  }

  private async work() {
    if (this.busy) return;
    this.busy = true;
    clearTimeout(this.idle);
    for (let job = this.queue.shift(); job; job = this.queue.shift()) {
      const typing = document.activeElement as HTMLElement | null;
      try { job.done(await this.picture(job)); }
      catch (error) {
        // Its error message takes the keyboard.
        if (this.frame && document.activeElement === this.frame.element) typing?.focus({ preventScroll: true });
        // Start over with a fresh copy, whatever state this one is in.
        this.frame?.close();
        job.fail(error as Error);
      }
    }
    this.busy = false;
    if (this.leaving) this.frame?.close(); else this.idle = setTimeout(() => this.frame?.close(), IDLE);
    this.leaving = false;
  }
}

const previews = new Map<string, Previews>();
function previewsAt(address: string) {
  const known = previews.get(address) || new Previews(address);
  previews.set(address, known);
  return known;
}
/** SVG for the editor, or a high-resolution PNG for document exports. */
export function drawPreview(address: string, xml: string, dark: boolean, format: Format = 'svg'): Promise<Picture> {
  return previewsAt(address).draw(xml, dark, format);
}

/**
 * Draws a diagram as a PNG, for places that cannot run draw.io, such as an app. The picture has light colors on a white
 * background, and twice as many pixels as the diagram is wide and high, for sharp screens.
 * `drawio` is the address of your own copy of draw.io, as for the editor. Without it, draw.io's own site draws the picture.
 * Rejects with a `DrawingError` when the diagram is empty, when draw.io cannot read it, and when draw.io does not start or answer.
 */
export async function drawDiagram(xml: string, drawio: string | true = true): Promise<Blob> {
  if (!xml.trim()) throw new DrawingError('nothingToDraw');
  const { src } = await previewsAt(drawio === true ? DRAWIO_SITE : drawio).once({ xml, dark: false, format: 'png', background: '#ffffff' });
  return new Blob([Uint8Array.from(decodeBase64(src), character => character.charCodeAt(0))], { type: 'image/png' });
}
/**
 * draw.io draws in a frame that is out of sight, and that closes a minute after its last picture.
 * This closes it at once, or as soon as it has drawn the pictures that are waiting. The next picture opens it again.
 */
export function closeDrawio(): void {
  for (const each of previews.values()) each.release();
}

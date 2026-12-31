import { defaultLabels } from '../labels';
import { frameAddress, listen, send, SANDBOX } from './protocol';

export interface Picture { src: string; width: number }
type Format = 'svg' | 'png';
interface Job { key: string; xml: string; dark: boolean; format: Format; done: (picture: Picture) => void; fail: (error: Error) => void }

/** Why there is no picture. `reason` is the label that says so in the editor, and the message is for document exports. */
export class DrawingError extends Error {
  constructor(readonly reason: 'drawioNotStarted' | 'drawioNotAnswering' | 'drawioUnreadable') { super(defaultLabels[reason]); }
}

const START = 30_000, DRAW = 15_000, IDLE = 60_000;
/** Formulas are typeset shortly after a diagram opens. Compressed diagrams do not show whether they have any. */
const needsTime = (xml: string) => !xml.includes('<mxGraphModel') || /\bmath="1"/.test(xml);

/** Draws pictures of diagrams with one hidden copy of draw.io. It opens when needed and closes after a while. */
class Previews {
  private pictures = new Map<string, Promise<Picture>>();
  private queue: Job[] = [];
  private busy = false;
  private frame?: { element: HTMLIFrameElement; ready: Promise<void>; close: () => void; receive?: (event: string, id: unknown, data?: string) => void };
  private idle?: ReturnType<typeof setTimeout>;
  private count = 0;
  constructor(private address: string) {}

  draw(xml: string, dark: boolean, format: Format): Promise<Picture> {
    const key = format + (dark ? ' dark ' : ' light ') + xml, known = this.pictures.get(key);
    if (known) return known;
    const picture = new Promise<Picture>((done, fail) => this.queue.push({ key, xml, dark, format, done, fail }));
    if (this.pictures.size > 200) this.pictures.clear();
    this.pictures.set(key, picture);
    // A failure may pass, for example without a connection, so the next request tries again.
    picture.catch(() => { if (this.pictures.get(key) === picture) this.pictures.delete(key); });
    void this.work();
    return picture;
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

  private async picture({ xml, dark, format }: Job): Promise<Picture> {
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
      send(frame.element, { action: 'export', format, theme: dark ? 'dark' : 'light', scale: format === 'png' ? 2 : 1, id });
    });
    const bytes = atob(data.split(',')[1] || '');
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
    this.idle = setTimeout(() => this.frame?.close(), IDLE);
  }
}

const previews = new Map<string, Previews>();
/** SVG for the editor, or a high-resolution PNG for document exports. */
export function drawPreview(address: string, xml: string, dark: boolean, format: Format = 'svg'): Promise<Picture> {
  const known = previews.get(address) || new Previews(address);
  previews.set(address, known);
  return known.draw(xml, dark, format);
}

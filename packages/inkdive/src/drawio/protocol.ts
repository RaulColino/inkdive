// draw.io runs in a frame and talks in JSON messages: https://www.drawio.com/doc/faq/embed-mode

export interface Message { event?: string; xml?: string; data?: string; message?: { id?: unknown } }
/** draw.io's own site, for pages that do not host a copy. */
export const DRAWIO_SITE = 'https://embed.diagrams.net/';
/** The frame keeps its own address and storage, but it cannot navigate the page around it. */
export const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads';

const options = { embed: '1', proto: 'json', offline: '1', plugins: '0', ui: 'min', libraries: '1', noSaveBtn: '1', noExitBtn: '1', lang: 'en' };
/** `address` is a copy of draw.io. Options that it already has, such as `?lang=es`, are kept. */
export function frameAddress(address: string, dark: boolean, more: Record<string, string> = {}): string {
  const url = new URL(address, document.baseURI);
  for (const [name, value] of Object.entries({ ...options, ...more, dark: dark ? '1' : '0' })) if (!url.searchParams.has(name)) url.searchParams.set(name, value);
  return url.href;
}

/** Calls `receive` for messages from this frame only. Returns a function that stops listening. */
export function listen(frame: HTMLIFrameElement, receive: (message: Message) => void): () => void {
  const onMessage = (event: MessageEvent) => {
    if (!event.source || event.source !== frame.contentWindow || typeof event.data !== 'string') return;
    let message: unknown;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message && typeof message === 'object') receive(message as Message);
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}
export function send(frame: HTMLIFrameElement, message: object) {
  // The app serves draw.io from an address of its own, drawio://, which has no origin to name here.
  const { protocol, origin } = new URL(frame.src);
  frame.contentWindow?.postMessage(JSON.stringify(message), /^https?:$/.test(protocol) ? origin : '*');
}

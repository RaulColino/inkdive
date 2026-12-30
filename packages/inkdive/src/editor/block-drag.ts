import type { Editor } from '@tiptap/core';
import { dropPoint } from '@tiptap/pm/transform';
import type { BlockRange } from './block-ranges';
import { dropBlockRangeTransaction, selectionForBlockRange } from './block-ranges';
import { scrollerOf, viewportOf } from './layer';

/** Pointer dragging avoids an OS drag session and keeps behavior consistent in WebKit. */
export function startPointerBlockDrag(editor: Editor, range: BlockRange, target: HTMLButtonElement, event: PointerEvent, callbacks: { click: () => void; start?: () => void }): boolean {
  if (event.button !== 0 || editor.isDestroyed) return false;
  const { view } = editor, originalDoc = view.state.doc;
  const selection = selectionForBlockRange(view.state, range);
  if (!selection) return false;
  event.preventDefault();
  event.stopPropagation();
  const startX = event.clientX, startY = event.clientY, slice = selection.content();
  const scroller = scrollerOf(view.dom), layer = document.createElement('div');
  layer.className = 'inkdive ink-layer';
  layer.dataset.theme = view.dom.closest<HTMLElement>('.inkdive')?.dataset.theme || 'auto';
  const preview = document.createElement('div'), indicator = document.createElement('div');
  preview.className = 'ink-prose ink-block-drag-preview ink-pointer-drag-preview';
  preview.setAttribute('aria-hidden', 'true');
  indicator.className = 'ink-block-drop-indicator';
  indicator.setAttribute('aria-hidden', 'true');
  let dragging = false, finished = false, destination: number | null = null, frame = 0;
  let pointerX = startX, pointerY = startY;

  const position = () => {
    if (!dragging || finished || editor.isDestroyed) return;
    if (view.state.doc !== originalDoc) { cancel(); return; }
    preview.style.transform = 'translate(' + (pointerX + 16) + 'px,' + (pointerY + 12) + 'px)';
    const viewport = viewportOf(scroller);
    if (pointerX < viewport.left || pointerX > viewport.right || pointerY < viewport.top || pointerY > viewport.bottom) {
      destination = null; indicator.hidden = true; return;
    }
    const rect = view.dom.getBoundingClientRect();
    const hit = view.posAtCoords({ left: Math.max(rect.left + 4, Math.min(pointerX, rect.right - 4)), top: pointerY });
    let preamble = 0;
    for (let index = 0; index < originalDoc.childCount; index++) {
      const node = originalDoc.child(index);
      if (!['frontmatter', 'mdxjsEsm'].includes(node.type.name)) break;
      preamble += node.nodeSize;
    }
    destination = hit ? dropPoint(originalDoc, Math.max(hit.pos, preamble), slice) : null;
    if (destination === null || (destination >= range.from && destination <= range.to)) { indicator.hidden = true; return; }
    const coords = view.coordsAtPos(destination);
    const at = originalDoc.resolve(destination);
    const node = view.nodeDOM(at.nodeAfter ? destination : Math.max(0, destination - (at.nodeBefore?.nodeSize || 0)));
    const blockRect = node instanceof HTMLElement ? node.getBoundingClientRect() : rect;
    Object.assign(indicator.style, { left: blockRect.left + 'px', top: Math.max(viewport.top + 2, Math.min(coords.top, viewport.bottom - 3)) + 'px', width: Math.max(80, blockRect.width) + 'px' });
    indicator.hidden = false;
  };
  const autoScroll = () => {
    if (finished || !dragging) return;
    const rect = viewportOf(scroller), moving = scroller || document.scrollingElement;
    if (moving && pointerY > rect.top && pointerY < rect.top + 36) moving.scrollTop -= 12;
    else if (moving && pointerY < rect.bottom && pointerY > rect.bottom - 36) moving.scrollTop += 12;
    position();
    if (!finished) frame = requestAnimationFrame(autoScroll);
  };
  const begin = () => {
    dragging = true; callbacks.start?.();
    let at = range.from, width = 300;
    while (at < range.to) {
      const node = originalDoc.nodeAt(at)!;
      const element = view.nodeDOM(at);
      if (element instanceof HTMLElement) {
        width = Math.max(width, element.getBoundingClientRect().width);
        const clone = element.cloneNode(true) as HTMLElement; clone.style.margin = '0 0 12px'; preview.appendChild(clone);
      }
      at += node.nodeSize;
    }
    preview.style.width = Math.min(width, 660) + 'px';
    layer.append(preview, indicator);
    document.body.append(layer);
    view.dispatch(view.state.tr.setSelection(selection));
    position(); frame = requestAnimationFrame(autoScroll);
  };
  const cleanup = () => {
    if (finished) return;
    finished = true; cancelAnimationFrame(frame); layer.remove();
    document.removeEventListener('pointermove', move, true);
    document.removeEventListener('pointerup', up, true);
    document.removeEventListener('pointercancel', cancel, true);
    document.removeEventListener('keydown', key, true);
    window.removeEventListener('blur', cancel);
    target.removeEventListener('lostpointercapture', cancel);
    if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId);
  };
  const cancel = () => cleanup();
  const move = (next: PointerEvent) => {
    if (next.pointerId !== event.pointerId) return;
    if (next.cancelable) next.preventDefault();
    pointerX = next.clientX; pointerY = next.clientY;
    if (!dragging && Math.hypot(pointerX - startX, pointerY - startY) > 4) begin();
    if (dragging) position();
  };
  const up = (next: PointerEvent) => {
    if (next.pointerId !== event.pointerId) return;
    if (next.cancelable) next.preventDefault();
    if (dragging) { pointerX = next.clientX; pointerY = next.clientY; position(); }
    const insertion = destination, moved = dragging;
    cleanup();
    if (editor.isDestroyed) return;
    if (!moved) { callbacks.click(); return; }
    if (insertion !== null && view.state.doc === originalDoc) {
      const tr = dropBlockRangeTransaction(view.state, range, insertion);
      if (tr) view.dispatch(tr);
    }
    view.focus();
  };
  const key = (next: KeyboardEvent) => { if (next.key === 'Escape') { next.preventDefault(); next.stopPropagation(); cleanup(); } };
  document.addEventListener('pointermove', move, { capture: true, passive: false });
  document.addEventListener('pointerup', up, { capture: true, passive: false });
  document.addEventListener('pointercancel', cancel, true);
  document.addEventListener('keydown', key, true);
  window.addEventListener('blur', cancel);
  target.addEventListener('lostpointercapture', cancel);
  try { target.setPointerCapture(event.pointerId); } catch { /* Document listeners also cover an uncaptured pointer. */ }
  return true;
}

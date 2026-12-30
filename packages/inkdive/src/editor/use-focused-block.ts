import { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { focusedBlockRange } from './block-ranges';
import type { BlockRange } from './block-ranges';
import { scrollerOf, viewportOf } from './layer';

export interface FocusedBlockAnchor { range: BlockRange; left: number; top: number; visible: boolean }

export function useFocusedBlock(editor: Editor | null, enabled: boolean) {
  const [anchor, setAnchor] = useState<FocusedBlockAnchor | null>(null);
  useEffect(() => {
    if (!editor || !enabled) { setAnchor(null); return; }
    const editorElement = editor.view.dom, scroller = scrollerOf(editorElement);
    let frame = 0;
    let reveal = true, lastBlock = -1;
    const measure = () => {
      frame = 0;
      if (editor.isDestroyed) { setAnchor(null); return; }
      const controlsFocused = document.activeElement instanceof Element &&
        !!document.activeElement.closest('.ink-block-grip,.ink-block-actions,.ink-format-bar,.ink-url-popover');
      const range = editor.isFocused || controlsFocused ? focusedBlockRange(editor.state) : null;
      const element = range ? editor.view.nodeDOM(range.from) : null;
      const viewport = viewportOf(scroller);
      if (!range || !(element instanceof HTMLElement)) { lastBlock = -1; setAnchor(null); return; }
      if (range.from !== lastBlock) { reveal = true; lastBlock = range.from; }
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height || rect.bottom <= viewport.top || rect.top >= viewport.bottom) { setAnchor(null); return; }
      const next = { range, left: rect.left - 30, top: Math.max(rect.top + Math.min(Math.max((rect.height - 24) / 2, 0), 6), viewport.top + 4), visible: reveal };
      setAnchor(previous => previous?.range.from === next.range.from && previous.range.to === next.range.to &&
        previous.left === next.left && previous.top === next.top && previous.visible === next.visible ? previous : next);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const show = () => { reveal = true; schedule(); };
    const hide = () => { reveal = false; schedule(); };
    const pointer = (event: PointerEvent) => {
      if (event.buttons || editor.isDestroyed) return;
      const range = focusedBlockRange(editor.state);
      const element = range ? editor.view.nodeDOM(range.from) : null;
      if (!(element instanceof HTMLElement)) { hide(); return; }
      const rect = element.getBoundingClientRect();
      const interacting = event.target instanceof Element && !!event.target.closest('.ink-focused-block-handle,.ink-block-actions');
      const inside = interacting || (event.clientX >= rect.left - 38 && event.clientX <= rect.right + 8 &&
        event.clientY >= rect.top - 6 && event.clientY <= rect.bottom + 6);
      if (reveal !== inside) { reveal = inside; schedule(); }
    };
    editor.on('transaction', schedule); editor.on('focus', show); editor.on('blur', schedule);
    editorElement.addEventListener('pointerdown', show);
    document.addEventListener('pointermove', pointer);
    document.documentElement.addEventListener('pointerleave', hide);
    window.addEventListener('blur', hide); window.addEventListener('focus', show);
    window.addEventListener('scroll', schedule, true); window.addEventListener('resize', schedule);
    document.addEventListener('focusin', schedule); document.addEventListener('focusout', schedule);
    const observer = new ResizeObserver(schedule); observer.observe(editorElement);
    schedule();
    return () => {
      cancelAnimationFrame(frame); observer.disconnect();
      editor.off('transaction', schedule); editor.off('focus', show); editor.off('blur', schedule);
      editorElement.removeEventListener('pointerdown', show);
      document.removeEventListener('pointermove', pointer);
      document.documentElement.removeEventListener('pointerleave', hide);
      window.removeEventListener('blur', hide); window.removeEventListener('focus', show);
      window.removeEventListener('scroll', schedule, true); window.removeEventListener('resize', schedule);
      document.removeEventListener('focusin', schedule); document.removeEventListener('focusout', schedule);
    };
  }, [editor, enabled]);
  return anchor;
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { autoUpdate, computePosition, flip, hide, offset, shift } from '@floating-ui/dom';
import { posToDOMRect } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import { scrollerOf } from './layer';

/** Whether the mouse is still selecting text. The toolbar waits, so it does not get in the way. */
export function useSelecting(editor: Editor | null): boolean {
  const [selecting, setSelecting] = useState(false);
  useEffect(() => {
    if (!editor) return;
    const element = editor.view.dom;
    const start = (event: PointerEvent) => { if (event.button === 0) setSelecting(true); };
    const stop = () => setSelecting(false);
    element.addEventListener('pointerdown', start);
    // Capture, because a control on the page may stop the event.
    for (const name of ['pointerup', 'pointercancel', 'dragend'] as const) window.addEventListener(name, stop, true);
    return () => {
      element.removeEventListener('pointerdown', start);
      for (const name of ['pointerup', 'pointercancel', 'dragend'] as const) window.removeEventListener(name, stop, true);
    };
  }, [editor]);
  return selecting;
}

/** Keeps its content beside the selected text: above it, or below when there is no room. */
export function SelectionPopover({ editor, children }: { editor: Editor; children: ReactNode }) {
  const element = useRef<HTMLDivElement>(null), place = useRef(() => {});
  const { from, to } = editor.state.selection, { doc } = editor.state;
  useLayoutEffect(() => {
    const floating = element.current!, scroller = scrollerOf(editor.view.dom), boundary = scroller || undefined;
    const reference = {
      contextElement: editor.view.dom,
      getBoundingClientRect: () => { const { from, to } = editor.state.selection; return posToDOMRect(editor.view, from, to); },
    };
    let current = true;
    place.current = () => {
      if (editor.isDestroyed) return;
      void computePosition(reference, floating, {
        strategy: 'fixed', placement: 'top',
        middleware: [offset(9), flip({ boundary, padding: 8 }), shift({ boundary, padding: 8, crossAxis: true }), hide({ boundary })],
      }).then(({ x, y, middlewareData }) => {
        if (!current) return;
        // Out of sight along with the text, but still there, so an address being typed is kept.
        const gone = middlewareData.hide?.referenceHidden;
        Object.assign(floating.style, { transform: `translate(${Math.round(x)}px,${Math.round(y)}px)`, opacity: gone ? '0' : '1', pointerEvents: gone ? 'none' : 'auto' });
      });
    };
    const stop = autoUpdate(reference, floating, () => place.current());
    return () => { current = false; stop(); };
  }, [editor]);
  useLayoutEffect(() => place.current(), [from, to, doc]);
  return <div ref={element} className="ink-selection-popover" style={{ opacity: 0 }}>{children}</div>;
}

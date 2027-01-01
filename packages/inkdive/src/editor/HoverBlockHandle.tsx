import { useContext, useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import type { Transaction } from '@tiptap/pm/state';
import { blockRangeAtNode, hoveredBlockAt } from './block-ranges';
import type { BlockRange } from './block-ranges';
import { BlockGrip } from './BlockGrip';
import { HandleFade } from './HandleFade';
import { scrollerOf, viewportOf } from './layer';
import { ViewContext } from './view-context';

interface HoverAnchor {
  range: BlockRange;
  left: number;
  top: number;
}

export function HoverBlockHandle({
  editor,
  enabled,
  pinned,
  hiddenAt,
  onOptions,
  onMoveStart,
}: {
  editor: Editor;
  enabled: boolean;
  pinned: boolean;
  hiddenAt?: number;
  onOptions: (range: BlockRange, button: HTMLButtonElement) => void;
  onMoveStart: () => void;
}) {
  const { labels } = useContext(ViewContext);
  const [anchor, setAnchor] = useState<HoverAnchor | null>(null);
  const rangeRef = useRef<BlockRange>({ from: -1, to: -1 });
  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;
  const activePosRef = useRef(-1);
  const styleRef = useRef<{ left: number; top: number }>({ left: -9999, top: -9999 });

  useEffect(() => {
    if (!enabled || editor.isDestroyed) {
      activePosRef.current = -1;
      setAnchor(null);
      return;
    }
    const editorElement = editor.view.dom;
    const scroller = scrollerOf(editorElement);
    let frame = 0;

    const placeRange = (range: BlockRange | null) => {
      if (!range || editor.isDestroyed) {
        activePosRef.current = -1;
        setAnchor(null);
        return;
      }
      const element = editor.view.nodeDOM(range.from);
      const viewport = viewportOf(scroller);
      if (!(element instanceof HTMLElement)) {
        activePosRef.current = -1;
        setAnchor(null);
        return;
      }
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height || rect.bottom <= viewport.top || rect.top >= viewport.bottom) {
        activePosRef.current = -1;
        setAnchor(null);
        return;
      }
      const next: HoverAnchor = {
        range,
        left: rect.left - 30,
        top: Math.max(rect.top + Math.min(Math.max((rect.height - 24) / 2, 0), 6), viewport.top + 4),
      };
      activePosRef.current = range.from;
      rangeRef.current = range;
      styleRef.current = { left: next.left, top: next.top };
      setAnchor(previous =>
        previous?.range.from === next.range.from &&
        previous.range.to === next.range.to &&
        previous.left === next.left &&
        previous.top === next.top
          ? previous
          : next
      );
    };

    const remeasure = () => {
      frame = 0;
      if (activePosRef.current < 0 || editor.isDestroyed) return;
      placeRange(blockRangeAtNode(editor.state.doc, activePosRef.current));
    };
    const schedule = () => {
      if (!frame && activePosRef.current >= 0) frame = requestAnimationFrame(remeasure);
    };
    const clear = () => {
      if (pinnedRef.current) return;
      activePosRef.current = -1;
      setAnchor(null);
    };
    const onTransaction = ({ transaction }: { transaction: Transaction }) => {
      if (activePosRef.current < 0) return;
      if (transaction.docChanged) {
        const mapped = transaction.mapping.mapResult(activePosRef.current);
        if (mapped.deleted) {
          clear();
          return;
        }
        activePosRef.current = mapped.pos;
      }
      schedule();
    };
    const onPointerMove = (event: PointerEvent) => {
      if (pinnedRef.current || event.buttons !== 0 || editor.isDestroyed) return;
      if (event.target instanceof Element && event.target.closest('.ink-block-drag-handle,.ink-block-actions')) {
        return;
      }
      const editorRect = editorElement.getBoundingClientRect();
      const viewport = viewportOf(scroller);
      if (
        event.clientX < editorRect.left - 44 ||
        event.clientX > editorRect.right + 8 ||
        event.clientY < viewport.top ||
        event.clientY > viewport.bottom
      ) {
        clear();
        return;
      }
      const hit = editor.view.posAtCoords({
        left: Math.max(editorRect.left + 8, Math.min(event.clientX, editorRect.right - 8)),
        top: event.clientY,
      });
      if (!hit) {
        clear();
        return;
      }
      placeRange(hoveredBlockAt(editor.state.doc, hit.pos, hit.inside));
    };

    document.addEventListener('pointermove', onPointerMove);
    document.documentElement.addEventListener('pointerleave', clear);
    window.addEventListener('blur', clear);
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    editor.on('transaction', onTransaction);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointermove', onPointerMove);
      document.documentElement.removeEventListener('pointerleave', clear);
      window.removeEventListener('blur', clear);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      editor.off('transaction', onTransaction);
    };
  }, [editor, enabled]);

  if (!enabled) return null;
  const position = anchor ? { left: anchor.left, top: anchor.top } : styleRef.current;
  const visibleAt = anchor && anchor.range.from !== hiddenAt ? anchor.range.from : -1;
  return (
    <div className="ink-block-drag-handle" style={position}>
      <HandleFade at={visibleAt}>
        <BlockGrip
          editor={editor}
          range={anchor?.range ?? rangeRef.current}
          label={labels.moveBlock}
          onOptions={onOptions}
          onMoveStart={onMoveStart}
        />
      </HandleFade>
    </div>
  );
}

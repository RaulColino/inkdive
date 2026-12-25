import type { Editor } from '@tiptap/core';
import type { BlockRange } from '../lib/block-ranges';
import { startPointerBlockDrag } from '../lib/block-drag';

export function SixDots() {
  return <span className="six-dots" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <i key={index}/>)}</span>;
}

export function BlockGrip({ editor, range, label, onOptions, onMoveStart, className = '' }: {
  editor: Editor;
  range: BlockRange;
  label: string;
  onOptions: (range: BlockRange, button: HTMLButtonElement) => void;
  onMoveStart?: () => void;
  className?: string;
}) {
  return <button type="button" className={'block-grip ' + className} draggable={false} aria-label={label}
    title="Drag to move · click for options"
    onPointerDown={event => {
      const button = event.currentTarget;
      if (!startPointerBlockDrag(editor, range, button, event.nativeEvent, { click: () => onOptions(range, button), start: onMoveStart })) event.preventDefault();
    }}
    onDragStart={event => event.preventDefault()}
    onClick={event => { if (event.detail === 0) onOptions(range, event.currentTarget); }}>
    <SixDots/>
  </button>;
}

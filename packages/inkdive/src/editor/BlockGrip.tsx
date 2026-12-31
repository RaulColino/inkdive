import { useContext } from 'react';
import type { Editor } from '@tiptap/core';
import type { BlockRange } from './block-ranges';
import { startPointerBlockDrag } from './block-drag';
import { ViewContext } from './view-context';

export function SixDots() {
  return <span className="ink-six-dots" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <i key={index}/>)}</span>;
}

export function BlockGrip({ editor, range, label, onOptions, onMoveStart, className = '' }: {
  editor: Editor;
  range: BlockRange;
  label: string;
  onOptions: (range: BlockRange, button: HTMLButtonElement) => void;
  onMoveStart?: () => void;
  className?: string;
}) {
  const { labels } = useContext(ViewContext);
  return <button type="button" className={'ink-block-grip ' + className} draggable={false} aria-label={label}
    title={labels.moveHint}
    onPointerDown={event => {
      const button = event.currentTarget;
      if (!startPointerBlockDrag(editor, range, button, event.nativeEvent, { click: () => onOptions(range, button), start: onMoveStart })) event.preventDefault();
    }}
    onDragStart={event => event.preventDefault()}
    onClick={event => { if (event.detail === 0) onOptions(range, event.currentTarget); }}>
    <SixDots/>
  </button>;
}

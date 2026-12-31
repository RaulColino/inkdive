import { useContext, useEffect, useState } from 'react';
import type { Editor } from '@tiptap/core';
import type { BlockRange } from './block-ranges';
import type { FocusedBlockAnchor } from './use-focused-block';
import { BlockGrip } from './BlockGrip';
import { ViewContext } from './view-context';

export function FocusedBlockHandle({ editor, anchor, onOptions, onMoveStart }: {
  editor: Editor;
  anchor: FocusedBlockAnchor | null;
  onOptions: (range: BlockRange, button: HTMLButtonElement) => void;
  onMoveStart: () => void;
}) {
  const { labels } = useContext(ViewContext);
  const [present, setPresent] = useState<FocusedBlockAnchor | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let frame = 0, nextFrame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (anchor?.visible) {
      setPresent(anchor);
      if (!visible) frame = requestAnimationFrame(() => { nextFrame = requestAnimationFrame(() => setVisible(true)); });
    } else {
      setVisible(false);
      timer = setTimeout(() => setPresent(null), 220);
    }
    return () => { cancelAnimationFrame(frame); cancelAnimationFrame(nextFrame); if (timer) clearTimeout(timer); };
  }, [anchor, visible]);
  if (!present) return null;
  return <div className={'ink-focused-block-handle ink-handle-fade' + (visible ? ' ink-is-visible' : '')}
    aria-hidden={!visible} style={{ left: present.left, top: present.top }}>
    <BlockGrip editor={editor} range={present.range} label={labels.moveFocusedBlock} onOptions={onOptions} onMoveStart={onMoveStart}/>
  </div>;
}

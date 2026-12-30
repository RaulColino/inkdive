import { useLayoutEffect, useState } from 'react';
import type { ReactNode } from 'react';

/**
 * Fades the handle in at each new block, and out when no block is hovered (`at` below zero).
 * Between blocks the handle jumps, so it starts again from transparent instead of moving in full view.
 */
export function HandleFade({ at, children }: { at: number; children: ReactNode }) {
  const [phase, setPhase] = useState<'out' | 'start' | 'in'>('out');
  useLayoutEffect(() => {
    if (at < 0) { setPhase('out'); return; }
    setPhase('start');
    // The second frame makes sure the transparent state was drawn, so there is something to fade from.
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => setPhase('in')); });
    return () => cancelAnimationFrame(frame);
  }, [at]);
  return <div className={'ink-handle-fade' + (phase === 'in' ? ' ink-is-visible' : phase === 'start' ? ' ink-start' : '')}>{children}</div>;
}

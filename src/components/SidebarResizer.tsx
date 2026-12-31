import { useEffect, useRef, useState } from 'react';
import { readStored, writeStored } from '../lib/drafts';

const key = 'inkdive.sidebarWidth', minimum = 240, defaultWidth = 288;
const maximum = () => Math.max(minimum, Math.min(480, window.innerWidth - 480));

export function useSidebarSize() {
  const [preferred, setPreferred] = useState(() => {
    const saved = readStored<unknown>(key, defaultWidth);
    return typeof saved === 'number' && Number.isFinite(saved) ? Math.max(minimum, Math.min(480, saved)) : defaultWidth;
  });
  const [max, setMax] = useState(maximum);
  useEffect(() => {
    const resize = () => setMax(maximum());
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => { writeStored(key, preferred); }, [preferred]);
  return { width: Math.min(preferred, max), max, setWidth: (value: number) => setPreferred(Math.round(Math.max(minimum, Math.min(max, value)))) };
}

export function SidebarResizer({ width, max, setWidth }: ReturnType<typeof useSidebarSize>) {
  const drag = useRef<{ id: number; x: number; width: number } | null>(null);
  const [resizing, setResizing] = useState(false);
  useEffect(() => {
    if (!resizing) return;
    document.body.classList.add('sidebar-resizing');
    return () => document.body.classList.remove('sidebar-resizing');
  }, [resizing]);
  const stop = () => { drag.current = null; setResizing(false); };
  return <div className="sidebar-resizer" role="separator" tabIndex={0} aria-label="Resize sidebar"
    aria-orientation="vertical" aria-controls="workspace-sidebar" aria-valuemin={minimum} aria-valuemax={max} aria-valuenow={width}
    title="Drag or use Left/Right arrow keys to resize. Double-click to reset."
    onPointerDown={event => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.focus();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { id: event.pointerId, x: event.clientX, width };
      setResizing(true);
    }}
    onPointerMove={event => {
      if (drag.current?.id === event.pointerId) setWidth(drag.current.width + event.clientX - drag.current.x);
    }}
    onPointerUp={event => {
      if (drag.current?.id !== event.pointerId) return;
      stop();
      event.currentTarget.releasePointerCapture(event.pointerId);
    }}
    onPointerCancel={stop} onLostPointerCapture={stop}
    onDoubleClick={() => setWidth(defaultWidth)}
    onKeyDown={event => {
      const step = event.shiftKey ? 50 : 10;
      const next = event.key === 'ArrowLeft' ? width - step : event.key === 'ArrowRight' ? width + step
        : event.key === 'Home' ? minimum : event.key === 'End' ? max : undefined;
      if (next === undefined) return;
      event.preventDefault();
      setWidth(next);
    }}/>;
}

import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';

export type Theme = 'auto' | 'light' | 'dark';

/** Menus and handles use viewport positions, which a transformed parent on the page would shift. So they live in <body>. */
export function Layer({ theme, children }: { theme: Theme; children: ReactNode }) {
  return createPortal(<div className="inkdive ink-layer" data-theme={theme}>{children}</div>, document.body);
}

/** The element that scrolls around `element`, or `null` when the page itself scrolls. */
export function scrollerOf(element: Element): HTMLElement | null {
  for (let parent = element.parentElement; parent && parent !== document.body && parent !== document.documentElement; parent = parent.parentElement) {
    if (/auto|scroll|overlay/.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return null;
}
export function viewportOf(scroller: HTMLElement | null) {
  if (scroller) return scroller.getBoundingClientRect();
  return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
}

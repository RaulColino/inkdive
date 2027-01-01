import { createContext } from 'react';
import { defaultLabels } from '../labels';
import type { EditorLabels } from '../labels';
import type { Theme } from './layer';

/** Turns an image path from the page into something the browser can load. */
export type LoadImage = (src: string) => string | Promise<string>;

/** What the blocks on a page need from the editor around them. */
export const ViewContext = createContext<{ source: () => void; loadImage?: LoadImage; drawio?: string; theme: Theme; labels: EditorLabels }>({ source: () => {}, theme: 'auto', labels: defaultLabels });

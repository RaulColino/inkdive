import { useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { NodeViewWrapper } from '@tiptap/react';
import type { NodeViewProps } from '@tiptap/react';
import type { Editor } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';
import { FileCode2, TriangleAlert, Workflow } from 'lucide-react';
import type { Theme } from '../editor/layer';
import { ViewContext } from '../editor/view-context';
import { Description, oneLine } from '../editor/Description';
import { settingOf, withSetting } from '../engine/diagrams';
import { DiagramEditor } from './DiagramEditor';
import { DrawingError, drawPreview } from './preview';
import type { Picture } from './preview';
import { describe, widthOf } from './xml';

/** Diagrams that were just inserted, and open for editing as soon as they appear. */
const inserted = new WeakSet<Node>();
export function insertDiagram(editor: Editor) {
  const node = editor.schema.nodes.drawio.create();
  inserted.add(node);
  editor.view.dispatch(editor.state.tr.replaceSelectionWith(node).scrollIntoView());
}

/**
 * The description of a diagram is the setting `alt="…"` on its first line, and a setting ends at the next straight quote.
 * So a straight quote that is typed or pasted becomes a curly one: “ in front of a word, and ” behind it.
 */
export const withCurlyQuotes = (text: string) => oneLine(text).replace(/"/g, (_quote, at: number, whole: string) => at && !/[\s([{¿¡«“‘'–—-]/.test(whole[at - 1]) ? '”' : '“');

const light = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: light)') : undefined;
const watchSystem = (changed: () => void) => { light?.addEventListener('change', changed); return () => light?.removeEventListener('change', changed); };
function useDark(theme: Theme) {
  const systemIsLight = useSyncExternalStore(watchSystem, () => !!light?.matches);
  return theme === 'auto' ? !systemIsLight : theme === 'dark';
}

export function DiagramBlock({ node, selected, editor, getPos, updateAttributes }: NodeViewProps) {
  const { drawio, source, theme, labels } = useContext(ViewContext), dark = useDark(theme);
  const value = String(node.attrs.value), empty = !value.trim();
  const [editing, setEditing] = useState(() => !!drawio && inserted.has(node));
  const [picture, setPicture] = useState<Picture>(), [problem, setProblem] = useState<Error>();
  const error = problem instanceof DrawingError ? labels[problem.reason] : problem?.message;
  // Without a description from a person, the words in the drawing describe it.
  const description = settingOf(node.attrs.meta, 'alt') ?? '', alt = useMemo(() => describe(value, labels), [value, labels]);
  useEffect(() => { inserted.delete(node); }, []);
  useEffect(() => {
    // While draw.io is open on top, the picture can wait.
    if (!drawio || empty || editing) return;
    let active = true;
    setProblem(undefined);
    drawPreview(drawio, value, dark).then(result => { if (active) setPicture(result); }, problem => { if (active) { setPicture(undefined); setProblem(problem); } });
    return () => { active = false; };
  }, [drawio, value, dark, editing, empty]);

  return <NodeViewWrapper className={'ink-diagram' + (selected ? ' ink-selected' : '')} contentEditable={false} onDoubleClick={() => { if (drawio && !editing) setEditing(true); }}>
    {drawio && picture && !empty && !error
      ? <img src={picture.src} alt={description.trim() || alt} width={widthOf(node.attrs.meta) || Math.ceil(picture.width)} draggable={false}/>
      : <div className="ink-diagram-empty">
        {error ? <TriangleAlert size={16}/> : <Workflow size={16}/>}
        <span role={error ? 'alert' : undefined}>{error || (empty ? labels.emptyDiagram : drawio ? labels.drawingDiagram : labels.drawioDiagram)}</span>
        <button type="button" className="ink-diagram-source" onClick={source}><FileCode2 size={13}/>{labels.editSource}</button>
      </div>}
    {/* The description is about what the drawing shows, so the picture that was made of the drawing stays. */}
    <Description editor={editor} getPos={getPos} value={description} onChange={text => updateAttributes({ meta: withSetting(node.attrs.meta, 'alt', text || undefined) })}
      name={labels.diagramDescription} hint={labels.diagramDescriptionHint} clean={withCurlyQuotes}/>
    {/* A picture that was made of the drawing, named as `png=…` on its first line, no longer shows it. */}
    {editing && drawio && <DiagramEditor address={drawio} dark={dark} theme={theme} value={value} onChange={next => updateAttributes({ value: next, meta: withSetting(node.attrs.meta, 'png', undefined) })} onClose={() => setEditing(false)}/>}
  </NodeViewWrapper>;
}

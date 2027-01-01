import { useContext, useEffect, useId, useMemo, useReducer, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { EditorContent, NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor } from '@tiptap/react';
import type { NodeViewProps } from '@tiptap/react';
import type { Editor, JSONContent } from '@tiptap/core';
import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin } from '@tiptap/pm/state';
import { moveBlockTransaction } from './blocks';
import { moveBlockRangeTransaction, selectedBlockRange } from './block-ranges';
import type { BlockRange } from './block-ranges';
import type { HandleVisibility } from './handles';
import { Layer } from './layer';
import type { Theme } from './layer';
import { BlockGrip } from './BlockGrip';
import { HoverBlockHandle } from './HoverBlockHandle';
import { useFocusedBlock } from './use-focused-block';
import { FocusedBlockHandle } from './FocusedBlockHandle';
import { SelectionPopover, useSelecting } from './SelectionPopover';
import { defaultLabels } from '../labels';
import type { EditorLabels } from '../labels';
import { withAttribute } from '../engine/attributes';
import { diagramNodes, diagramOf, outdatedPngs } from '../engine/diagrams';
import { sourceBlocks } from '../engine/extensions';
import type { Engine, Snapshot } from '../engine';
import '@tiptap/starter-kit';
import '@tiptap/extension-heading';
import '@tiptap/extension-code-block';
import '@tiptap/extension-list';
import '@tiptap/extension-table';
import '@tiptap/extension-link';
import '@tiptap/extension-image';
import { Blocks, Bold, Italic, Strikethrough, Code2, Link2, ChevronDown, Heading1, Heading2, Heading3, Type, List, ListOrdered, ListTodo, Quote, Minus, Table2, ImagePlus, Plus, Ellipsis, FileCode2, Info, Check, TriangleAlert, CircleAlert, Copy, PanelsTopLeft, LayoutGrid, Workflow, ArrowUpRight, ArrowUp, ArrowDown, X, Undo2, Redo2 } from 'lucide-react';
import { caretNear, replaceDocument } from './replace-document';
import { ViewContext } from './view-context';
import type { LoadImage } from './view-context';
import { Description, isComposing } from './Description';
import { sendAtCaret, Uploads, uploadsIn } from './uploads';
import type { UploadHost, UploadImage, UploadProblem } from './uploads';
import { DiagramBlock, insertDiagram } from '../drawio/DiagramBlock';

export interface EditorDocument { path: string; source: string; mode: 'visual' | 'source' }
const syntaxError=(error:unknown)=>error instanceof Error?error.message:String(error);
function isSafeUrl(raw: string, kind: 'link' | 'image'): boolean {
  const cleaned = raw.trim().replace(/[\u0000-\u001f\u007f\s]+/g, '');
  const match = cleaned.match(/^([a-z][a-z0-9+.-]*):/i);
  if (!match) return true;
  const scheme = match[1].toLowerCase();
  if (scheme === 'javascript' || scheme === 'vbscript') return false;
  if (scheme === 'data') return kind === 'image' && /^data:image\//i.test(cleaned);
  return true;
}

const getAttr = (node:NodeViewProps['node'], name:string) => (node.attrs.attributes || []).find((a:any)=>a.type==='mdxJsxAttribute' && a.name===name)?.value || '';
function setAttr(props:NodeViewProps, name:string, value:string) {
  props.updateAttributes({attributes:withAttribute(props.node.attrs.attributes||[],name,value)});
}
function SourceBlock({node}:NodeViewProps) {
  const {source:openSource,labels}=useContext(ViewContext);
  const [expanded,setExpanded]=useState(false);
  const names:Record<string,string>={frontmatter:labels.frontmatter,mdxjsEsm:labels.importsAndExports,mdxFlowExpression:labels.mdxExpression,verbatim:labels.preservedSource,mdxJsxFlowElement:labels.customComponent};
  const source=String(node.attrs.value);
  return <NodeViewWrapper className="ink-source-block" contentEditable={false}>
    <button type="button" className="ink-source-block-label" onClick={()=>setExpanded(!expanded)}><FileCode2 size={13}/>{names[node.type.name] || labels.mdxSource}<ChevronDown size={12} className={expanded?'ink-rotate':''}/></button>
    <button type="button" className="ink-source-block-edit" onClick={openSource}>{labels.editSource} <ArrowUpRight size={12}/></button>
    {expanded && <pre>{source}</pre>}
  </NodeViewWrapper>;
}
function CodeBlock(props:NodeViewProps) {
  const {labels}=useContext(ViewContext);
  const [copied,setCopied]=useState(false);
  const languages=['','typescript','javascript','tsx','jsx','json','bash','python','rust','css','html','sql','text'],language=props.node.attrs.language||'';
  return <NodeViewWrapper className="ink-code-block">
    <div className="ink-code-header" contentEditable={false}>
      <select name="language" aria-label={labels.codeLanguage} value={language} onChange={e=>props.updateAttributes({language:e.target.value})}>
        {(languages.includes(language)?languages:[...languages,language]).map(l=><option key={l} value={l}>{l || labels.plainText}</option>)}
      </select>
      <button type="button" className="ink-icon-button" title={copied?labels.copied:labels.copyCode} aria-label={labels.copyCode} onClick={async()=>{try{await navigator.clipboard.writeText(props.node.textContent);setCopied(true);setTimeout(()=>setCopied(false),1500);}catch{setCopied(false);}}}>{copied?<Check size={13}/>:<Copy size={13}/>}</button>
    </div>
    <div className="ink-code-pre"><NodeViewContent/></div>
  </NodeViewWrapper>;
}
function ImageBlock({node,editor,getPos,updateAttributes}:NodeViewProps) {
  const {loadImage,labels}=useContext(ViewContext);
  const [src,setSrc]=useState(''),[missing,setMissing]=useState('');
  useEffect(()=>{
    let active=true; const value=String(node.attrs.src || '');
    setSrc('');setMissing('');
    if(!value)return;
    const direct=/^(https?:|data:)/.test(value)||!loadImage;
    Promise.resolve(direct?value:loadImage(value)).then(url=>{if(active)setSrc(url);}).catch(()=>{if(active)setMissing(value);});
    return ()=>{active=false;};
  },[node.attrs.src,loadImage]);
  return <NodeViewWrapper as="figure" className="ink-image-block" contentEditable={false}>{src&&!missing?<img src={src} onError={()=>setMissing(node.attrs.src)} alt={node.attrs.alt || ''}/>:<div className="ink-image-missing">{missing?labels.imageNotFound(missing):labels.loadingImage}</div>}
    {/* The page reads an image without a description as `alt: null`, so that is what an emptied field writes: the image is then as it was. */}
    <Description as="figcaption" editor={editor} getPos={getPos} value={node.attrs.alt || ''} onChange={alt=>updateAttributes({alt:alt||null})} name={labels.imageDescription} hint={labels.imageDescriptionMissing} needed/>
  </NodeViewWrapper>;
}
function ComponentBlock(props:NodeViewProps) {
  const {node,selected}=props,{labels}=useContext(ViewContext);
  const [settings,setSettings]=useState(false),[activeTab,setActiveTab]=useState(0);
  const name=node.type.name,custom=!['Callout','Cards','Card','Tabs','Tab'].includes(name);
  const type=getAttr(node,'type') || 'info';
  const label=getAttr(node,'href');
  const icons:Record<string,ReactNode>={info:<Info size={17}/>,warn:<TriangleAlert size={17}/>,error:<CircleAlert size={17}/>,success:<Check size={17}/>};
  const tabNames:string[]=[]; node.forEach(child=>tabNames.push(child.firstChild?.textContent || labels.tab));
  return <NodeViewWrapper className={'ink-component ink-'+(custom?'custom':name.toLowerCase())+(selected?' ink-selected':'')} data-tab={activeTab}>
    {custom && <span className="ink-custom-name" contentEditable={false}>{name}</span>}
    {name==='Callout' && <button type="button" className={'ink-callout-icon ink-'+type} title={labels.changeCalloutType} aria-label={labels.changeCalloutType} contentEditable={false} onClick={()=>{const types=['info','warn','error','success'];setAttr(props,'type',types[(types.indexOf(type)+1)%types.length]);}}>{icons[type] || icons.info}</button>}
    {(name==='Card' || name==='Callout') && <button type="button" contentEditable={false} className="ink-component-settings ink-icon-button" title={labels.componentProperties} aria-label={labels.componentProperties} onClick={()=>setSettings(!settings)}><Ellipsis size={15}/></button>}
    {settings && <div contentEditable={false} className="ink-component-props">
      <label>{name==='Card'?labels.linkDestination:labels.calloutType}<input name={name==='Card'?'href':'type'} value={typeof label==='string' && name==='Card'?label:String(type)} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}} onChange={e=>setAttr(props,name==='Card'?'href':'type',e.target.value)}/></label>
      <button type="button" onClick={()=>setSettings(false)} className="ink-icon-button" aria-label={labels.closeProperties}><X size={13}/></button>
    </div>}
    {name==='Tabs' && <div className="ink-tab-labels" contentEditable={false}>{tabNames.map((text,i)=><button type="button" className={activeTab===i?'ink-active':''} key={i} onClick={()=>setActiveTab(i)}>{text}</button>)}</div>}
    <NodeViewContent className={'ink-component-content '+(name==='Tabs'?'ink-tabs-content':'')}/>
    {name==='Card' && <ArrowUpRight className="ink-card-arrow" size={16}/>}
  </NodeViewWrapper>;
}

function extensions(engine:Engine,uploads:UploadHost,labels:{current:EditorLabels}) {
  const checkboxLabel=({textContent}:ProseMirrorNode)=>textContent?labels.current.taskCheckbox(textContent):labels.current.emptyTaskCheckbox;
  const nodes=engine.extensions().map(extension=>{
    if(extension.name==='taskItem') return extension.configure({a11y:{checkboxLabel}});
    if(extension.name==='codeBlock') return extension.extend({addNodeView:()=>ReactNodeViewRenderer(CodeBlock)});
    if(extension.name==='image') return extension.extend({addNodeView:()=>ReactNodeViewRenderer(ImageBlock)});
    if(engine.specs.has(extension.name)) return extension.extend({addNodeView:()=>ReactNodeViewRenderer(ComponentBlock)});
    if(extension.name==='drawio') return extension.extend({addNodeView:()=>ReactNodeViewRenderer(DiagramBlock)});
    if(sourceBlocks.includes(extension.name)) return extension.extend({addNodeView:()=>ReactNodeViewRenderer(SourceBlock)});
    return extension;
  });
  return [...nodes,Uploads(uploads),Extension.create({name:'inkdivePreamble',addProseMirrorPlugins:()=>[new Plugin({filterTransaction(tr,state){
    if(!tr.docChanged||tr.getMeta('preventUpdate'))return true;
    if(state.doc.firstChild?.type.name==='frontmatter'&&tr.doc.firstChild?.type.name!=='frontmatter')return false;
    let valid=true;tr.doc.forEach((node,offset)=>{if(node.type.name==='frontmatter'&&offset!==0)valid=false;});return valid;
  }})]})];
}
/** Built-in actions have an `id` in lower case. The `id` of a component is its name, which starts with a capital letter. */
interface Action { id:string; label:string; icon:ReactNode; keywords?:string; run:(editor:Editor)=>void }
const fence=String.fromCharCode(96).repeat(3);
function fragment(engine:Engine,source:string):JSONContent[] {return engine.parse(source).doc.content || [];}
const componentIcons:Record<string,ReactNode>={Callout:<Info size={16}/>,Cards:<LayoutGrid size={16}/>,Tabs:<PanelsTopLeft size={16}/>};
const createActions=(engine:Engine,diagrams:boolean,labels:EditorLabels):Action[]=>[
  {id:'body',label:labels.body,icon:<Type size={16}/>,run:e=>{e.chain().focus().setParagraph().run();}},
  {id:'heading1',label:labels.heading(1),icon:<Heading1 size={16}/>,run:e=>{e.chain().focus().toggleHeading({level:1}).run();}},
  {id:'heading2',label:labels.heading(2),icon:<Heading2 size={16}/>,run:e=>{e.chain().focus().toggleHeading({level:2}).run();}},
  {id:'heading3',label:labels.heading(3),icon:<Heading3 size={16}/>,run:e=>{e.chain().focus().toggleHeading({level:3}).run();}},
  {id:'bulletedList',label:labels.bulletedList,icon:<List size={16}/>,run:e=>{e.chain().focus().toggleBulletList().run();}},
  {id:'numberedList',label:labels.numberedList,icon:<ListOrdered size={16}/>,run:e=>{e.chain().focus().toggleOrderedList().run();}},
  {id:'checklist',label:labels.checklist,icon:<ListTodo size={16}/>,run:e=>{e.chain().focus().toggleTaskList().run();}},
  {id:'quote',label:labels.quote,icon:<Quote size={16}/>,run:e=>{e.chain().focus().toggleBlockquote().run();}},
  {id:'codeBlock',label:labels.codeBlock,icon:<Code2 size={16}/>,run:e=>{e.chain().focus().insertContent(fragment(engine,fence+'typescript\n'+labels.codeExample+'\n'+fence)).run();}},
  {id:'divider',label:labels.divider,icon:<Minus size={16}/>,run:e=>{e.chain().focus().setHorizontalRule().run();}},
  {id:'table',label:labels.table,icon:<Table2 size={16}/>,run:e=>{e.chain().focus().insertTable({rows:3,cols:3,withHeaderRow:true}).run();}},
  ...diagrams?[{id:'diagram',label:labels.diagram,icon:<Workflow size={16}/>,run:insertDiagram}]:[],
  ...[...engine.specs.values()].filter(spec=>spec.template).map((spec):Action=>({id:spec.name,label:spec.name,icon:componentIcons[spec.name]||<Blocks size={16}/>,run:e=>{e.chain().focus().insertContent(fragment(engine,spec.template!)).run();}})),
];
/** Actions with this text in the name that people see. Accents are optional, so "codigo" also finds "código". */
const matching=(actions:Action[],query:string)=>{
  const typed=query.normalize().toLowerCase();
  return actions.filter(({label})=>{const name=label.normalize().toLowerCase();return name.includes(typed)||name.normalize('NFD').replace(/\p{M}/gu,'').includes(typed);});
};
type Slash={from:number;to:number;query:string;x:number;y:number;index:number};
export interface DocumentEditorProps {
  document: EditorDocument;
  engine: Engine;
  onChange: (source: string) => void;
  onMode: (mode: 'visual' | 'source') => void;
  /** Only the active editor shows its toolbars. */
  active: boolean;
  handleVisibility: HandleVisibility;
  loadImage?: LoadImage;
  /** Stores an image that is chosen, pasted, or dropped. Without it, the toolbar asks for an address, and pasting and dropping are left to the browser. */
  uploadImage?: UploadImage;
  /** Called with the number of images that are on their way into the page, after each change of it. */
  onUploadsChange?: (pending: number) => void;
  /** Address of the draw.io editor. Without it, diagrams are kept but cannot be shown. */
  drawio?: string;
  theme?: Theme;
  /** Default: English. */
  labels?: EditorLabels;
  /** Sits in a page next to other content, instead of filling a window. */
  embedded?: boolean;
  /** Shown at the end of the bottom toolbar. */
  status?: ReactNode;
}
export function DocumentEditor({ document, engine, onChange, onMode, active, handleVisibility, loadImage, uploadImage, onUploadsChange, drawio, theme = 'auto', labels = defaultLabels, embedded = false, status }: DocumentEditorProps) {
  const mdxFile = /\.mdx?$/i.test(document.path);
  const { parse, serialize } = engine;
  const actions = useMemo(() => createActions(engine, !!drawio, labels), [engine, drawio, labels]);
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  const initial = useMemo(() => {
    try { return mdxFile ? parse(document.source) : null; } catch { return null; }
  }, []);
  const initialContent = useMemo(() => initial?.doc || { type: 'doc', content: [{ type: 'paragraph' }] }, [initial]);
  const snapshot = useRef<Snapshot | undefined>(initial?.snapshot);
  const loaded = useRef(!!initial);
  const emitted = useRef(document.source);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  // The text as it was last typed in source view, until this view has read it.
  const typed = useRef<string | undefined>(undefined);
  const editSource = (text: string) => { typed.current = text; onChange(text); };
  const labelsRef = useRef(labels);
  labelsRef.current = labels;
  const [, refresh] = useReducer(v => v + 1, 0);
  const [error, setError] = useState(initial || !mdxFile ? '' : labels.sourceOnly);
  const [menu, setMenu] = useState<string | null>(null);
  const [slash, setSlash] = useState<Slash | null>(null);
  const [url, setUrl] = useState('');
  const [alt, setAlt] = useState('');
  const altHint = useId();
  const slashRef = useRef(slash);
  slashRef.current = slash;
  const editorRef = useRef<Editor | null>(null);
  const [blockMenu, setBlockMenu] = useState<{ x: number; y: number; range: BlockRange } | null>(null);
  const [linkMode, setLinkMode] = useState<'link' | 'image' | null>(null);
  const [notice, setNotice] = useState<UploadProblem | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploads = useRef<UploadHost>({ ready: false, labels, notice: setNotice }).current;
  const reported = useRef(0);
  const onUploadsRef = useRef(onUploadsChange);
  onUploadsRef.current = onUploadsChange;
  // An image can only arrive while this view has the text of the page: not after an edit in source view, and not while the text cannot be read.
  uploads.upload = uploadImage;
  uploads.labels = labels;
  uploads.ready = !error && (document.mode === 'visual' || document.source === emitted.current);
  const editorExtensions = useMemo(() => extensions(engine, uploads, labelsRef), []);
  const editorProps = useMemo(() => ({
    attributes: { class: 'ink-prose', spellcheck: 'false', 'aria-label': labels.documentEditor },
    handleKeyDown(view: Editor['view'], event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        const selection = view.state.selection;
        let position = selection.$from.depth ? selection.$from.before(1) : selection.from;
        for (let depth = selection.$from.depth; depth > 0; depth--) {
          if (['listItem', 'taskItem'].includes(selection.$from.node(depth).type.name)) {
            position = selection.$from.before(depth);
            break;
          }
        }
        const tr = moveBlockTransaction(view.state, position, event.key === 'ArrowUp' ? -1 : 1);
        if (tr) {
          view.dispatch(tr);
          event.preventDefault();
          return true;
        }
      }
      const state = slashRef.current;
      if (!state) return false;
      const matches = matching(actionsRef.current, state.query);
      if (event.key === 'Escape') {
        setSlash(null);
        return true;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setSlash({ ...state, index: (state.index + (event.key === 'ArrowDown' ? 1 : -1) + Math.max(matches.length, 1)) % Math.max(matches.length, 1) });
        return true;
      }
      if (event.key === 'Enter' && matches.length && editorRef.current) {
        event.preventDefault();
        view.dispatch(view.state.tr.delete(state.from, state.to));
        setSlash(null);
        matches[state.index % matches.length].run(editorRef.current);
        return true;
      }
      return false;
    },
  }), [labels.documentEditor]);
  const editor = useEditor({
    extensions: editorExtensions,
    content: initialContent,
    immediatelyRender: true,
    editorProps,
    onUpdate({ editor: e }) {
      try {
        const source = serialize(e.getJSON(), snapshot.current);
        emitted.current = source;
        onChangeRef.current(source);
        setError('');
      } catch (ex) {
        setError(syntaxError(ex));
      }
      const { $from, empty } = e.state.selection;
      const text = $from.parent.textContent.slice(0, $from.parentOffset);
      const query = text.slice(1);
      // Not every letter is \w. Others, such as "ó", keep the menu open while something matches.
      if (empty && $from.parent.type.name === 'paragraph' && text.startsWith('/') && (/^[\w ]*$/.test(query) || matching(actionsRef.current, query).length)) {
        const rect = e.view.coordsAtPos($from.pos);
        setSlash({ from: $from.start(), to: $from.pos, query, x: Math.min(rect.left, window.innerWidth - 240), y: Math.min(rect.bottom + 8, window.innerHeight - 340), index: 0 });
      } else {
        setSlash(null);
      }
    },
    onTransaction: () => refresh(),
  });
  editorRef.current = editor;
  useEffect(()=>{if(editor)editor.view.dispatch(editor.state.tr.setSelection(caretNear(editor.state.doc,0)));},[editor]);
  const selecting=useSelecting(editor);
  const focusedAnchor=useFocusedBlock(editor,active&&document.mode==='visual'&&!error&&handleVisibility.focused);
  useEffect(()=>{
    if(document.mode!=='visual'||!editor)return;
    // `loaded` turns true once any version of this page has parsed. Without it, a page that was broken
    // when opened would reload after every keystroke and lose the caret.
    if(document.source===emitted.current&&loaded.current){setError('');return;}
    try {
      let source=document.source,parsed=parse(source);
      // A drawing that someone changed by hand in source view is not the one in the picture that its first line names.
      // Text from elsewhere is left as it is: a file that changed on disk may have a new picture at the same path.
      const outdated=source===typed.current?outdatedPngs(diagramNodes(editor.getJSON()).map(diagramOf),diagramNodes(parsed.doc).map(diagramOf)):[];
      if(outdated.length){source=outdated.reduce((text,index)=>engine.withDiagramPng(text,index,undefined),source);parsed=parse(source);}
      snapshot.current=parsed.snapshot;emitted.current=source;typed.current=undefined;replaceDocument(editor,parsed.doc);loaded.current=true;setError('');
      if(source!==document.source)onChangeRef.current(source);
    }
    catch(ex){setError(syntaxError(ex));}
  },[document.source,document.mode,editor]);
  useEffect(()=>{if(!active)setMenu(null);},[active]);
  // After the page has reported its text, so that the text with an image is there before the count says that it arrived.
  const sending=editor?uploadsIn(editor.state):0;
  useEffect(()=>{if(sending!==reported.current)onUploadsRef.current?.(reported.current=sending);},[sending]);
  useEffect(()=>{uploads.closed=false;return()=>{uploads.closed=true;if(reported.current)onUploadsRef.current?.(reported.current=0);};},[]);
  useEffect(()=>{setBlockMenu(null);},[handleVisibility.hover,handleVisibility.options,handleVisibility.focused,document.mode,active]);
  useEffect(()=>{
    const close=(e:MouseEvent)=>{if(!(e.target as HTMLElement).closest('.ink-editor-popover,.ink-insert-dock,.ink-format-bar,.ink-block-drag-handle')){setMenu(null);setLinkMode(null);setBlockMenu(null);}};
    window.addEventListener('mousedown',close);return()=>window.removeEventListener('mousedown',close);
  },[]);
  useEffect(()=>{
    if(!active)return;
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){setMenu(null);setLinkMode(null);setBlockMenu(null);setSlash(null);}};
    window.addEventListener('keydown',escape);return()=>window.removeEventListener('keydown',escape);
  },[active]);
  if (!editor) return null;
  const wordCount = () => document.source.replace(/---[\s\S]*?---/, '').trim().split(/\s+/).filter(Boolean).length;
  const selection = editor.state.selection;
  const selectedRange = selectedBlockRange(editor.state);
  const canFormat=!selection.empty&&!(selection instanceof NodeSelection&&['drawio',...sourceBlocks].includes(selection.node.type.name));
  const showBlockOptions=(range:BlockRange,element:HTMLButtonElement)=>{
    const rect=element.getBoundingClientRect();
    setBlockMenu(previous=>previous?null:{x:Math.min(rect.left,window.innerWidth-175),y:Math.min(rect.bottom+5,window.innerHeight-95),range});
  };
  const button=(label:string,icon:ReactNode,run:()=>void,selected=false)=><button type="button" className={'ink-tool-button'+(selected?' ink-active':'')} aria-label={label} title={label} onMouseDown={e=>e.preventDefault()} onClick={run}>{icon}</button>;
  const run=(action:Action)=>{setMenu(null);action.run(editor);};
  const actionList=(ids:string[])=>actions.filter(a=>ids.includes(a.id)).map(a=><button type="button" role="menuitem" key={a.id} onMouseDown={e=>e.preventDefault()} onClick={()=>run(a)}>{a.icon}<span>{a.label}</span></button>);
  const componentNames=[...engine.specs.values()].filter(spec=>spec.template).map(spec=>spec.name);
  const setLink = () => {
    const trimmed = url.trim();
    if (linkMode === 'image') {
      if (trimmed && isSafeUrl(trimmed, 'image')) editor.chain().focus().setImage({ src: trimmed, alt: alt.trim() }).run();
    } else if (!trimmed) {
      editor.chain().focus().unsetLink().run();
    } else if (isSafeUrl(trimmed, 'link')) {
      editor.chain().focus().extendMarkRange('link').setLink({ href: trimmed }).run();
    }
    setLinkMode(null);
    setUrl('');
    setAlt('');
  };
  // While a word of a description is being composed, as in Japanese, Enter only accepts that word.
  const linkKeys=(e:ReactKeyboardEvent)=>{if(e.key==='Enter'&&!(linkMode==='image'&&isComposing(e))){e.preventDefault();setLink();}if(e.key==='Escape')setLinkMode(null);};
  const visual=active&&document.mode==='visual'&&!error;
  return <ViewContext.Provider value={{source:()=>onMode('source'),loadImage,drawio,theme,labels}}><div className={'inkdive'+(embedded?' ink-embedded':'')} data-theme={theme}>
    {notice&&<div className="ink-notice ink-upload-notice" role="alert"><span>{notice.reason==='uploadFailed'?labels.uploadFailed(notice.detail):labels[notice.reason]}</span><button type="button" onClick={()=>setNotice(null)}>{labels.dismiss}</button></div>}
    <div className="ink-document-content" hidden={document.mode!=='visual'}>
      {error?<div className="ink-parse-error"><TriangleAlert size={18}/><div><strong>{labels.brokenPage}</strong><p>{error}</p><button type="button" onClick={()=>onMode('source')}>{labels.openSource}</button></div></div>:<EditorContent editor={editor}/>}
    </div>
    <div className="ink-source-editor" hidden={document.mode!=='source'}>
      <div className="ink-source-caption"><FileCode2 size={14}/>{document.path}<span>{labels.mdxSource}</span>{embedded&&mdxFile&&<button type="button" className="ink-visual-button" onClick={()=>onMode('visual')}>{labels.visualEditing}</button>}</div>
      <textarea name="source" aria-label={labels.mdxSource} value={document.source} spellCheck={false} onChange={e=>{editSource(e.target.value);if(!mdxFile)return;try{parse(e.target.value);setError('');}catch(ex){setError(syntaxError(ex));}}} onKeyDown={e=>{if(e.key==='Tab'){e.preventDefault();const el=e.currentTarget,at=el.selectionStart;const next=el.value.slice(0,at)+'  '+el.value.slice(el.selectionEnd);editSource(next);requestAnimationFrame(()=>{el.selectionStart=el.selectionEnd=at+2;});}}}/>
      {error&&<div className="ink-source-error"><TriangleAlert size={14}/>{error}</div>}
    </div>
    {visual&&<>
      <div className="ink-bottom">
      <div className="ink-insert-dock" role="toolbar" aria-label={labels.insertTools}>
        {button(labels.insertTable,<Table2 size={17}/>,()=>run(actions.find(a=>a.id==='table')!))}
        {button(labels.insertImage,<ImagePlus size={17}/>,()=>{if(uploadImage)fileInput.current?.click();else{setUrl('');setAlt('');setLinkMode('image');}})}
        {uploadImage&&<input ref={fileInput} name="image" type="file" accept="image/*" multiple hidden onChange={e=>{sendAtCaret(editor.view,[...e.target.files||[]],uploads);e.target.value='';editor.view.focus();}}/>}
        <div className="ink-toolbar-menu-anchor"><button type="button" className={'ink-dock-menu-button'+(menu==='list'?' ink-active':'')} aria-label={labels.list} title={labels.lists} onMouseDown={e=>e.preventDefault()} onClick={()=>setMenu(menu==='list'?null:'list')}><List size={18}/><ChevronDown size={10}/></button>
          {menu==='list'&&<div className="ink-editor-popover ink-bottom-menu" role="menu">{actionList(['bulletedList','numberedList','checklist'])}</div>}</div>
        <i/>
        <div className="ink-toolbar-menu-anchor"><button type="button" className={'ink-dock-menu-button'+(menu==='insert'?' ink-active':'')} aria-label={labels.insertBlock} title={labels.insertBlock} onMouseDown={e=>e.preventDefault()} onClick={()=>setMenu(menu==='insert'?null:'insert')}><Plus size={19}/><ChevronDown size={10}/></button>
          {menu==='insert'&&<div className="ink-editor-popover ink-bottom-menu ink-insert-menu" role="menu">{actionList(['body','heading1','heading2','heading3'])}<hr/>{actionList(['quote','codeBlock','diagram','divider'])}<hr/>{actionList(componentNames)}</div>}</div>
        <div className="ink-toolbar-menu-anchor">{button(labels.moreTools,<Ellipsis size={18}/>,()=>setMenu(menu==='more'?null:'more'))}
          {menu==='more'&&<div className="ink-editor-popover ink-bottom-menu ink-more-menu"><div className="ink-word-count">{labels.wordCount(wordCount(),document.source.length)}</div><button type="button" onClick={()=>editor.chain().focus().undo().run()}><Undo2 size={15}/>{labels.undo}</button><button type="button" onClick={()=>editor.chain().focus().redo().run()}><Redo2 size={15}/>{labels.redo}</button><hr/><button type="button" onClick={()=>onMode('source')}><FileCode2 size={15}/>{labels.mdxSource}</button></div>}</div>
        <i/><span className="ink-dock-hint">{labels.insertHint} <kbd>/</kbd></span>{status&&<><i/>{status}</>}
      </div>
      </div>
      <Layer theme={theme}>
      {(linkMode||canFormat&&!selecting&&(!menu||menu==='style'))&&<SelectionPopover editor={editor}>
      {!linkMode&&<div className="ink-format-bar" role="toolbar" aria-label={labels.formatting}>
        {handleVisibility.options&&selectedRange&&<><BlockGrip editor={editor} range={selectedRange} label={labels.moveSelectedBlocks} className="ink-toolbar-block-grip" onOptions={showBlockOptions} onMoveStart={()=>setBlockMenu(null)}/><i/></>}
        <div className="ink-toolbar-menu-anchor"><button type="button" className="ink-text-style" onMouseDown={e=>e.preventDefault()} onClick={()=>setMenu(menu==='style'?null:'style')}>{editor.isActive('heading',{level:1})?labels.heading(1):editor.isActive('heading',{level:2})?labels.heading(2):editor.isActive('heading',{level:3})?labels.heading(3):labels.body}<ChevronDown size={12}/></button>
        {menu==='style'&&<div className="ink-editor-popover ink-style-menu" role="menu">{actionList(['body','heading1','heading2','heading3'])}</div>}</div>
        {button(labels.bold,<Bold size={16}/>,()=>editor.chain().focus().toggleBold().run(),editor.isActive('bold'))}
        {button(labels.italic,<Italic size={16}/>,()=>editor.chain().focus().toggleItalic().run(),editor.isActive('italic'))}
        {button(labels.strikethrough,<Strikethrough size={16}/>,()=>editor.chain().focus().toggleStrike().run(),editor.isActive('strike'))}
        <i/>
        {button(labels.inlineCode,<Code2 size={16}/>,()=>editor.chain().focus().toggleCode().run(),editor.isActive('code'))}
        {button(labels.bulletedList,<List size={16}/>,()=>editor.chain().focus().toggleBulletList().run(),editor.isActive('bulletList'))}
        {button(labels.link,<Link2 size={16}/>,()=>{setUrl(editor.getAttributes('link').href || '');setLinkMode('link');},editor.isActive('link'))}
      </div>}
    {linkMode&&<div className={'ink-editor-popover ink-url-popover'+(linkMode==='image'?' ink-image-popover':'')}><label>{linkMode==='image'?labels.imageAddress:labels.linkDestination}<input autoFocus name={linkMode==='image'?'image-url':'link-url'} aria-label={linkMode==='image'?labels.imageUrl:labels.linkUrl} placeholder={linkMode==='image'?labels.imageExample:labels.linkExample} value={url} onChange={e=>setUrl(e.target.value)} onKeyDown={linkKeys}/></label>{linkMode==='image'&&<label>{labels.imageDescription}<input name="image-description" aria-label={labels.imageDescription} aria-describedby={altHint} value={alt} onChange={e=>setAlt(e.target.value)} onKeyDown={linkKeys}/><span id={altHint}>{labels.imageDescriptionHint}</span></label>}<button type="button" className="ink-primary-button" onClick={setLink}>{labels.apply}</button><button type="button" className="ink-icon-button" aria-label={labels.cancel} onClick={()=>setLinkMode(null)}><X size={14}/></button></div>}
      </SelectionPopover>}
      <HoverBlockHandle editor={editor} enabled={handleVisibility.hover} pinned={!!blockMenu} hiddenAt={focusedAnchor?.range.from} onOptions={showBlockOptions} onMoveStart={()=>setBlockMenu(null)}/>
      <FocusedBlockHandle editor={editor} anchor={focusedAnchor} onOptions={showBlockOptions} onMoveStart={()=>setBlockMenu(null)}/>
      {blockMenu&&<div className="ink-editor-popover ink-block-actions" role="menu" style={{left:blockMenu.x,top:blockMenu.y}}>
        {([-1,1] as const).map(direction=><button type="button" role="menuitem" key={direction} onMouseDown={e=>e.preventDefault()} onClick={()=>{const tr=moveBlockRangeTransaction(editor.state,blockMenu.range,direction);if(tr){editor.view.dispatch(tr);editor.view.focus();}setBlockMenu(null);}}>{direction<0?<ArrowUp size={15}/>:<ArrowDown size={15}/>}{direction<0?labels.moveUp:labels.moveDown}</button>)}
      </div>}
      {slash&&<div className="ink-editor-popover ink-slash-menu" role="menu" style={{left:slash.x,top:slash.y}}><div className="ink-menu-heading">{labels.insertBlockHeading}</div>{matching(actions,slash.query).map((a,i)=><button type="button" role="menuitem" key={a.id} className={i===slash.index?'ink-active':''} onMouseDown={e=>e.preventDefault()} onClick={()=>{editor.chain().focus().deleteRange({from:slash.from,to:slash.to}).run();setSlash(null);a.run(editor);}}>{a.icon}{a.label}</button>)}</div>}
      </Layer>
    </>}
    {status&&!visual&&<div className="ink-bottom"><div className="ink-insert-dock">{status}</div></div>}
  </div></ViewContext.Provider>;
}

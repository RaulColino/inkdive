import { useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { EditorContent, NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor } from '@tiptap/react';
import type { NodeViewProps } from '@tiptap/react';
import type { Editor, JSONContent } from '@tiptap/core';
import { Extension } from '@tiptap/core';
import { NodeSelection, Plugin } from '@tiptap/pm/state';
import { DragHandle } from '@tiptap/extension-drag-handle-react';
import { offset } from '@floating-ui/dom';
import { moveBlockTransaction } from './blocks';
import { blockRangeAtNode, isFixed, moveBlockRangeTransaction, selectedBlockRange } from './block-ranges';
import type { BlockRange } from './block-ranges';
import type { HandleVisibility } from './handles';
import { Layer } from './layer';
import type { Theme } from './layer';
import { BlockGrip } from './BlockGrip';
import { useFocusedBlock } from './use-focused-block';
import { FocusedBlockHandle } from './FocusedBlockHandle';
import { HandleFade } from './HandleFade';
import { SelectionPopover, useSelecting } from './SelectionPopover';
import { withAttribute } from '../engine/attributes';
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
import { sendAtCaret, Uploads, uploadsIn } from './uploads';
import type { UploadHost, UploadImage } from './uploads';
import { DiagramBlock, insertDiagram } from '../drawio/DiagramBlock';

export interface EditorDocument { path: string; source: string; mode: 'visual' | 'source' }
const syntaxError=(error:unknown)=>error instanceof Error?error.message:String(error);

const getAttr = (node:NodeViewProps['node'], name:string) => (node.attrs.attributes || []).find((a:any)=>a.type==='mdxJsxAttribute' && a.name===name)?.value || '';
function setAttr(props:NodeViewProps, name:string, value:string) {
  props.updateAttributes({attributes:withAttribute(props.node.attrs.attributes||[],name,value)});
}
function SourceBlock({node}:NodeViewProps) {
  const context=useContext(ViewContext);
  const [expanded,setExpanded]=useState(false);
  const labels:Record<string,string>={frontmatter:'Frontmatter',mdxjsEsm:'Imports & exports',mdxFlowExpression:'MDX expression',verbatim:'Preserved source',mdxJsxFlowElement:'Custom component'};
  const source=String(node.attrs.value);
  return <NodeViewWrapper className="ink-source-block" contentEditable={false}>
    <button type="button" className="ink-source-block-label" onClick={()=>setExpanded(!expanded)}><FileCode2 size={13}/>{labels[node.type.name] || 'MDX source'}<ChevronDown size={12} className={expanded?'ink-rotate':''}/></button>
    <button type="button" className="ink-source-block-edit" onClick={context.source}>Edit source <ArrowUpRight size={12}/></button>
    {expanded && <pre>{source}</pre>}
  </NodeViewWrapper>;
}
function CodeBlock(props:NodeViewProps) {
  const [copied,setCopied]=useState(false);
  const languages=['','typescript','javascript','tsx','jsx','json','bash','python','rust','css','html','sql','text'],language=props.node.attrs.language||'';
  return <NodeViewWrapper className="ink-code-block">
    <div className="ink-code-header" contentEditable={false}>
      <select aria-label="Code language" value={language} onChange={e=>props.updateAttributes({language:e.target.value})}>
        {(languages.includes(language)?languages:[...languages,language]).map(l=><option key={l} value={l}>{l || 'Plain text'}</option>)}
      </select>
      <button type="button" className="ink-icon-button" title={copied?'Copied':'Copy code'} aria-label="Copy code" onClick={async()=>{try{await navigator.clipboard.writeText(props.node.textContent);setCopied(true);setTimeout(()=>setCopied(false),1500);}catch{setCopied(false);}}}>{copied?<Check size={13}/>:<Copy size={13}/>}</button>
    </div>
    <div className="ink-code-pre"><NodeViewContent/></div>
  </NodeViewWrapper>;
}
function ImageBlock({node}:NodeViewProps) {
  const {loadImage}=useContext(ViewContext);
  const [src,setSrc]=useState(''),[error,setError]=useState('');
  useEffect(()=>{
    let active=true; const value=String(node.attrs.src || '');
    setSrc('');setError('');
    if(!value)return;
    const direct=/^(https?:|data:)/.test(value)||!loadImage;
    Promise.resolve(direct?value:loadImage(value)).then(url=>{if(active)setSrc(url);}).catch(()=>{if(active)setError('Image not found: '+value);});
    return ()=>{active=false;};
  },[node.attrs.src,loadImage]);
  return <NodeViewWrapper as="figure" className="ink-image-block" contentEditable={false}>{src&&!error?<img src={src} onError={()=>setError('Image not found: '+node.attrs.src)} alt={node.attrs.alt || ''}/>:<div className="ink-image-missing">{error || 'Loading image…'}</div>}{node.attrs.alt && <figcaption>{node.attrs.alt}</figcaption>}</NodeViewWrapper>;
}
function ComponentBlock(props:NodeViewProps) {
  const {node,selected}=props;
  const [settings,setSettings]=useState(false),[activeTab,setActiveTab]=useState(0);
  const name=node.type.name,custom=!['Callout','Cards','Card','Tabs','Tab'].includes(name);
  const type=getAttr(node,'type') || 'info';
  const label=getAttr(node,'href');
  const icons:Record<string,ReactNode>={info:<Info size={17}/>,warn:<TriangleAlert size={17}/>,error:<CircleAlert size={17}/>,success:<Check size={17}/>};
  const tabNames:string[]=[]; node.forEach(child=>tabNames.push(child.firstChild?.textContent || 'Tab'));
  return <NodeViewWrapper className={'ink-component ink-'+(custom?'custom':name.toLowerCase())+(selected?' ink-selected':'')} data-tab={activeTab}>
    {custom && <span className="ink-custom-name" contentEditable={false}>{name}</span>}
    {name==='Callout' && <button type="button" className={'ink-callout-icon ink-'+type} title="Change callout type" aria-label="Change callout type" contentEditable={false} onClick={()=>{const types=['info','warn','error','success'];setAttr(props,'type',types[(types.indexOf(type)+1)%types.length]);}}>{icons[type] || icons.info}</button>}
    {(name==='Card' || name==='Callout') && <button type="button" contentEditable={false} className="ink-component-settings ink-icon-button" title="Component properties" aria-label="Component properties" onClick={()=>setSettings(!settings)}><Ellipsis size={15}/></button>}
    {settings && <div contentEditable={false} className="ink-component-props">
      <label>{name==='Card'?'Link destination':'Callout type'}<input value={typeof label==='string' && name==='Card'?label:String(type)} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}} onChange={e=>setAttr(props,name==='Card'?'href':'type',e.target.value)}/></label>
      <button type="button" onClick={()=>setSettings(false)} className="ink-icon-button" aria-label="Close properties"><X size={13}/></button>
    </div>}
    {name==='Tabs' && <div className="ink-tab-labels" contentEditable={false}>{tabNames.map((text,i)=><button type="button" className={activeTab===i?'ink-active':''} key={i} onClick={()=>setActiveTab(i)}>{text}</button>)}</div>}
    <NodeViewContent className={'ink-component-content '+(name==='Tabs'?'ink-tabs-content':'')}/>
    {name==='Card' && <ArrowUpRight className="ink-card-arrow" size={16}/>}
  </NodeViewWrapper>;
}

function extensions(engine:Engine,uploads:UploadHost) {
  const nodes=engine.extensions().map(extension=>{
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
interface Action { label:string; icon:ReactNode; keywords?:string; run:(editor:Editor)=>void }
const fence=String.fromCharCode(96).repeat(3);
function fragment(engine:Engine,source:string):JSONContent[] {return engine.parse(source).doc.content || [];}
const componentIcons:Record<string,ReactNode>={Callout:<Info size={16}/>,Cards:<LayoutGrid size={16}/>,Tabs:<PanelsTopLeft size={16}/>};
const createActions=(engine:Engine,diagrams:boolean):Action[]=>[
  {label:'Body',icon:<Type size={16}/>,run:e=>{e.chain().focus().setParagraph().run();}},
  {label:'Heading 1',icon:<Heading1 size={16}/>,run:e=>{e.chain().focus().toggleHeading({level:1}).run();}},
  {label:'Heading 2',icon:<Heading2 size={16}/>,run:e=>{e.chain().focus().toggleHeading({level:2}).run();}},
  {label:'Heading 3',icon:<Heading3 size={16}/>,run:e=>{e.chain().focus().toggleHeading({level:3}).run();}},
  {label:'Bulleted list',icon:<List size={16}/>,run:e=>{e.chain().focus().toggleBulletList().run();}},
  {label:'Numbered list',icon:<ListOrdered size={16}/>,run:e=>{e.chain().focus().toggleOrderedList().run();}},
  {label:'Checklist',icon:<ListTodo size={16}/>,run:e=>{e.chain().focus().toggleTaskList().run();}},
  {label:'Quote',icon:<Quote size={16}/>,run:e=>{e.chain().focus().toggleBlockquote().run();}},
  {label:'Code block',icon:<Code2 size={16}/>,run:e=>{e.chain().focus().insertContent(fragment(engine,fence+'typescript\n// Your example\n'+fence)).run();}},
  {label:'Divider',icon:<Minus size={16}/>,run:e=>{e.chain().focus().setHorizontalRule().run();}},
  {label:'Table',icon:<Table2 size={16}/>,run:e=>{e.chain().focus().insertTable({rows:3,cols:3,withHeaderRow:true}).run();}},
  ...diagrams?[{label:'Diagram',icon:<Workflow size={16}/>,run:insertDiagram}]:[],
  ...[...engine.specs.values()].filter(spec=>spec.template).map((spec):Action=>({label:spec.name,icon:componentIcons[spec.name]||<Blocks size={16}/>,run:e=>{e.chain().focus().insertContent(fragment(engine,spec.template!)).run();}})),
];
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
  /** Sits in a page next to other content, instead of filling a window. */
  embedded?: boolean;
  /** Shown at the end of the bottom toolbar. */
  status?: ReactNode;
}
export function DocumentEditor({document,engine,onChange,onMode,active,handleVisibility,loadImage,uploadImage,onUploadsChange,drawio,theme='auto',embedded=false,status}: DocumentEditorProps) {
  const mdxFile=/\.mdx?$/.test(document.path),{parse,serialize}=engine;
  const actions=useMemo(()=>createActions(engine,!!drawio),[engine,drawio]);
  const dragPosition=useMemo(()=>({placement:'left-start' as const,middleware:[offset(8)]}),[]);
  const initial=useMemo(()=>{try{return mdxFile?parse(document.source):null;}catch{return null;}},[]);
  const snapshot=useRef<Snapshot | undefined>(initial?.snapshot);
  const loaded=useRef(!!initial),emitted=useRef(document.source),onChangeRef=useRef(onChange);onChangeRef.current=onChange;
  const [,refresh]=useReducer(v=>v+1,0);
  const [error,setError]=useState(initial||!mdxFile?'':'This file needs source editing.');
  const [menu,setMenu]=useState<string|null>(null),[slash,setSlash]=useState<Slash|null>(null),[url,setUrl]=useState('');
  const slashRef=useRef(slash);slashRef.current=slash;
  const hoveredBlock=useRef(-1);
  const [hoveredPosition,setHoveredPosition]=useState(-1);
  const [blockMenu,setBlockMenu]=useState<{x:number;y:number;range:BlockRange}|null>(null);
  const [linkMode,setLinkMode]=useState<'link'|'image'|null>(null);
  const [notice,setNotice]=useState(''),fileInput=useRef<HTMLInputElement>(null);
  const uploads=useRef<UploadHost>({ready:false,notice:setNotice}).current,reported=useRef(0),onUploadsRef=useRef(onUploadsChange);onUploadsRef.current=onUploadsChange;
  // An image can only arrive while this view has the text of the page: not after an edit in source view, and not while the text cannot be read.
  uploads.upload=uploadImage;uploads.ready=!error&&(document.mode==='visual'||document.source===emitted.current);
  const editor=useEditor({
    extensions:useMemo(()=>extensions(engine,uploads),[]), content:initial?.doc || {type:'doc',content:[{type:'paragraph'}]}, immediatelyRender:true,
    editorProps:{
      attributes:{class:'ink-prose',spellcheck:'false','aria-label':'Document editor'},
      handleKeyDown(view,event) {
        if((event.metaKey||event.ctrlKey)&&event.altKey&&(event.key==='ArrowUp'||event.key==='ArrowDown')){
          const selection=view.state.selection;
          let position=selection.$from.depth?selection.$from.before(1):selection.from;
          for(let depth=selection.$from.depth;depth>0;depth--){if(['listItem','taskItem'].includes(selection.$from.node(depth).type.name)){position=selection.$from.before(depth);break;}}
          const tr=moveBlockTransaction(view.state,position,event.key==='ArrowUp'?-1:1);
          if(tr){view.dispatch(tr);event.preventDefault();return true;}
        }
        const state=slashRef.current;if(!state)return false;
        const matches=actions.filter(a=>a.label.toLowerCase().includes(state.query.toLowerCase()));
        if(event.key==='Escape'){setSlash(null);return true;}
        if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();setSlash({...state,index:(state.index+(event.key==='ArrowDown'?1:-1)+Math.max(matches.length,1))%Math.max(matches.length,1)});return true;}
        if(event.key==='Enter'&&matches.length){event.preventDefault();view.dispatch(view.state.tr.delete(state.from,state.to));setSlash(null);matches[state.index%matches.length].run(editor!);return true;}
        return false;
      },
    },
    onUpdate({editor:e}) {
      try {const source=serialize(e.getJSON(),snapshot.current);emitted.current=source;onChangeRef.current(source);setError('');}catch(ex){setError(syntaxError(ex));}
      const {$from,empty}=e.state.selection;
      const text=$from.parent.textContent.slice(0,$from.parentOffset);
      if(empty&&$from.parent.type.name==='paragraph'&&/^\/[\w ]*$/.test(text)){
        const rect=e.view.coordsAtPos($from.pos);setSlash({from:$from.start(),to:$from.pos,query:text.slice(1),x:Math.min(rect.left,window.innerWidth-240),y:Math.min(rect.bottom+8,window.innerHeight-340),index:0});
      }else setSlash(null);
    },
    onTransaction:()=>refresh(),
  });
  useEffect(()=>{if(editor)editor.view.dispatch(editor.state.tr.setSelection(caretNear(editor.state.doc,0)));},[editor]);
  const selecting=useSelecting(editor);
  const focusedAnchor=useFocusedBlock(editor,active&&document.mode==='visual'&&!error&&handleVisibility.focused);
  useEffect(()=>{
    if(document.mode!=='visual'||!editor)return;
    // `loaded` turns true once any version of this page has parsed. Without it, a page that was broken
    // when opened would reload after every keystroke and lose the caret.
    if(document.source===emitted.current&&loaded.current){setError('');return;}
    try {const parsed=parse(document.source);snapshot.current=parsed.snapshot;emitted.current=document.source;replaceDocument(editor,parsed.doc);loaded.current=true;setError('');}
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
  if(!editor)return null;
  const wordCount=document.source.replace(/---[\s\S]*?---/,'').trim().split(/\s+/).filter(Boolean).length;
  const selection=editor.state.selection,selectedRange=selectedBlockRange(editor.state);
  const canFormat=!selection.empty&&!(selection instanceof NodeSelection&&['drawio',...sourceBlocks].includes(selection.node.type.name));
  const showBlockOptions=(range:BlockRange,element:HTMLButtonElement)=>{
    const rect=element.getBoundingClientRect();
    setBlockMenu(previous=>previous?null:{x:Math.min(rect.left,window.innerWidth-175),y:Math.min(rect.bottom+5,window.innerHeight-95),range});
  };
  const button=(label:string,icon:ReactNode,run:()=>void,selected=false)=><button type="button" className={'ink-tool-button'+(selected?' ink-active':'')} aria-label={label} title={label} onMouseDown={e=>e.preventDefault()} onClick={run}>{icon}</button>;
  const run=(action:Action)=>{setMenu(null);action.run(editor);};
  const actionList=(names:string[])=>actions.filter(a=>names.includes(a.label)).map(a=><button type="button" role="menuitem" key={a.label} onMouseDown={e=>e.preventDefault()} onClick={()=>run(a)}>{a.icon}<span>{a.label}</span></button>);
  const componentNames=[...engine.specs.values()].filter(spec=>spec.template).map(spec=>spec.name);
  const setLink=()=>{if(linkMode==='image')editor.chain().focus().setImage({src:url,alt:''}).run();else if(url)editor.chain().focus().extendMarkRange('link').setLink({href:url}).run();else editor.chain().focus().unsetLink().run();setLinkMode(null);setUrl('');};
  const visual=active&&document.mode==='visual'&&!error;
  return <ViewContext.Provider value={{source:()=>onMode('source'),loadImage,drawio,theme}}><div className={'inkdive'+(embedded?' ink-embedded':'')} data-theme={theme}>
    {notice&&<div className="ink-notice ink-upload-notice" role="alert"><span>{notice}</span><button type="button" onClick={()=>setNotice('')}>Dismiss</button></div>}
    <div className="ink-document-content" hidden={document.mode!=='visual'}>
      {error?<div className="ink-parse-error"><TriangleAlert size={18}/><div><strong>This page needs a source edit</strong><p>{error}</p><button type="button" onClick={()=>onMode('source')}>Open MDX source</button></div></div>:<EditorContent editor={editor}/>}
    </div>
    <div className="ink-source-editor" hidden={document.mode!=='source'}>
      <div className="ink-source-caption"><FileCode2 size={14}/>{document.path}<span>MDX source</span>{embedded&&mdxFile&&<button type="button" className="ink-visual-button" onClick={()=>onMode('visual')}>Visual editing</button>}</div>
      <textarea aria-label="MDX source" value={document.source} spellCheck={false} onChange={e=>{onChange(e.target.value);if(!mdxFile)return;try{parse(e.target.value);setError('');}catch(ex){setError(syntaxError(ex));}}} onKeyDown={e=>{if(e.key==='Tab'){e.preventDefault();const el=e.currentTarget,at=el.selectionStart;const next=el.value.slice(0,at)+'  '+el.value.slice(el.selectionEnd);onChange(next);requestAnimationFrame(()=>{el.selectionStart=el.selectionEnd=at+2;});}}}/>
      {error&&<div className="ink-source-error"><TriangleAlert size={14}/>{error}</div>}
    </div>
    {visual&&<>
      {handleVisibility.hover&&<DragHandle editor={editor} className="ink-block-drag-handle"
        computePositionConfig={dragPosition}
        nested={{rules:[{id:'preserve-component-regions',evaluate:({node})=>isFixed(node)?1000:0}]}}
        onNodeChange={({node,pos})=>{const target=node&&pos>=0?pos:-1;if(target>=0)hoveredBlock.current=target;setHoveredPosition(previous=>previous===target?previous:target);}}
        onElementDragStart={()=>setBlockMenu(null)}>
        <HandleFade at={focusedAnchor?.range.from===hoveredPosition?-1:hoveredPosition}><div onPointerLeave={e=>{
          // Leaving through the handle does not cross the page, which is what normally hides it.
          if(!blockMenu&&!e.buttons&&!(e.relatedTarget instanceof Node&&editor.view.dom.contains(e.relatedTarget)))editor.view.dispatch(editor.state.tr.setMeta('hideDragHandle',true));
        }}><BlockGrip editor={editor} range={blockRangeAtNode(editor.state.doc,hoveredBlock.current)||{from:-1,to:-1}} label="Move block" onOptions={showBlockOptions} onMoveStart={()=>setBlockMenu(null)}/></div></HandleFade>
      </DragHandle>}
      <div className="ink-bottom">
      <div className="ink-insert-dock" role="toolbar" aria-label="Insert tools">
        {button('Insert table',<Table2 size={17}/>,()=>run(actions.find(a=>a.label==='Table')!))}
        {button('Insert image',<ImagePlus size={17}/>,()=>{if(uploadImage)fileInput.current?.click();else{setUrl('');setLinkMode('image');}})}
        {uploadImage&&<input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={e=>{sendAtCaret(editor.view,[...e.target.files||[]],uploads);e.target.value='';editor.view.focus();}}/>}
        <div className="ink-toolbar-menu-anchor"><button type="button" className={'ink-dock-menu-button'+(menu==='list'?' ink-active':'')} aria-label="List" title="Lists" onMouseDown={e=>e.preventDefault()} onClick={()=>setMenu(menu==='list'?null:'list')}><List size={18}/><ChevronDown size={10}/></button>
          {menu==='list'&&<div className="ink-editor-popover ink-bottom-menu" role="menu">{actionList(['Bulleted list','Numbered list','Checklist'])}</div>}</div>
        <i/>
        <div className="ink-toolbar-menu-anchor"><button type="button" className={'ink-dock-menu-button'+(menu==='insert'?' ink-active':'')} aria-label="Insert block" title="Insert block" onMouseDown={e=>e.preventDefault()} onClick={()=>setMenu(menu==='insert'?null:'insert')}><Plus size={19}/><ChevronDown size={10}/></button>
          {menu==='insert'&&<div className="ink-editor-popover ink-bottom-menu ink-insert-menu" role="menu">{actionList(['Body','Heading 1','Heading 2','Heading 3'])}<hr/>{actionList(['Quote','Code block','Diagram','Divider'])}<hr/>{actionList(componentNames)}</div>}</div>
        <div className="ink-toolbar-menu-anchor">{button('More tools',<Ellipsis size={18}/>,()=>setMenu(menu==='more'?null:'more'))}
          {menu==='more'&&<div className="ink-editor-popover ink-bottom-menu ink-more-menu"><div className="ink-word-count">{wordCount} words · {document.source.length.toLocaleString()} characters</div><button type="button" onClick={()=>editor.chain().focus().undo().run()}><Undo2 size={15}/>Undo</button><button type="button" onClick={()=>editor.chain().focus().redo().run()}><Redo2 size={15}/>Redo</button><hr/><button type="button" onClick={()=>onMode('source')}><FileCode2 size={15}/>MDX source</button></div>}</div>
        <i/><span className="ink-dock-hint">Insert <kbd>/</kbd></span>{status&&<><i/>{status}</>}
      </div>
      </div>
      <Layer theme={theme}>
      {(linkMode||canFormat&&!selecting&&(!menu||menu==='style'))&&<SelectionPopover editor={editor}>
      {!linkMode&&<div className="ink-format-bar" role="toolbar" aria-label="Formatting">
        {handleVisibility.options&&selectedRange&&<><BlockGrip editor={editor} range={selectedRange} label="Move selected blocks" className="ink-toolbar-block-grip" onOptions={showBlockOptions} onMoveStart={()=>setBlockMenu(null)}/><i/></>}
        <div className="ink-toolbar-menu-anchor"><button type="button" className="ink-text-style" onMouseDown={e=>e.preventDefault()} onClick={()=>setMenu(menu==='style'?null:'style')}>{editor.isActive('heading',{level:1})?'Heading 1':editor.isActive('heading',{level:2})?'Heading 2':editor.isActive('heading',{level:3})?'Heading 3':'Body'}<ChevronDown size={12}/></button>
        {menu==='style'&&<div className="ink-editor-popover ink-style-menu" role="menu">{actionList(['Body','Heading 1','Heading 2','Heading 3'])}</div>}</div>
        {button('Bold · ⌘B',<Bold size={16}/>,()=>editor.chain().focus().toggleBold().run(),editor.isActive('bold'))}
        {button('Italic · ⌘I',<Italic size={16}/>,()=>editor.chain().focus().toggleItalic().run(),editor.isActive('italic'))}
        {button('Strikethrough',<Strikethrough size={16}/>,()=>editor.chain().focus().toggleStrike().run(),editor.isActive('strike'))}
        <i/>
        {button('Inline code',<Code2 size={16}/>,()=>editor.chain().focus().toggleCode().run(),editor.isActive('code'))}
        {button('Bulleted list',<List size={16}/>,()=>editor.chain().focus().toggleBulletList().run(),editor.isActive('bulletList'))}
        {button('Link',<Link2 size={16}/>,()=>{setUrl(editor.getAttributes('link').href || '');setLinkMode('link');},editor.isActive('link'))}
      </div>}
    {linkMode&&<div className="ink-editor-popover ink-url-popover"><label>{linkMode==='image'?'Image path or URL':'Link destination'}<input autoFocus aria-label={linkMode==='image'?'Image URL':'Link URL'} placeholder={linkMode==='image'?'./images/example.png':'https:// or ./page.mdx'} value={url} onChange={e=>setUrl(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();setLink();}if(e.key==='Escape')setLinkMode(null);}}/></label><button type="button" className="ink-primary-button" onClick={setLink}>Apply</button><button type="button" className="ink-icon-button" aria-label="Cancel" onClick={()=>setLinkMode(null)}><X size={14}/></button></div>}
      </SelectionPopover>}
      <FocusedBlockHandle editor={editor} anchor={focusedAnchor} onOptions={showBlockOptions} onMoveStart={()=>setBlockMenu(null)}/>
      {blockMenu&&<div className="ink-editor-popover ink-block-actions" role="menu" style={{left:blockMenu.x,top:blockMenu.y}}>
        {([-1,1] as const).map(direction=><button type="button" role="menuitem" key={direction} onMouseDown={e=>e.preventDefault()} onClick={()=>{const tr=moveBlockRangeTransaction(editor.state,blockMenu.range,direction);if(tr){editor.view.dispatch(tr);editor.view.focus();}setBlockMenu(null);}}>{direction<0?<ArrowUp size={15}/>:<ArrowDown size={15}/>}Move {direction<0?'up':'down'}</button>)}
      </div>}
      {slash&&<div className="ink-editor-popover ink-slash-menu" role="menu" style={{left:slash.x,top:slash.y}}><div className="ink-menu-heading">INSERT BLOCK</div>{actions.filter(a=>a.label.toLowerCase().includes(slash.query.toLowerCase())).map((a,i)=><button type="button" role="menuitem" key={a.label} className={i===slash.index?'ink-active':''} onMouseDown={e=>e.preventDefault()} onClick={()=>{editor.chain().focus().deleteRange({from:slash.from,to:slash.to}).run();setSlash(null);a.run(editor);}}>{a.icon}{a.label}</button>)}</div>}
      </Layer>
    </>}
    {status&&!visual&&<div className="ink-bottom"><div className="ink-insert-dock">{status}</div></div>}
  </div></ViewContext.Provider>;
}

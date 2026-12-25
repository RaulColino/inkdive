import { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { EditorContent, NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor } from '@tiptap/react';
import type { NodeViewProps } from '@tiptap/react';
import type { Editor, JSONContent } from '@tiptap/core';
import { Extension } from '@tiptap/core';
import { NodeSelection, Plugin } from '@tiptap/pm/state';
import { DragHandle } from '@tiptap/extension-drag-handle-react';
import { offset } from '@floating-ui/dom';
import { moveBlockTransaction } from '../lib/blocks';
import { blockRangeAtNode, moveBlockRangeTransaction, selectedBlockRange } from '../lib/block-ranges';
import type { BlockRange } from '../lib/block-ranges';
import type { HandleVisibility } from '../lib/handle-settings';
import { BlockGrip } from './BlockGrip';
import { useFocusedBlock } from './use-focused-block';
import { FocusedBlockHandle } from './FocusedBlockHandle';
import { editorExtensions, sourceBlocks, withAttribute } from '../engine';
import type { Snapshot } from '../engine';
import '@tiptap/starter-kit';
import '@tiptap/extension-heading';
import '@tiptap/extension-code-block';
import '@tiptap/extension-list';
import '@tiptap/extension-table';
import '@tiptap/extension-link';
import '@tiptap/extension-image';
import { Bold, Italic, Strikethrough, Code2, Link2, ChevronDown, Heading1, Heading2, Heading3, Type, List, ListOrdered, ListTodo, Quote, Minus, Table2, ImagePlus, Plus, Ellipsis, FileCode2, Info, Check, TriangleAlert, CircleAlert, Copy, PanelsTopLeft, LayoutGrid, ArrowUpRight, ArrowUp, ArrowDown, X, Undo2, Redo2 } from 'lucide-react';
import { components, parse, serialize, syntaxError } from '../lib/mdx';
import { bridge } from '../lib/bridge';
import { normalize, parent } from '../lib/references';
import { caretNear, replaceDocument } from '../lib/replace-document';
import type { DocumentTab } from '../types';

const ViewContext = createContext({ path:'', source:()=>{} });
const getAttr = (node:NodeViewProps['node'], name:string) => (node.attrs.attributes || []).find((a:any)=>a.type==='mdxJsxAttribute' && a.name===name)?.value || '';
function setAttr(props:NodeViewProps, name:string, value:string) {
  props.updateAttributes({attributes:withAttribute(props.node.attrs.attributes||[],name,value)});
}
function SourceBlock({node}:NodeViewProps) {
  const context=useContext(ViewContext);
  const [expanded,setExpanded]=useState(false);
  const labels:Record<string,string>={frontmatter:'Frontmatter',mdxjsEsm:'Imports & exports',mdxFlowExpression:'MDX expression',verbatim:'Preserved source',mdxJsxFlowElement:'Custom component'};
  const source=String(node.attrs.value);
  return <NodeViewWrapper className="source-block" contentEditable={false}>
    <button className="source-block-label" onClick={()=>setExpanded(!expanded)}><FileCode2 size={13}/>{labels[node.type.name] || 'MDX source'}<ChevronDown size={12} className={expanded?'rotate':''}/></button>
    <button className="source-block-edit" onClick={context.source}>Edit source <ArrowUpRight size={12}/></button>
    {expanded && <pre>{source}</pre>}
  </NodeViewWrapper>;
}
function CodeBlock(props:NodeViewProps) {
  const [copied,setCopied]=useState(false);
  const languages=['','typescript','javascript','tsx','jsx','json','bash','python','rust','css','html','sql','text'],language=props.node.attrs.language||'';
  return <NodeViewWrapper className="code-block">
    <div className="code-header" contentEditable={false}>
      <select aria-label="Code language" value={language} onChange={e=>props.updateAttributes({language:e.target.value})}>
        {(languages.includes(language)?languages:[...languages,language]).map(l=><option key={l} value={l}>{l || 'Plain text'}</option>)}
      </select>
      <button className="icon-button" title={copied?'Copied':'Copy code'} aria-label="Copy code" onClick={async()=>{try{await navigator.clipboard.writeText(props.node.textContent);setCopied(true);setTimeout(()=>setCopied(false),1500);}catch{setCopied(false);}}}>{copied?<Check size={13}/>:<Copy size={13}/>}</button>
    </div>
    <div className="code-pre"><NodeViewContent/></div>
  </NodeViewWrapper>;
}
function ImageBlock({node}:NodeViewProps) {
  const {path}=useContext(ViewContext);
  const [src,setSrc]=useState(''),[error,setError]=useState('');
  useEffect(()=>{
    let active=true; const value=String(node.attrs.src || '');
    if (/^(https?:|data:)/.test(value)) {setSrc(value);return;}
    let decoded=value;try{decoded=decodeURIComponent(value);}catch{/* Use the path as written. */}
    const resolved=normalize((decoded.startsWith('/')?'':parent(path)+'/')+decoded);
    // Next.js serves files in public/ from the site root.
    if(resolved) bridge.image(resolved).catch(error=>{if(value.startsWith('/'))return bridge.image('public/'+resolved);throw error;}).then(url=>{if(active)setSrc(url);}).catch(()=>{if(active)setError('Image not found: '+value);});
    return ()=>{active=false;};
  },[node.attrs.src,path]);
  return <NodeViewWrapper as="figure" className="image-block" contentEditable={false}>{src?<img src={src} alt={node.attrs.alt || ''}/>:<div className="image-missing">{error || 'Loading image…'}</div>}{node.attrs.alt && <figcaption>{node.attrs.alt}</figcaption>}</NodeViewWrapper>;
}
function ComponentBlock(props:NodeViewProps) {
  const {node,selected}=props;
  const [settings,setSettings]=useState(false),[activeTab,setActiveTab]=useState(0);
  const name=node.type.name;
  const type=getAttr(node,'type') || 'info';
  const label=getAttr(node,'href');
  const icons:Record<string,ReactNode>={info:<Info size={17}/>,warn:<TriangleAlert size={17}/>,error:<CircleAlert size={17}/>,success:<Check size={17}/>};
  const tabNames:string[]=[]; node.forEach(child=>tabNames.push(child.firstChild?.textContent || 'Tab'));
  return <NodeViewWrapper className={'component '+name.toLowerCase()+(selected?' selected':'')} data-tab={activeTab}>
    {name==='Callout' && <button className={'callout-icon '+type} title="Change callout type" aria-label="Change callout type" contentEditable={false} onClick={()=>{const types=['info','warn','error','success'];setAttr(props,'type',types[(types.indexOf(type)+1)%types.length]);}}>{icons[type] || icons.info}</button>}
    {(name==='Card' || name==='Callout') && <button contentEditable={false} className="component-settings icon-button" title="Component properties" aria-label="Component properties" onClick={()=>setSettings(!settings)}><Ellipsis size={15}/></button>}
    {settings && <div contentEditable={false} className="component-props">
      <label>{name==='Card'?'Link destination':'Callout type'}<input value={typeof label==='string' && name==='Card'?label:String(type)} onChange={e=>setAttr(props,name==='Card'?'href':'type',e.target.value)}/></label>
      <button onClick={()=>setSettings(false)} className="icon-button" aria-label="Close properties"><X size={13}/></button>
    </div>}
    {name==='Tabs' && <div className="tab-labels" contentEditable={false}>{tabNames.map((text,i)=><button className={activeTab===i?'active':''} key={i} onClick={()=>setActiveTab(i)}>{text}</button>)}</div>}
    <NodeViewContent className={'component-content '+(name==='Tabs'?'tabs-content':'')}/>
    {name==='Card' && <ArrowUpRight className="card-arrow" size={16}/>}
  </NodeViewWrapper>;
}

function extensions() {
  const nodes=editorExtensions().map(extension=>{
    if(extension.name==='codeBlock') return extension.extend({addNodeView:()=>ReactNodeViewRenderer(CodeBlock)});
    if(extension.name==='image') return extension.extend({addNodeView:()=>ReactNodeViewRenderer(ImageBlock)});
    if(components.some(c=>c.name===extension.name)) return extension.extend({addNodeView:()=>ReactNodeViewRenderer(ComponentBlock)});
    if(sourceBlocks.includes(extension.name)) return extension.extend({addNodeView:()=>ReactNodeViewRenderer(SourceBlock)});
    return extension;
  });
  return [...nodes,Extension.create({name:'inkdivePreamble',addProseMirrorPlugins:()=>[new Plugin({filterTransaction(tr,state){
    if(!tr.docChanged||tr.getMeta('preventUpdate'))return true;
    if(state.doc.firstChild?.type.name==='frontmatter'&&tr.doc.firstChild?.type.name!=='frontmatter')return false;
    let valid=true;tr.doc.forEach((node,offset)=>{if(node.type.name==='frontmatter'&&offset!==0)valid=false;});return valid;
  }})]})];
}
interface Action { label:string; icon:ReactNode; keywords?:string; run:(editor:Editor)=>void }
const fence=String.fromCharCode(96).repeat(3);
function fragment(source:string):JSONContent[] {return parse(source).doc.content || [];}
const actions:Action[]=[
  {label:'Body',icon:<Type size={16}/>,run:e=>{e.chain().focus().setParagraph().run();}},
  {label:'Heading 1',icon:<Heading1 size={16}/>,run:e=>{e.chain().focus().toggleHeading({level:1}).run();}},
  {label:'Heading 2',icon:<Heading2 size={16}/>,run:e=>{e.chain().focus().toggleHeading({level:2}).run();}},
  {label:'Heading 3',icon:<Heading3 size={16}/>,run:e=>{e.chain().focus().toggleHeading({level:3}).run();}},
  {label:'Bulleted list',icon:<List size={16}/>,run:e=>{e.chain().focus().toggleBulletList().run();}},
  {label:'Numbered list',icon:<ListOrdered size={16}/>,run:e=>{e.chain().focus().toggleOrderedList().run();}},
  {label:'Checklist',icon:<ListTodo size={16}/>,run:e=>{e.chain().focus().toggleTaskList().run();}},
  {label:'Quote',icon:<Quote size={16}/>,run:e=>{e.chain().focus().toggleBlockquote().run();}},
  {label:'Code block',icon:<Code2 size={16}/>,run:e=>{e.chain().focus().insertContent(fragment(fence+'typescript\n// Your example\n'+fence)).run();}},
  {label:'Divider',icon:<Minus size={16}/>,run:e=>{e.chain().focus().setHorizontalRule().run();}},
  {label:'Table',icon:<Table2 size={16}/>,run:e=>{e.chain().focus().insertTable({rows:3,cols:3,withHeaderRow:true}).run();}},
  {label:'Callout',icon:<Info size={16}/>,run:e=>{e.chain().focus().insertContent(fragment('<Callout type="info" title="A useful note">\nWrite something helpful.\n</Callout>')).run();}},
  {label:'Cards',icon:<LayoutGrid size={16}/>,run:e=>{e.chain().focus().insertContent(fragment('<Cards>\n<Card title="A next step" href="">Write a description.</Card>\n<Card title="Learn more" href="">Add another idea.</Card>\n</Cards>')).run();}},
  {label:'Tabs',icon:<PanelsTopLeft size={16}/>,run:e=>{e.chain().focus().insertContent(fragment('<Tabs items={["First tab", "Second tab"]}>\n<Tab>Write in the first tab.</Tab>\n<Tab>Write in the second tab.</Tab>\n</Tabs>')).run();}},
];
type Slash={from:number;to:number;query:string;x:number;y:number;index:number};
export function DocumentEditor({document,onChange,onMode,active,handleVisibility}: {document:DocumentTab;onChange:(source:string)=>void;onMode:(mode:'visual'|'source')=>void;active:boolean;handleVisibility:HandleVisibility}) {
  const mdxFile=/\.mdx?$/.test(document.path);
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
  const editor=useEditor({
    extensions:useMemo(extensions,[]), content:initial?.doc || {type:'doc',content:[{type:'paragraph'}]}, immediatelyRender:true,
    editorProps:{
      attributes:{class:'document-prose',spellcheck:'false','aria-label':'Document editor'},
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
  useEffect(()=>{setBlockMenu(null);},[handleVisibility.hover,handleVisibility.options,handleVisibility.focused,document.mode,active]);
  useEffect(()=>{
    const close=(e:MouseEvent)=>{if(!(e.target as HTMLElement).closest('.editor-popover,.insert-dock,.format-bar,.block-drag-handle')){setMenu(null);setLinkMode(null);setBlockMenu(null);}};
    window.addEventListener('mousedown',close);return()=>window.removeEventListener('mousedown',close);
  },[]);
  if(!editor)return null;
  const wordCount=document.source.replace(/---[\s\S]*?---/,'').trim().split(/\s+/).filter(Boolean).length;
  const selection=editor.state.selection,selectedRange=selectedBlockRange(editor.state);
  const canFormat=!selection.empty&&!(selection instanceof NodeSelection&&sourceBlocks.includes(selection.node.type.name));
  const showBlockOptions=(range:BlockRange,element:HTMLButtonElement)=>{
    const rect=element.getBoundingClientRect();
    setBlockMenu(previous=>previous?null:{x:Math.min(rect.left,window.innerWidth-175),y:Math.min(rect.bottom+5,window.innerHeight-95),range});
  };
  const button=(label:string,icon:ReactNode,run:()=>void,selected=false)=><button type="button" className={'tool-button'+(selected?' active':'')} aria-label={label} title={label} onMouseDown={e=>e.preventDefault()} onClick={run}>{icon}</button>;
  const run=(action:Action)=>{setMenu(null);action.run(editor);};
  const actionList=(names:string[])=>actions.filter(a=>names.includes(a.label)).map(a=><button role="menuitem" key={a.label} onMouseDown={e=>e.preventDefault()} onClick={()=>run(a)}>{a.icon}<span>{a.label}</span></button>);
  const setLink=()=>{if(linkMode==='image')editor.chain().focus().setImage({src:url,alt:''}).run();else if(url)editor.chain().focus().extendMarkRange('link').setLink({href:url}).run();else editor.chain().focus().unsetLink().run();setLinkMode(null);setUrl('');};
  return <ViewContext value={{path:document.path,source:()=>onMode('source')}}>
    <div className="document-content" hidden={document.mode!=='visual'}>
      {error?<div className="parse-error"><TriangleAlert size={18}/><div><strong>This page needs a source edit</strong><p>{error}</p><button onClick={()=>onMode('source')}>Open MDX source</button></div></div>:<EditorContent editor={editor}/>}
    </div>
    <div className="source-editor" hidden={document.mode!=='source'}>
      <div className="source-caption"><FileCode2 size={14}/>{document.path}<span>MDX source</span></div>
      <textarea aria-label="MDX source" value={document.source} spellCheck={false} onChange={e=>{onChange(e.target.value);if(!mdxFile)return;try{parse(e.target.value);setError('');}catch(ex){setError(syntaxError(ex));}}} onKeyDown={e=>{if(e.key==='Tab'){e.preventDefault();const el=e.currentTarget,at=el.selectionStart;const next=el.value.slice(0,at)+'  '+el.value.slice(el.selectionEnd);onChange(next);requestAnimationFrame(()=>{el.selectionStart=el.selectionEnd=at+2;});}}}/>
      {error&&<div className="source-error"><TriangleAlert size={14}/>{error}</div>}
    </div>
    {active&&document.mode==='visual'&&!error&&<>
      {handleVisibility.hover&&<DragHandle editor={editor} className={'block-drag-handle'+(focusedAnchor?.range.from===hoveredPosition?' suppressed':'')}
        computePositionConfig={dragPosition}
        nested={{rules:[{id:'preserve-component-regions',evaluate:({node})=>['frontmatter','mdxjsEsm','mdxInlineRegion','mdxBlockRegion','Card','Tab'].includes(node.type.name)?1000:0}]}}
        onNodeChange={({node,pos})=>{const target=node&&pos>=0?pos:-1;if(target>=0)hoveredBlock.current=target;setHoveredPosition(previous=>previous===target?previous:target);}}
        onElementDragStart={()=>setBlockMenu(null)}>
        <BlockGrip editor={editor} range={blockRangeAtNode(editor.state.doc,hoveredBlock.current)||{from:-1,to:-1}} label="Move block" onOptions={showBlockOptions} onMoveStart={()=>setBlockMenu(null)}/>
      </DragHandle>}
      <FocusedBlockHandle editor={editor} anchor={focusedAnchor} onOptions={showBlockOptions} onMoveStart={()=>setBlockMenu(null)}/>
      {blockMenu&&<div className="editor-popover block-actions" role="menu" style={{left:blockMenu.x,top:blockMenu.y}}>
        {([-1,1] as const).map(direction=><button role="menuitem" key={direction} onMouseDown={e=>e.preventDefault()} onClick={()=>{const tr=moveBlockRangeTransaction(editor.state,blockMenu.range,direction);if(tr){editor.view.dispatch(tr);editor.view.focus();}setBlockMenu(null);}}>{direction<0?<ArrowUp size={15}/>:<ArrowDown size={15}/>}Move {direction<0?'up':'down'}</button>)}
      </div>}
      {canFormat&&<div className="format-bar" role="toolbar" aria-label="Formatting">
        {handleVisibility.options&&selectedRange&&<><BlockGrip editor={editor} range={selectedRange} label="Move selected blocks" className="toolbar-block-grip" onOptions={showBlockOptions} onMoveStart={()=>setBlockMenu(null)}/><i/></>}
        <div className="toolbar-menu-anchor"><button className="text-style" onMouseDown={e=>e.preventDefault()} onClick={()=>setMenu(menu==='style'?null:'style')}>{editor.isActive('heading',{level:1})?'Heading 1':editor.isActive('heading',{level:2})?'Heading 2':editor.isActive('heading',{level:3})?'Heading 3':'Body'}<ChevronDown size={12}/></button>
        {menu==='style'&&<div className="editor-popover style-menu" role="menu">{actionList(['Body','Heading 1','Heading 2','Heading 3'])}</div>}</div>
        {button('Bold · ⌘B',<Bold size={16}/>,()=>editor.chain().focus().toggleBold().run(),editor.isActive('bold'))}
        {button('Italic · ⌘I',<Italic size={16}/>,()=>editor.chain().focus().toggleItalic().run(),editor.isActive('italic'))}
        {button('Strikethrough',<Strikethrough size={16}/>,()=>editor.chain().focus().toggleStrike().run(),editor.isActive('strike'))}
        <i/>
        {button('Inline code',<Code2 size={16}/>,()=>editor.chain().focus().toggleCode().run(),editor.isActive('code'))}
        {button('Bulleted list',<List size={16}/>,()=>editor.chain().focus().toggleBulletList().run(),editor.isActive('bulletList'))}
        {button('Link',<Link2 size={16}/>,()=>{setUrl(editor.getAttributes('link').href || '');setLinkMode('link');},editor.isActive('link'))}
      </div>}
      <div className="insert-dock" role="toolbar" aria-label="Insert tools">
        {button('Insert table',<Table2 size={17}/>,()=>run(actions.find(a=>a.label==='Table')!))}
        {button('Insert image',<ImagePlus size={17}/>,()=>{setUrl('');setLinkMode('image');})}
        <div className="toolbar-menu-anchor"><button className={'dock-menu-button'+(menu==='list'?' active':'')} aria-label="List" title="Lists" onMouseDown={e=>e.preventDefault()} onClick={()=>setMenu(menu==='list'?null:'list')}><List size={18}/><ChevronDown size={10}/></button>
          {menu==='list'&&<div className="editor-popover bottom-menu" role="menu">{actionList(['Bulleted list','Numbered list','Checklist'])}</div>}</div>
        <i/>
        <div className="toolbar-menu-anchor"><button className={'dock-menu-button'+(menu==='insert'?' active':'')} aria-label="Insert block" title="Insert block" onMouseDown={e=>e.preventDefault()} onClick={()=>setMenu(menu==='insert'?null:'insert')}><Plus size={19}/><ChevronDown size={10}/></button>
          {menu==='insert'&&<div className="editor-popover bottom-menu insert-menu" role="menu">{actionList(['Body','Heading 1','Heading 2','Heading 3'])}<hr/>{actionList(['Quote','Code block','Divider'])}<hr/>{actionList(['Callout','Cards','Tabs'])}</div>}</div>
        <div className="toolbar-menu-anchor">{button('More tools',<Ellipsis size={18}/>,()=>setMenu(menu==='more'?null:'more'))}
          {menu==='more'&&<div className="editor-popover bottom-menu more-menu"><div className="word-count">{wordCount} words · {document.source.length.toLocaleString()} characters</div><button onClick={()=>editor.chain().focus().undo().run()}><Undo2 size={15}/>Undo</button><button onClick={()=>editor.chain().focus().redo().run()}><Redo2 size={15}/>Redo</button><hr/><button onClick={()=>onMode('source')}><FileCode2 size={15}/>MDX source</button></div>}</div>
        <i/><span className="dock-hint">Insert <kbd>/</kbd></span>
      </div>
      {slash&&<div className="editor-popover slash-menu" role="menu" style={{left:slash.x,top:slash.y}}><div className="menu-heading">INSERT BLOCK</div>{actions.filter(a=>a.label.toLowerCase().includes(slash.query.toLowerCase())).map((a,i)=><button role="menuitem" key={a.label} className={i===slash.index?'active':''} onMouseDown={e=>e.preventDefault()} onClick={()=>{editor.chain().focus().deleteRange({from:slash.from,to:slash.to}).run();setSlash(null);a.run(editor);}}>{a.icon}{a.label}</button>)}</div>}
    </>}
    {active&&linkMode&&<div className="editor-popover url-popover"><label>{linkMode==='image'?'Image path or URL':'Link destination'}<input autoFocus aria-label={linkMode==='image'?'Image URL':'Link URL'} placeholder={linkMode==='image'?'./images/example.png':'https:// or ./page.mdx'} value={url} onChange={e=>setUrl(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')setLink();if(e.key==='Escape')setLinkMode(null);}}/></label><button className="primary-button" onClick={setLink}>Apply</button><button className="icon-button" aria-label="Cancel" onClick={()=>setLinkMode(null)}><X size={14}/></button></div>}
  </ViewContext>;
}

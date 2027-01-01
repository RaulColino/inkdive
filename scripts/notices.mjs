import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const notices=['# Third-party notices\n\nInkdive uses the following open-source libraries. Their licenses and copyright notices are reproduced below.\n'];
const seen=new Set();
function add(directory,name,version,license='') {
  const key=name+'@'+version;if(seen.has(key)||!fs.existsSync(directory))return;seen.add(key);
  const files=fs.readdirSync(directory).filter(name=>/^(?:licen[cs]e|copying|notice)(?:[._-].*)?$/i.test(name));
  const texts=files.filter(f=>fs.statSync(path.join(directory,f)).isFile()).map(f=>'### '+f+'\n\n'+fs.readFileSync(path.join(directory,f),'utf8'));
  notices.push('\n## '+key+(license?' — '+license:'')+'\n\n'+(texts.join('\n\n')||'License: '+license+'\n'));
}
const lock=JSON.parse(fs.readFileSync('package-lock.json','utf8'));
add('src/assets/fonts','Bundled fonts (Inter, Gelasio, Noto)','bundled','SIL Open Font License 1.1');
for(const [directory,pkg] of Object.entries(lock.packages)) {
  // Packages of this repository are linked, and are not third-party.
  if(!directory.startsWith('node_modules/')||pkg.link||pkg.dev||pkg.devOptional)continue;
  const manifest=path.join(directory,'package.json');if(!fs.existsSync(manifest))continue;
  const p=JSON.parse(fs.readFileSync(manifest,'utf8'));add(directory,p.name,p.version,typeof p.license==='string'?p.license:'See package metadata');
}
function collectCargoPackages() {
  const targets=process.platform==='darwin'?['aarch64-apple-darwin','x86_64-apple-darwin']:[undefined];
  const byKey=new Map();
  for(const target of targets) {
    const args=['metadata','--manifest-path','src-tauri/Cargo.toml','--locked','--format-version','1',...(target?['--filter-platform',target]:[])];
    const meta=JSON.parse(execFileSync('cargo',args,{encoding:'utf8',maxBuffer:50*1024*1024,stdio:['ignore','pipe','pipe']}));
    const nodes=new Map(meta.resolve.nodes.map(node=>[node.id,node]));
    const packages=new Map(meta.packages.map(pkg=>[pkg.id,pkg]));
    const visited=new Set();
    const walk=id=>{
      if(visited.has(id))return;
      visited.add(id);
      const node=nodes.get(id);if(!node)return;
      for(const dep of node.deps) {
        const kinds=dep.dep_kinds||[];
        if(kinds.length&&kinds.every(item=>item.kind==='dev'))continue;
        walk(dep.pkg);
      }
    };
    if(meta.resolve.root)walk(meta.resolve.root);
    for(const id of visited) {
      const pkg=packages.get(id);
      if(!pkg||pkg.name==='inkdive')continue;
      const key=pkg.name+'@'+pkg.version;
      if(!byKey.has(key))byKey.set(key,{directory:path.dirname(pkg.manifest_path),name:pkg.name,version:pkg.version,license:pkg.license||''});
    }
  }
  return [...byKey.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([,pkg])=>pkg);
}
try {
  for(const pkg of collectCargoPackages())add(pkg.directory,pkg.name,pkg.version,pkg.license);
} catch {
  // Fallback when cargo is unavailable.
  const registry=path.join(process.env.CARGO_HOME||path.join(os.homedir(),'.cargo'),'registry','src');
  if(fs.existsSync(registry)&&fs.existsSync('src-tauri/Cargo.lock')){
    const entries=fs.readFileSync('src-tauri/Cargo.lock','utf8').split('[[package]]');
    for(const entry of entries){
      const name=entry.match(/\nname = "([^"]+)"/)?.[1],version=entry.match(/\nversion = "([^"]+)"/)?.[1];
      if(!name||!version||name==='inkdive')continue;
      for(const source of fs.readdirSync(registry)){
        const directory=path.join(registry,source,name+'-'+version);if(!fs.existsSync(directory))continue;
        const manifest=path.join(directory,'Cargo.toml');
        const license=fs.existsSync(manifest)?fs.readFileSync(manifest,'utf8').match(/^license = "([^"]+)"/m)?.[1]:'';
        add(directory,name,version,license);
      }
    }
  }
}
if(fs.existsSync('src-tauri/drawio/LICENSE'))notices.push('\n## draw.io\n\nThe diagram editor, from https://github.com/jgraph/drawio. Inkdive is a separate project and has no affiliation with draw.io.\n\n'+fs.readFileSync('src-tauri/drawio/LICENSE','utf8'));
fs.writeFileSync('THIRD_PARTY_NOTICES.md',notices.join('\n').replace(/[ \t]+$/gm,''));

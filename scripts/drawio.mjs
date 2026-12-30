// Downloads the draw.io editor that the app shows diagrams with. It is pinned to one commit, whose ID also proves the contents.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TAG='v33.0.9',COMMIT='cdf72adce764bcc945fab900b1213df3013418ec';
const target='src-tauri/drawio',marker=path.join(target,'COMMIT');
// Only what the editor needs to run offline: no templates, sources, or integrations with online services.
const webapp='src/main/webapp/';
const files=['index.html','js/PreConfig.js','js/PostConfig.js','js/bootstrap.js','js/main.js','js/app.min.js','js/extensions.min.js','js/orgchart.min.js','js/shapes-14-6-5.min.js','js/stencils.min.js','resources/dia.txt','images/','img/','styles/','mxgraph/css/','mxgraph/images/','math4/'];

// What is here also depends on the list above.
const wanted=COMMIT+'\n'+files.join('\n')+'\n';
if(!fs.existsSync(marker)||fs.readFileSync(marker,'utf8')!==wanted){
  console.log('Downloading draw.io '+TAG+'…');
  const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'drawio-')),git=(...args)=>execFileSync('git',['-C',temporary,...args],{encoding:'utf8',stdio:['ignore','pipe','inherit']}).trim();
  try{
    execFileSync('git',['clone','--quiet','--depth','1','--branch',TAG,'--filter=blob:none','--no-checkout','-c','advice.detachedHead=false','-c','core.autocrlf=false','https://github.com/jgraph/drawio.git',temporary],{stdio:['ignore','ignore','inherit']});
    if(git('rev-parse','HEAD')!==COMMIT)throw new Error('draw.io '+TAG+' is not the version that was tested. Nothing was installed.');
    git('sparse-checkout','set','--no-cone','/LICENSE','/README.md',...files.map(file=>'/'+webapp+file));
    git('checkout','--quiet');
    fs.rmSync(target,{recursive:true,force:true});
    fs.mkdirSync(target,{recursive:true});
    for(const file of files)fs.cpSync(path.join(temporary,webapp,file),path.join(target,file),{recursive:true});
    // The icon sets come with a condition of their own.
    const terms=fs.readFileSync(path.join(temporary,'README.md'),'utf8').match(/^## License\n([\s\S]*?)^## /m)?.[1].trim();
    if(!terms)throw new Error('The license terms of draw.io were not found.');
    fs.writeFileSync(path.join(target,'LICENSE'),'The draw.io README states:\n\n'+terms.replace('(LICENSE)','(https://www.apache.org/licenses/LICENSE-2.0)')+'\n\n'+fs.readFileSync(path.join(temporary,'LICENSE'),'utf8'));
    fs.writeFileSync(marker,wanted);
  }finally{fs.rmSync(temporary,{recursive:true,force:true});}
}

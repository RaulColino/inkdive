import { spawnSync } from 'node:child_process';
import path from 'node:path';

if(process.platform==='darwin'){
  const app=path.resolve('src-tauri/target/release/bundle/macos/Inkdive.app');
  for(const args of [['--force','--deep','--sign','-',app],['--verify','--deep','--strict',app]]){
    const result=spawnSync('codesign',args,{stdio:'inherit'});
    if(result.error)throw result.error;
    if(result.status!==0)process.exit(result.status||1);
  }
  console.log('Verified local macOS app: '+app);
}

// An Inkdive disk that is still open, or a file left by an unfinished build, makes the next DMG build fail.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

if(process.platform==='darwin'){
  for(const name of fs.readdirSync('/Volumes')){
    const volume=path.join('/Volumes',name);
    if(!fs.existsSync(path.join(volume,'Inkdive.app')))continue;
    const {status}=spawnSync('hdiutil',['detach',volume],{stdio:'inherit'});
    if(status!==0){console.error('Could not eject '+volume+'. Quit Inkdive, close its windows in Finder, and try again.');process.exit(1);}
  }
  const bundle='src-tauri/target/release/bundle';
  for(const folder of ['macos','dmg'].map(name=>path.join(bundle,name)).filter(fs.existsSync)){
    for(const name of fs.readdirSync(folder))if(/^rw\..*Inkdive.*\.dmg$/.test(name))fs.rmSync(path.join(folder,name));
  }
}

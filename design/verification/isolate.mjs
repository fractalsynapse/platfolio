import assert from 'node:assert/strict';
// Factor the two historical commits into single-change builds in a scratch archive.
// Each stage has one source delta. Equivalence of the last stage and retained
// captures is checked separately for every cell, including unselected routes.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,existsSync,mkdtempSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {catalog} from '../viewer/catalog/index.ts';
import {identityTarget} from '../viewer/catalog/targets.ts';
import {execute,isolatedCapture,supportsIsolation} from '../nav/test/ui-parity/network.ts';
import {digest} from '../viewer/server/signature.ts';

const root=resolve('test-results/288/evidence');
const original=JSON.parse(readFileSync('design/verification/original.json'));
const ui='packages/ui/src/';
const source=(rev,file)=>execFileSync('git',['show',original[rev].revision+':'+ui+file],{encoding:'utf8'});
const before=source('green','views/Dashboard.astro'),six=source('six','views/Dashboard.astro');
const part=(str,start,end)=>{const i=str.indexOf(start),j=str.indexOf(end,i+1);assert(i>=0&&j>i);return str.slice(i,j)};
const ids=Object.keys(catalog.screens);
const workspace=ids.filter(id=>['workspace','global-search'].includes(catalog.screens[id].page));
const supplemental=process.argv.includes('--additional');
const web=ids.filter(id=>!catalog.pages[catalog.screens[id].page].identity&&!identityTarget(catalog.screens[id]));
const stages=['copyright','teams','workspaces','invitations','join','zone','width','divider'];
const cwd=mkdtempSync(join(tmpdir(),'ui-factor-'));
console.log('Build archive',cwd);
const run=(...args)=>execFileSync('pnpm',args,{cwd,stdio:'inherit'});
for(const name of process.argv.slice(2).filter(n=>n!=="--additional")){
  const i=stages.indexOf(name);
  assert(i>=0);
  const rev=i<2?'green':i<5?'six':'ten';
  const out=join(root,name+(supplemental?'.additional':'')+'.render');
  assert(!existsSync(out));
  const archive=join(cwd,'archive.tar');
  execFileSync('git',['archive','-o',archive,original[rev].revision]);
  execFileSync('tar',['xf',archive,'-C',cwd]);
  const changes={};
  const set=(file,content)=>{writeFileSync(join(cwd,ui,file),content);changes[file]=digest(content)};
  if(i<2)set('layouts/Public.astro',source('six','layouts/Public.astro'));
  if(i===1)set('components/DirectoryLogo.astro',source('six','components/DirectoryLogo.astro'));
  if(i>=1&&i<=4){
    let dashboard=six;
    function revert(from,to){dashboard=dashboard.replace(part(six,from,to),part(before,from,to))}
    if(i<3){
      revert('  {pending.length > 0','<style>');
      dashboard=dashboard.replace(part(six,'  .invitation-row {','  .dashboard-heading {'),'');
      dashboard=dashboard.replace(part(six,'const formatTime =','});\n')+'});\n','');
    }
    if(i<4){
      revert('      <section class="workspace-block panel workspace-highlight">\n        <h2>Create your first team','      {dashboard.explore');
      dashboard=dashboard.replace(part(six,'  .join-team {','  .invitation-row {'),'');
    }
    revert('      {dashboard.explore','    </>');
    set('views/Dashboard.astro',dashboard);
  }
  if(i>=5){
    if(i===5)set('views/Dashboard.astro',six);
    if(i<7)for(const f of ['regions/LinkDisclosure.astro','regions/MenuLinks.astro','layouts/WorkspaceFrame.astro'])set(f,source('six',f));
    set('styles/public.css',source('ten','styles/public.css').split('\n').filter(l=>
      !l.startsWith('nav[aria-label="Breadcrumb"]') && (i===7||!l.startsWith('.menu-panel a + a.separate'))).join('\n'));
  }
  const selection=supplemental?workspace.filter(id=>!JSON.parse(readFileSync(join(root,name+'.render/factor.json'))).selection.includes(id)):i===0||i===5?web:i===7?JSON.parse(readFileSync(join(root,'menus.json'))):workspace.filter(id=>catalog.screens[id].page==='workspace');
  console.log('Isolating',name,selection.length);
  run('install','--offline','--frozen-lockfile','--ignore-scripts');
  run('--filter','@platfolio/web','exec','astro','build','--config','../../design/nav/test/ui-parity/state.config.mjs');
  for(const app of ['web','design'])run('--filter','@platfolio/'+app,'run','build');
  for(const file of ['browser.ts','layers.ts']){
    const path='design/nav/test/ui-parity/'+file;
    const code=execFileSync('git',['show','c38279552:'+path]);
    writeFileSync(join(cwd,path),code);
  }
  const args=['exec','tsx','design/nav/test/ui-parity/browser.ts',out];
  const base=process.cwd();
  process.chdir(cwd);
  try{if(supportsIsolation()) isolatedCapture(args,selection,new Set());
    else execute([...args,...selection]);}
  finally{process.chdir(base)}
  writeFileSync(join(out,'factor.json'),JSON.stringify({name,selection,revision:original[rev].revision,changes}));
}

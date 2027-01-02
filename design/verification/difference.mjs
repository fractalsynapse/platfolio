import {createHash} from "node:crypto";
import sharp from 'sharp';
import {isDeepStrictEqual} from 'node:util';
import {hash} from '../nav/test/ui-parity/layers.ts';
import {writeFileSync} from 'node:fs';

// Variable page heights are compared against transparent space with a distinct
// presence bit. Every changed coordinate contributes to the evidence digest.
export async function pixelDelta(left,right,output){
  const raw=b=>sharp(b).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const [a,b]=await Promise.all([raw(left),raw(right)]);
  const width=Math.max(a.info.width,b.info.width),height=Math.max(a.info.height,b.info.height);
  const overlay=output && Buffer.alloc(width*height*4);
  const mask=Buffer.alloc(width*height);
  let count=0,top=height,bottom=-1,min=width,max=-1;
  const a32=new Uint32Array(a.data.buffer,a.data.byteOffset,a.data.length/4);
  const b32=new Uint32Array(b.data.buffer,b.data.byteOffset,b.data.length/4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x;
    const l=x<a.info.width?a32[y*a.info.width+x]:undefined;
    const r=x<b.info.width?b32[y*b.info.width+x]:undefined;
    if(l!==r){
      mask[i]=1;
      count++;
      if(x<min) min=x;
      if(x>max) max=x;
      if(y<top) top=y;
      bottom=y;
      if(overlay)overlay.writeUInt32LE(0xff6c16eb,i*4);
    }else if(overlay){
      overlay.writeUInt32LE(r??0,i*4);
      overlay[i*4+3]=90;
    }
  }
  if(output)writeFileSync(output,await sharp(overlay,{raw:{width,height,channels:4}}).png().toBuffer());
  return {width,height,count,bounds:count?[min,top,max+1,bottom+1]:null,mask:createHash('sha256').update(mask).digest('hex')};
}

export function nodesChanged(a,b){
  const rows=[];
  for(const path of new Set([...Object.keys(a.nodes),...Object.keys(b.nodes)])){
    const l=a.nodes[path],r=b.nodes[path];
    if(isDeepStrictEqual(l,r)) continue;
    const fields=l&&r?Object.keys(l).filter(f=>l[f]!==r[f]):[l?'removed':'added'];
    rows.push({path,fields,before:l,after:r});
  }
  return rows;
}

export function classify(stage,rows){
  // Only differences reproduced by the pinned, single-delta source builds
  // can reach this classification. Live evidence must also match both hashes.
  const direct=[],movement=[],unexpected=[];
  for(const row of rows){
    const {path,fields,before:l,after:r}=row;
    const nav=path.startsWith('@header');
    const footer=path.startsWith('@footer');
    const content=path.startsWith('@content')||path.startsWith('@page');
    const geometry=fields.every(f=>f==='box');
    const tag=path.split('/').at(-1).split(':')[0];
    const local=({
      copyright:footer,
      zone:footer||tag==='time'||tag==='option'||content||path.startsWith('@aside'),
      divider:nav,
      breadcrumbs:!footer&&!nav,
      teams:content,
      workspaces:content||path.startsWith('@context'),
      invitations:content,
      join:content,
      marketplace:content,
      width:content
    })[stage];
    const immutable=['href','action','method'];
    const endpoint=(node,attr)=>(' '+(node?.controls??'')).match(new RegExp(' '+attr+'=([^ ]+)'))?.[1];
    const redirected=l&&r&&immutable.some(attr=>endpoint(l,attr)!==endpoint(r,attr));
    const changedContent=fields.some(f=>!['box','style'].includes(f));
    if(redirected || (['divider','width','breadcrumbs'].includes(stage)&&changedContent))unexpected.push(row);
    else if(geometry)movement.push(row);
    else if(local)direct.push(row);
    else unexpected.push(row);
  }
  return {direct,movement,unexpected};
}
export const seal=cell=>hash({pixels:cell.fingerprints.pixels,semantics:cell.fingerprints.semantics,
  components:cell.fingerprints.components,tokens:cell.fingerprints.tokens});

// Inline text after a strong label has no independent element box. Prove
// a pure horizontal translation by reconstructing the entire changed raster.
export async function textShift(left,right,bounds,tree) {
  const [x,y,end,bottom]=bounds;
  const owner=Object.entries(tree.nodes).find(([key,n])=>{
    const [l,t,w,h]=n.box.split(',').map(Number);
    return key.startsWith('@content/') && /^Platfolio \d+\.\d+\.\d+$/.test(n.text) &&
      tree.nodes[key+'/strong:1'] && l<=x && t<=y && l+w>=end && t+h>=bottom;
  });
  if(!owner||x===0)return null;
  const crop=image=>sharp(image).ensureAlpha().extract({left:x-1,top:y,width:end-x+1,height:bottom-y}).raw().toBuffer();
  const [a,b]=await Promise.all([crop(left),crop(right)]);
  const stride=(end-x+1)*4;
  for(const dx of [1,2,3,4,5,6,7,8]){
    const rebuilt=Buffer.from(a);
    for(let pos=0;pos<a.length;pos+=stride){
      rebuilt.fill(a.subarray(pos,pos+4),pos+4,pos+4+dx*4);
      a.copy(rebuilt,pos+4+dx*4,pos+4,pos+stride-dx*4);
    }
    if(rebuilt.equals(b))return {path:owner[0],text:owner[1].text,dx};
  }
  return null;
}

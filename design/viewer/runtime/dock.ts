import type {Catalog} from '../catalog/index.ts'
import {cells,contexts,key,status,activeNote,type Context,type Note,type Targets} from '../review.ts'
import type {Review,Feedback,Mutation} from '../server/contracts.ts'

type Snapshot={version:string;nonce:string;reviewer:string;reviews:Review[];items:Feedback[];inventory?:Targets;impact?:Record<string,string[]>;technical?:string;signature?:string}
const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
function node<K extends keyof HTMLElementTagNameMap>(tag:K,text='',cls=''){
 const element=document.createElement(tag);element.textContent=text;element.className=cls;return element
}
function button(text:string,click:()=>void,cls=''){
 const b=node('button',text,cls);b.type='button';b.onclick=click;return b
}
const title=(s:string)=>s.charAt(0).toUpperCase()+s.slice(1).replaceAll('-',' ')
function select(values:readonly string[],value:string){
 const input=node('select')
 for(const v of values)input.add(new Option(title(v),v))
 input.value=value;return input
}
function field(label:string,input:HTMLElement){
 const l=node('label',label);l.append(input);return l
}
export function mountReview(catalog:Catalog,frame:HTMLIFrameElement,theme:HTMLSelectElement,viewport:HTMLSelectElement,go:(id:string,key:string)=>void,_hash:(id:string,key:string)=>string){
 const all=contexts(catalog)
 const dock=el('design-dock'),open=el('review-open'),content=el('review-content'),notice=el('review-message')
 const dialog=el<HTMLDialogElement>('review-dialog'),fields=el('review-fields'),form=el<HTMLFormElement>('review-form'),submit=el<HTMLButtonElement>('review-submit')
 const size=el<HTMLInputElement>('dock-size')
 const narrow=matchMedia('(max-width:900px)')
 const resize=()=>{const k='design.dock.'+(narrow.matches?'height':'width')
 size.value=localStorage.getItem(k)??(narrow.matches?'42':'34')
 size.oninput=()=>{dock.style.setProperty('--dock-size',size.value+(narrow.matches?'dvh':'vw'));localStorage.setItem(k,size.value)}
 size.oninput(new Event('input'))}
 narrow.onchange=resize;resize()
 let data:Snapshot|undefined,c:Context|undefined,choices:string[]=[],tab='Screen',notes:Note[]=[]
 let epoch=0
 const seen=new Map<string,Set<string>>()
 const cell=()=>frame.contentWindow?.innerWidth+'/'+theme.value
 function inspect(){
 if(!c||choices.length!==1||viewport.value==='auto'||!cells.includes(cell()))return
 const visited=seen.get(key(c))??new Set<string>()
 visited.add(cell());seen.set(key(c),visited)
 }
 function toggle(value:boolean){
 dock.hidden=!value;open.setAttribute('aria-expanded',String(value))
 localStorage.setItem('design.dock.open',String(value))
 if(value){render();void refresh()}else open.focus()
 }
 open.onclick=()=>toggle(dock.hidden);el('dock-close').onclick=()=>toggle(false)
 async function request(action?:Mutation,source=data):Promise<Snapshot>{
 const res=await fetch('/viewer-reviews',{method:action?'POST':'GET',headers:{'x-viewer':'review','content-type':'application/json','x-review-token':source?.nonce??''},...(action?{body:JSON.stringify({version:source?.version,action})}:{})})
 const result=await res.json()
 if(!res.ok)throw Error(result.error)
 return result
 }
 function update(next:Snapshot){
 data=next
 notes=next.items.map(f=>({...f,...f.history.at(-1)!}))
 notice.textContent=''
 render()
 }
 async function refresh(){
 const ticket=++epoch
 try{const next=await request();if(epoch===ticket)update(next)}catch(error){notice.textContent=String(error)}
 }
 async function save(action:Mutation,source:Snapshot){
 epoch++
 const result=await request(action,source)
 epoch++;update(result)
 }
 function modal(name:string,action:string,run:()=>Promise<void>){
 fields.replaceChildren();el('review-title').textContent=name;el('review-error').textContent=''
 submit.disabled=false;submit.textContent=action
 dialog.removeAttribute('style')
 dialog.onclose=null
 form.onsubmit=async event=>{
 event.preventDefault();submit.disabled=true
 try{await run();dialog.close()}catch(error){el('review-error').textContent=String(error)}finally{submit.disabled=false}
 }
 dialog.showModal()
 }
 el('review-cancel').onclick=()=>dialog.close()
 dialog.onkeydown=e=>{if(e.ctrlKey&&e.key==='Enter'){e.preventDefault();form.requestSubmit()}}
 const applicable=(row:Context)=>notes.filter(f=>f.affected.includes(key(row)))
 function decision(row:Context){return data?.reviews.find(r=>key(r)===key(row))?.history.at(-1)}
 function state(row:Context){return status(decision(row),applicable(row),!!data?.impact?.[key(row)]?.length)}
 function screen(row:Context,snapshot:Snapshot){
 const item=catalog.screens[row.screen]!
 content.append(node('small',row.workflow+' · '+(catalog.workflows[row.workflow]?.title??'Independent previews')),node('h2',item.title))
 const current=state(row)
 const dropdown=select([...new Set([current,'in-review','changes-requested','ready-for-review','accepted'])],current)
 const comments=applicable(row)
 const blocked=comments.some(f=>activeNote(f)&&f.blocking)
 dropdown.querySelector<HTMLOptionElement>('[value=accepted]')!.disabled=blocked
 dropdown.onchange=()=>{
 const value=dropdown.value as 'accepted'|'in-review'|'changes-requested'|'ready-for-review'
 dropdown.value=current
 const inspected=[...seen.get(key(row))??[]]
 const op={op:'decide' as const,...row,status:value,inspected,cells:[] as string[]}
 if(value!=='accepted'){void save(op,snapshot).catch(e=>notice.textContent=String(e));return}
 const currentCell=cell(),currentTheme=theme.value
 const range=select(['all six combinations','current theme',...(viewport.value!=='auto'?[currentCell]:[])],'all six combinations')
 const selected=()=>cells.filter(k=>range.selectedIndex===0||(range.selectedIndex===1?k.endsWith(currentTheme):k===currentCell))
 modal('Accept this presentation?','Confirm acceptance',async()=>{
 if(!snapshot.reviewer)throw Error('Configure git user.name first')
 const fresh=await fetch('/viewer-reviews',{method:'POST',headers:{'content-type':'application/json','x-viewer':'review','x-review-token':snapshot.nonce},body:JSON.stringify({prepare:row.screen})})
 const result=await fresh.json()
 if(!fresh.ok)throw Error(result.error)
 await save({...op,cells:selected(),confirmation:snapshot.reviewer,signature:result.signature},snapshot)
 })
 const summary=node('p')
 range.onchange=()=>summary.textContent=selected().join(' · ')
 range.onchange(new Event('change'))
 fields.append(node('strong',snapshot.reviewer+' · '+item.title),field('Apply to',range),summary,node('p','Opened this session · '+(inspected.join(', ')||'No fixed combinations')),node('p','Confirmation checks current presentation evidence. A fresh comparison may take several minutes.'))
 }
 content.append(field('Review status',dropdown))
 const approved=new Set<string>()
 for(const event of snapshot.reviews.find(r=>key(r)===key(row))?.history??[])for(const k of Object.keys(event.coverage))approved.add(k)
 const changes=snapshot.impact?.[key(row)]??[]
 content.append(node('small',approved.size+' of 6 previously approved · '+(seen.get(key(row))?.size??0)+' opened this session'))
 if(changes.length)content.append(node('p',changes.join('\n')))
 if(blocked)content.append(node('p','Resolve blocking feedback before accepting.'))
 if(snapshot.technical)content.append(node('small',snapshot.technical))
 }
 function render(){
 content.replaceChildren()
 const count=c?applicable(c).filter(activeNote).length:0
 open.textContent=count?'Review ('+count+')':'Review'
 if(dock.hidden||!data)return
 if(!c||choices.length!==1){
 content.append(node('p',choices.length?'Multiple screens share this address. Open the intended scenario to review it.':'Open an indexed screen to review it.'))
 for(const id of choices)content.append(button(catalog.screens[id]!.title+' · '+id,()=>go(id,c?.workflow??''),'review-entry'))
 return
 }
 if(tab==='Screen')screen(c,data)
 else for(const row of all.filter(r=>tab==='All'||r.workflow===c!.workflow))content.append(button(row.workflow+' · '+catalog.screens[row.screen]!.title+' · '+title(state(row)),()=>go(row.screen,row.workflow),'review-entry'))
 }
 const tabs=el('review-tabs').querySelectorAll('button')
 for(const b of tabs)b.onclick=()=>{tab=b.textContent!;for(const t of tabs)t.setAttribute('aria-pressed',String(t===b));render()}
 if(localStorage.getItem('design.dock.open')==='true')toggle(true)
 else void refresh()
 window.addEventListener('focus',()=>{if(!dock.hidden&&!dialog.open)void refresh()})
 return {loading(){c=undefined;choices=[];render()},show(context:Context,options:string[]){c=context;choices=options;inspect();render()},inspect(){inspect();render()}}
}

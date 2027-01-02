import type {Group} from '../server/changes.ts';
import type {Context} from '../review.ts';

function el<K extends keyof HTMLElementTagNameMap>(tag:K, text=''){
  const item=document.createElement(tag);
  item.textContent=text;
  return item;
}
function button(text:string,action:()=>void){
  const item=el('button',text);
  item.type='button';
  item.onclick=action;
  return item;
}
const save=(name:string,value:string)=>localStorage.setItem('review.'+name,value);
const saved=(name:string)=>localStorage.getItem('review.'+name);
function address(change='',variant=''){
  const url=new URL(location.href);
  for(const [key,value] of Object.entries({change,variant}))
    if(value)url.searchParams.set(key,value);else url.searchParams.delete(key);
  history.replaceState(history.state,'',url);
}
export function leaveChanges(){address()}
export function reviewing(){return new URL(location.href).searchParams.has('change')}
type View={groups:Group[];id:string;references:number;approved:string[];version:string;verification:string;ready:boolean};
type Pair={images:Record<string,string>;keys:string[];detail:{pixels:{bounds?:number[];count:number};changed:{path:string;fields:string[];before?:string;after?:string}[]}};
async function load<T>(params:string,nonce:string,decision?:unknown):Promise<T>{
  const res=await fetch('/viewer-reviews?changes'+params,{headers:{'x-viewer':'review','x-review-token':nonce,'content-type':'application/json'},
    ...(decision?{method:'POST',body:JSON.stringify({decision})}:{})});
  const data=await res.json();
  if(!res.ok)throw Error(data.error);
  return data;
}
export function changes(parent:HTMLElement,session:{nonce:string;reviewer:string},all:Context[],jump:(row:Context,feedback:boolean,description:string)=>void){
  const root=el('section');
  root.className='change-review';
  root.setAttribute('aria-label','Shared changes');
  parent.append(root);
  const fail=(error:unknown)=>{
    const alert=el('p',String(error));
    alert.role='alert';
    root.append(alert);
  };
  async function render(){
    const view=await load<View>('',session.nonce);
    if(!root.isConnected)return;
    const params=new URL(location.href).searchParams;
    const group=view.groups.find(g=>g.id===params.get('change'));
    const header=el('h2',group?.title??'Shared changes');
    header.tabIndex=-1;
    root.replaceChildren(header);
    const go=(id:string,variant='')=>{
      address(id,variant);
      changes(parent,session,all,jump);
      root.remove();
    };
    const approved=(g:Group,v:string)=>view.approved.includes(g.id+'/'+v);
    if(!group){
      address('all');
      const filter=el('input');
      filter.type='search';
      filter.placeholder='Filter changes';
      filter.setAttribute('aria-label',filter.placeholder);
      const list=el('div');
      root.append(el('p',view.references+' distinct display combinations · Groups may overlap'),el('p',view.verification),filter,list);
      const update=()=>{
        list.replaceChildren();
        for(const g of view.groups){
          if(![g.title,g.component,g.intent].join(' ').toLowerCase().includes(filter.value.toLowerCase()))continue;
          const pending=g.representatives.filter(r=>!approved(g,r.variant));
          const card=button(g.title,()=>go(g.id,saved(view.id+g.id)??pending[0]?.variant));
          card.className='review-entry';
          card.append(el('small',g.screens+' screens · '+pending.length+' of '+g.representatives.length+' variants pending'));
          list.append(card);
        }
      };
      filter.oninput=update;
      update();
      return;
    }
    header.focus({preventScroll:true});
    const reps=group.representatives;
    const i=Math.max(0,reps.findIndex(r=>r.variant===params.get('variant')));
    const rep=reps[i]!;
    const id=group.id;
    address(id,rep.variant);
    save(view.id+id,rep.variant);
    const nav=el('div');nav.className='dock-row';
    const prev=button('‹',()=>go(id,reps[i-1]!.variant)),next=button('›',()=>go(id,reps[i+1]!.variant));
    prev.disabled=i===0;next.disabled=i===reps.length-1;
    prev.ariaLabel='Previous representative';next.ariaLabel='Next representative';
    nav.append(prev,el('strong',(i+1)+' / '+reps.length),next);
    const status=el('p');
    root.append(button('All changes',()=>go('all')),el('p',group.intent),el('p',group.component+' · '+group.screens+' screens · '+group.combinations+' combinations · '+group.exceptions.length+' exceptions'),
      status,el('small',view.verification),nav,el('strong',rep.key),el('p',rep.count+' equivalent displays'+(approved(group,rep.variant)?' · Approved':'')));
    const detail=await load<Pair>('&change='+id+'&variant='+rep.variant,session.nonce);
    if(!root.isConnected)return;
    const modes=el('div');modes.className='dock-row';
    const area=el('div');area.className='change-images';
    const observed=()=>reps.filter(r=>saved(view.id+r.variant+id)==='seen').map(r=>r.variant);
    const progress=()=>{status.textContent=observed().length+' inspected · '+reps.filter(r=>!approved(group,r.variant)).length+' pending'};
    progress();
    const seen=new Set<string>();
    let zoom=false;
    const display=(mode:string)=>{
      save('mode',mode);
      for(const b of modes.querySelectorAll('button'))b.ariaPressed=String(b.textContent===mode);
      const names=mode==='Compare'?['before','after']:[mode.toLowerCase()];
      area.replaceChildren();
      area.classList.toggle('zoom',zoom);
      for(const name of names){
        const frame=el('figure'),img=el('img');
        img.alt=group.title+' '+name;
        img.onload=()=>{
          if(!img.isConnected)return;
          seen.add(name);
          if(seen.has('before')&&seen.has('after')){save(view.id+rep.variant+id,'seen');progress()}
          const b=detail.detail.pixels.bounds;
          if(zoom&&b){
            frame.scrollTop=Math.max(0,b[1]!-30);
            frame.scrollLeft=Math.max(0,b[0]!-30);
          }
        };
        img.onerror=()=>fail('Invalid representative image');
        img.src=detail.images[name]!;
        frame.tabIndex=0;
        frame.append(img);
        area.append(frame);
      }
    };
    for(const mode of ['Before','After','Compare','Diff'])modes.append(button(mode,()=>display(mode)));
    const zoomButton=button('Inspect component',()=>{
      zoom=!zoom;
      zoomButton.textContent=zoom?'Full page':'Inspect component';
      display(saved('mode')??'Compare');
    });
    const facts=el('details');
    facts.append(el('summary',detail.detail.pixels.count+' changed pixels · '+detail.detail.changed.length+' node changes'));
    for(const n of detail.detail.changed)facts.append(el('p',n.path+' · '+n.fields.join(', ')+(n.before!==n.after?' · '+(n.before??'—')+' → '+(n.after??'—'):'')));
    root.append(modes,zoomButton,area,facts);
    display(saved('mode')??'Compare');
    const contexts=all.filter(r=>detail.keys.some(k=>k.startsWith(r.screen+'/')));
    const picker=el('select');
    picker.ariaLabel='Affected workflow and screen';
    for(const row of contexts)picker.add(new Option(row.workflow+' · '+row.screen));
    picker.selectedIndex=contexts.findIndex(r=>r.screen===rep.key.split('/')[0]);
    const visit=(feedback:boolean)=>{
      const row=contexts[picker.selectedIndex]!;
      leaveChanges();
      jump(row,feedback,group.title+' · '+detail.keys.find(k=>k.startsWith(row.screen+'/'))+'\n');
    };
    root.append(picker,button('Open screen',()=>visit(false)),button('Request changes',()=>visit(true)));
    const exclusion=view.id+id+rep.variant+'.exclude';
    const skip=el('input');skip.type='checkbox';skip.checked=saved(exclusion)==='yes';
    const label=el('label','Leave this variant pending ');
    label.prepend(skip);
    skip.onchange=()=>save(exclusion,skip.checked?'yes':'no');
    const accept=button('Accept shared change',()=>{
      const inspected=observed();
      const remaining=reps.filter(r=>!approved(group,r.variant));
      const options=remaining.filter(r=>saved(view.id+id+r.variant+'.exclude')!=='yes');
      const dialog=el('dialog');
      dialog.className='change-confirmation';
      dialog.ariaLabel='Confirm shared change';
      const scope=el('select');
      scope.ariaLabel='Approval scope';
      scope.add(new Option('All included variants','all'));
      scope.add(new Option('Inspected variants','inspected'));
      scope.add(new Option('This variant only','one'));
      const selected=()=>options.filter(r=>scope.value==='all'||(scope.value==='one'?rep===r:inspected.includes(r.variant)));
      const summary=el('p');
      const name=el('input');name.ariaLabel='Confirm Git display name';
      const error=el('p');error.role='alert';
      const confirm=button('Confirm approval',()=>{
        confirm.disabled=true;
        void load<View>('',session.nonce,{group:id,selected:selected().map(r=>r.variant),inspected,
          reviewer:name.value,version:view.version,confirmed:true}).then(()=>{
          dialog.close();go(id,rep.variant);
        }).catch(e=>{error.textContent=String(e);update()});
      });
      const update=()=>{
        const subset=selected();
        const unseen=subset.filter(r=>!inspected.includes(r.variant)).length;
        const count=subset.reduce((sum,r)=>sum+r.count,0);
        summary.textContent=subset.length+' variants · '+count+' combinations · '+(remaining.length-subset.length)+' variants excluded · '+unseen+' still need both Before and After. Overlapping changes stay protected until all are approved.';
        confirm.disabled=!view.ready||!subset.length||!!unseen||!session.reviewer||name.value!==session.reviewer;
      };
      scope.onchange=update;name.oninput=update;update();
      dialog.append(el('h2',group.title),el('p',view.verification),scope,summary,
        el('p','Type your Git display name to approve as '+session.reviewer),name,error,
        button('Cancel',()=>dialog.close()),confirm);
      dialog.onclose=()=>dialog.remove();
      root.append(dialog);dialog.showModal();
    });
    if(!approved(group,rep.variant))root.append(label,accept);
  }
  void render().catch(fail);
}

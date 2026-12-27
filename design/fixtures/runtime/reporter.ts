// Trigger the widget's own controls after its normal, origin-checked dock handshake.
export function prepareReport(mode:string) {
  const open = document.querySelector<HTMLButtonElement>('[data-feedback-toggle]');
  const frame = document.querySelector<HTMLIFrameElement>('[data-dock-app=feedback]');
  if (!frame || !open) return;
  const onReady=(event:MessageEvent)=>{
    if (event.source!==frame.contentWindow || event.origin!==location.origin || event.data?.type!=='platfolio-feedback-connected') return;
    window.removeEventListener('message',onReady);
    const doc=frame.contentDocument!;
    const get=<T extends HTMLElement>(key:string)=>doc.querySelector<T>(key)!;
    const click=(key:string)=>get<HTMLButtonElement>(key).click();
    const after=(key:string,fn:()=>void)=>{
      const observer=new MutationObserver(()=>{
        if (doc.querySelector(key)) {observer.disconnect();fn();}
      });
      observer.observe(doc,{subtree:true,childList:true});
      window.addEventListener('pagehide',()=>observer.disconnect(),{once:true});
    };
    if (['form','dock','files','upload-retry','failed','capture','redacted','expand','preview','unavailable',
      'unsupported','dock-attachment','metadata','dock-preview','sent','external'].includes(mode)) {
      if (mode!=='form' && mode!=='dock') get<HTMLTextAreaElement>('textarea').value=mode==='external'?'The DNS record remains valid, but reopening Domains returns a verified result to Pending.':'DNS verification status disappears after I reopen Domains';
      if (['files','upload-retry','dock-attachment'].includes(mode)) {
        const files=new DataTransfer();
        files.items.add(new File(['CNAME preview.studio.example'],'domain-details.txt',{type:'text/plain'}));
        const field=get<HTMLInputElement>('input[type=file]');
        field.files=files.files;
        field.dispatchEvent(new Event('change'));
      }
      if (['failed','upload-retry','sent'].includes(mode)) click('button[type=submit]');
      if (mode==='unsupported' || mode==='unavailable') {
        document.querySelector<HTMLButtonElement>('[data-capture-host]')!.disabled=true;
        document.querySelector<HTMLElement>('[data-feedback-dock] [role=status]')!.textContent=mode==='unsupported'
          ? 'This browser cannot capture the page. Attach a file or continue with text.'
          : 'Capture is unavailable. Attach a file or continue with text.';
        return;
      }
      if (['capture','redacted','expand','preview','dock-preview','dock-attachment'].includes(mode)) {
        if (mode==='expand') {
          const preview=document.querySelector<HTMLElement>('[data-capture-preview]')!;
          const expanded=new MutationObserver(()=>{
            if (!preview.hidden) {
              expanded.disconnect();
              preview.querySelector<HTMLButtonElement>('[data-zoom-capture]')?.click();
            }
          });
          expanded.observe(preview,{attributes:true,attributeFilter:['hidden']});
          window.addEventListener('pagehide',()=>expanded.disconnect(),{once:true});
        }
        document.querySelector<HTMLButtonElement>('[data-capture-host]')?.click();
        if (['redacted','dock-attachment'].includes(mode)) {
          requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('[data-approve-capture]')?.click());
        }
      }
      if (mode==='metadata') get<HTMLElement>('[data-feedback-status]').textContent='Page · Domains · Studio Workbench · Staging';
      return;
    }
    const list='[data-feedback-list]';
    if (!['list','mine','dock-list'].includes(mode)) after(list+' article button',()=>{
      after(list+' h2',()=>{
        const amount=doc.querySelector<HTMLInputElement>(list+' input[type=number]');
        if (amount && ['allocate','reserve','dock-reserve','choose','free','changed'].includes(mode)) {
          amount.value=mode==='free'?'1':mode==='choose'?'2':'3';
          amount.focus();
          if (['reserve','dock-reserve','changed'].includes(mode)) amount.form?.requestSubmit();
        }
      });
      click(list+' article button');
    });
    click('[data-feedback-tab=list]');
  };
  window.addEventListener('message',onReady);
  open.click();
  if (mode==='rejected') document.querySelector<HTMLElement>('[data-feedback-dock] [role=status]')!.textContent='This origin is not authorized to report feedback.';
}

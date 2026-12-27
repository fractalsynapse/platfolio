import { platforms } from '../../../fixtures/managed/states.ts';

// Map the product catalog's links onto the local draft releases. No provider is contacted.
export function controls(base:string) {
  function install(base:string, platforms:Record<string,{previous:string}>) {
    const route = '/dashboard/mockup-managed-app/managed-app-';
    document.addEventListener('click',event=>{
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest('a');
      if (!link) return;
      const listing = /^\/marketplace\/(treeseed|treedx)(?:\/releases(?:\/([^/]+)(\/deploy)?)?)?$/.exec(link.pathname);
      if (listing) {
        const [,platform,version,deploy] = listing;
        const page = deploy ? (platform==='treeseed'?'install':'provider-configure')
          : platform+'-'+(version ? (version===platforms[platform!]!.previous?'previous-release':'release')
          : link.pathname.endsWith('/releases')?'releases':'listing');
        link.href = base + route + page;
        return;
      }
      const fields = document.querySelectorAll<HTMLInputElement|HTMLSelectElement>('[data-deployment-field]');
      const removing = link.pathname.endsWith(route+'removed');
      if (!link.pathname.includes(route) || (!fields.length && !removing)) return;
      event.preventDefault();
      const post = document.createElement('form');
      post.method='post';
      post.action=location.pathname;
      const add = (name:string,value:string)=>{
        const input=document.createElement('input');
        input.type='hidden';
        input.name=name;
        input.value=value;
        post.append(input);
      };
      add('intent',removing?'remove':'draft');
      add('target',link.pathname.split('/').at(-1)!);
      add('platform',document.querySelector<HTMLElement>('[data-platform]')?.dataset.platform ?? '');
      for (const field of fields) {
        if (link.dataset.deploymentValidate && !field.reportValidity()) return;
        add(field.name,field.value);
        if (field instanceof HTMLSelectElement) add(field.name+'-label',field.selectedOptions[0]?.textContent ?? '');
      }
      document.body.append(post);
      post.requestSubmit();
    },true);
  }
  return '<script>('+install.toString()+')('+JSON.stringify(base)+','+JSON.stringify(platforms)+')</script>';
}

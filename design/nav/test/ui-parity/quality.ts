import type { Page } from '@playwright/test';

export async function quality(page: Page) {
  const audit = await page.evaluate(() => {
    const problems: string[] = [];
    const controls: Record<string, number> = {};
    const regions = new Set<string>();
    const root = document.documentElement;
    if ((document.scrollingElement ?? root).scrollWidth > innerWidth + 1)
      problems.push('layout: document overflow');
    if (!root.lang) problems.push('access: missing document language');
    if (!document.title.trim()) problems.push('access: missing title');
    // Only assert contrast when both painted colors are known. Do not
    // substitute white for imagery, translucent layers or a native control.
    function luminance(color: string) {
      const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
      if (!match) return;
      const values = match.slice(1).map((channel) => {
        const c = Number(channel) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * values[0]! + 0.7152 * values[1]! + 0.0722 * values[2]!;
    }
    function contrast(node: HTMLElement, key: string) {
      if (
        ![...node.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()) ||
        node.matches(':disabled,[aria-disabled=true]')
      )
        return;
      const style = getComputedStyle(node);
      const text = luminance(style.color);
      if (text === undefined) return;
      const large = parseFloat(style.fontSize) >= (Number(style.fontWeight) >= 700 ? 18.67 : 24);
      for (let parent: HTMLElement | null = node; parent; parent = parent.parentElement) {
        const layer = getComputedStyle(parent);
        if (layer.backgroundImage !== 'none' || layer.opacity !== '1') return;
        if (layer.backgroundColor === 'rgba(0, 0, 0, 0)') continue;
        const background = luminance(layer.backgroundColor);
        if (background === undefined) return;
        const ratio = (Math.max(background, text) + 0.05) / (Math.min(background, text) + 0.05);
        if (ratio < (large ? 3 : 4.5)) problems.push('access: text contrast ' + ratio.toFixed(2) + ' ' + key);
        return;
      }
    }
    const seen = new Set<string>();
    for (const node of document.querySelectorAll<HTMLElement>('[id]')) {
      if (seen.has(node.id) && node.id) problems.push('access: duplicate ID ' + node.localName);
      seen.add(node.id);
    }
    const nodes = document.querySelectorAll<HTMLElement>(
      'main, p, label, small, h1,h2,h3,h4,h5,h6, [data-region], a[href],button,input:not([type=hidden]),select,textarea,summary,img,dialog,iframe,[role],[tabindex]',
    );
    let heading = 0;
    for (const [index, node] of nodes.entries()) {
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height || getComputedStyle(node).visibility === 'hidden') continue;
      const region = node.closest('[data-region]')?.getAttribute('data-region') || 'document';
      regions.add(region);
      const role = node.getAttribute('role') || node.localName;
      const key = region + '/' + role + '[' + index + ']';
      if (node.matches('dialog,[role=dialog]') && (rect.left < -1 || rect.right > innerWidth + 1))
        problems.push('layout: dialog outside viewport ' + key);
      if (node.closest('[inert],[aria-hidden=true]')) continue;
      contrast(node, key);
      if (node.matches('img:not([alt]):not([role=presentation]):not([role=none])'))
        problems.push('access: missing alt ' + key);
      if (node.matches('iframe') && !node.title.trim() && !node.hasAttribute('aria-label'))
        problems.push('access: missing frame title ' + key);
      if (node.matches('h1,h2,h3,h4,h5,h6')) {
        const level = Number(node.localName.slice(1));
        if (heading && level > heading + 1) problems.push('access: skipped heading level ' + key);
        heading = level;
      }
      if (
        !node.matches(
          'a[href],button,input,select,textarea,summary,[role=tab],[role=menuitem],[role=button],[role=link],[role=checkbox],[role=switch]',
        )
      )
        continue;
      const state = [node.matches(':disabled,[aria-disabled=true]') ? 'disabled' : 'enabled'];
      if (node.matches(':checked')) state.push('checked');
      if (node.matches('[readonly]')) state.push('readonly');
      if (node.matches('[required]')) state.push('required');
      if (node.matches('[aria-invalid=true]')) state.push('invalid');
      for (const attr of ['expanded', 'pressed', 'selected', 'checked'])
        if (node.hasAttribute('aria-' + attr)) state.push(attr + '=' + node.getAttribute('aria-' + attr));
      const identity =
        region +
        '/' +
        role +
        (node instanceof HTMLInputElement ? '/' + node.type : '') +
        ' ' +
        state.join(' ');
      controls[identity] = (controls[identity] ?? 0) + 1;
      if (node.tabIndex > 0) problems.push('access: positive tab order ' + key);
      if (node.matches('[role=button],[role=link]') && node.tabIndex < 0 && state[0] === 'enabled')
        problems.push('access: keyboard unreachable ' + key);
      const refs = node.getAttribute('aria-labelledby')?.trim().split(/\s+/) ?? [];
      if (refs.some((id) => !document.getElementById(id)))
        problems.push('access: missing label reference ' + key);
      if (
        node.scrollWidth > node.clientWidth + 1 &&
        node.clientWidth &&
        ['hidden', 'clip'].includes(getComputedStyle(node).overflowX) &&
        getComputedStyle(node).textOverflow !== 'ellipsis' &&
        node.matches('button,summary,a')
      )
        problems.push('layout: clipped control ' + key);
    }
    const reviewComponents=[...new Set([...document.querySelectorAll('[data-review-component]')].map(el=>el.getAttribute('data-review-component')!))].sort()
    // Only ordinal positions leave this document. They are diagnostics for this capture,
    // never restoration keys for a feedback item.
    const positions=new Map<string,number[]>()
    let ordinal=0
    const targets=new Map<string,number>()
    const fallback=new Map<string,number>()
    for(const el of document.querySelectorAll('a[href],button,input:not([type=hidden]),textarea,select,summary,dialog,[role],[data-review-id]')){
      const tag=el.getAttribute('data-review-id')
      const bucket=tag?targets:fallback
      // Group untagged controls without recording their text, values or record IDs.
      const key=[el.closest('[data-region]')?.getAttribute('data-region'),el.closest('[data-review-record]')?.getAttribute('data-review-record'),
        tag??el.localName,tag?'':el.getAttribute('aria-label')??el.getAttribute('name')??el.textContent?.trim()].join('/')
      bucket.set(key,(bucket.get(key)??0)+1)
      const identity=(tag?'tag:':'fallback:')+key
      const group=positions.get(identity)??[]
      group.push(++ordinal)
      positions.set(identity,group)
    }
    const count=(map:Map<string,number>,duplicate=false)=>[...map.values()].reduce((n,v)=>n+(duplicate&&v===1?0:v),0)
    const repeated=[...positions.values()].filter(group=>group.length>1)
    const reviewTargets={repeated,tagged:count(targets),duplicates:count(targets,true),fallback:count(fallback),ambiguous:count(fallback,true)}
    return { controls, regions: [...regions], problems, reviewComponents, reviewTargets };
  });
  // Query the browser's computed accessible names, including labels and SVGs.
  const unnamed = await page
    .getByRole('button', { name: '', exact: true })
    .or(page.getByRole('link', { name: '', exact: true }))
    .or(page.getByRole('textbox', { name: '', exact: true }))
    .or(page.getByRole('checkbox', { name: '', exact: true }))
    .or(page.getByRole('combobox', { name: '', exact: true }))
    .or(page.getByRole('radio', { name: '', exact: true }))
    .evaluateAll((nodes) =>
      nodes.map(
        (node) =>
          node.localName +
          ' in ' +
          (node.closest('[data-region]')?.getAttribute('data-region') ?? 'document'),
      ),
    );
  audit.problems.push(...unnamed.map((key) => 'access: unnamed ' + key));
  return audit;
}
export type Quality = Awaited<ReturnType<typeof quality>>;

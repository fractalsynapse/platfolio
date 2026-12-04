'use strict';

const main = document.querySelector('#content');
const modal = document.querySelector('#dialog');
const paletteQuery = matchMedia('(prefers-color-scheme: dark)');
const TEAM = 'fractalsynapse';
const teamPath = '/dashboard/teams/' + TEAM;
const launchPath = teamPath + '/spokes/new';
const reviewPath = '/dashboard/changes/private-launch-demo';
const operationPath = '/dashboard/operations/private-launch-demo';
const appPath = teamPath + '/marketplace';
const firstSetupPath = '/dashboard/setup';
const packages = {
  '0.9.0': 'sha256:3c7a1e90248dfa641df13e18e060b94303ee7f0cbca679bd37ac585d0f0cc79a',
  '0.8.0': 'sha256:9d715805e9d388f160e7723d40fde5cf49a0030dc2f046b59f86f46aa616997a5',
};
const products = [
  {
    id:'treedx', title:'TreeDX', category:'Shared service', publisher:'fractalsynapse', art:'tree', symbol:'⌘',
    summary:'A Git repository API for indexing, querying, and mirroring repositories.',
    detail:'Run a private Git repository service for your apps and agents. A managed release gives you a pinned image set and an API endpoint you can bind to a consumer.',
    releases:['0.1.0','0.0.9'], requires:'Persistent storage and a host that can run the published OCI image.',
    delivery:'Pinned OCI images', provides:'Repository API over HTTPS',
  },
  {
    id:'starter-web', title:'Starter Web', category:'Starter template', publisher:'Platfolio', art:'starter', symbol:'</>',
    summary:'A web app starting point with Docker Compose and CI/CD already wired.',
    detail:'Start a new source-code project with a web frontend, an API and a deployment workflow. Your team owns the new repository and sets the release cadence.',
    releases:['0.1.1','0.1.0'], requires:'A repository you can connect to GitHub and supported hosting when you deploy.',
    delivery:'Source repository and CI/CD', provides:'Web frontend and API',
  },
  {
    id:'team-notes', title:'Team Notes', category:'Hosted application', publisher:'Preview catalog', art:'notes', symbol:'≡',
    summary:'A private workspace for team notes, decisions, and handoffs.',
    detail:'A ready-to-run web application. The publisher can provide newer releases as pinned images while your spoke retains the version you installed.',
    releases:['1.2.0','1.1.0'], requires:'A web endpoint and persistent data storage in the selected environment.',
    delivery:'Pinned OCI images', provides:'Web application',
  },
];
const stages = ['Configure','Review','Launch','First sign-in'];
const services = [['Site and API','Workspace'],['Keycloak','Identity'],['OpenBao','Secret storage'],['Postgres','Persistent data']];
const confirmations = {
  password:'Retire temporary password',
  smtp:'Verify SMTP relay',
  vault:'Verify vault readiness',
  choices:'Connect services',
};
const fixture = {
  signedIn:false, spokeScope:false, connected:false, expired:false,
  category:'All platforms', search:'', selected:null, afterSignIn:launchPath,
  project:'studio-platform', version:'0.9.0', environments:['staging'], workspace:'Internal Platfolio',
  plan:null, applied:false, phase:0, launched:false,
  ownerStep:'password', marketplace:true, registry:'included', domain:false, domainVerified:false,
  finished:false, events:[],
};
const themeQuery = new URLSearchParams(location.search).get('theme');
let themeChoice = ['light','dark','system'].includes(themeQuery) ? themeQuery : savedTheme();
let activeRoute = 'home';
let returnFocus;
let timers = [];

function savedTheme() {
  try { return localStorage.getItem('platfolio-hub-design-theme') || 'system'; }
  catch { return 'system'; }
}
function applyTheme() {
  document.documentElement.dataset.theme = themeChoice === 'system' ? paletteQuery.matches ? 'dark' : 'light' : themeChoice;
  document.querySelector('#theme-button').title = 'Appearance: ' + themeChoice;
}
paletteQuery.addEventListener('change', applyTheme);
applyTheme();

function e(value) {
  const entities = { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' };
  return String(value).replace(/[&<>"']/g, (character) => entities[character]);
}
const icon = (name) => '<i aria-hidden="true" class="icon '+name+'"></i>';
const status = (label, kind='') => '<span class="status '+kind+'">'+e(label)+'</span>';
const href = (path) => '#'+path;
function link(path, label, style='secondary', end='') {
  return '<a class="btn '+style+'" href="'+e(href(path))+'">'+e(label)+(end?icon(end):'')+'</a>';
}
function action(name, label, style='secondary', attr='') {
  return '<button type="button" class="btn '+style+'" data-action="'+name+'" '+attr+'>'+e(label)+'</button>';
}
function crumbs(items) {
  return '<nav aria-label="Breadcrumb" class="crumbs">'+items.map(([label, path], index)=>
    (index?icon('chevron'):'')+(path?
      '<a href="'+e(href(path))+'">'+e(label)+'</a>':
      '<span aria-current="page">'+e(label)+'</span>')).join('')+'</nav>';
}
function infoTable(rows) {
  return '<dl class="meta-table">'+rows.map(([name,html])=>'<div><dt>'+e(name)+'</dt><dd>'+html+'</dd></div>').join('')+'</dl>';
}
function notice(title, text, tone='') {
  return '<div class="callout '+tone+'"><strong>'+e(title)+'</strong><span>'+e(text)+'</span></div>';
}
function head(title, paragraph='', breadcrumb='', right='') {
  return '<header class="page-head">'+breadcrumb+'<div class="heading-row"><div><h1>'+e(title)+'</h1>'+
    (paragraph?'<p>'+e(paragraph)+'</p>':'')+'</div>'+right+'</div></header>';
}
function openDialog(title, html, drawer=false) {
  if (!modal.open) returnFocus = document.activeElement;
  modal.classList.toggle('drawer',drawer);
  modal.innerHTML='<div class="dialog-head"><h2 id="dialog-title">'+e(title)+'</h2><button class="icon-button" type="button" data-action="close" aria-label="Close">'+icon('close')+'</button></div><div class="dialog-body">'+html+'</div>';
  if (!modal.open) modal.showModal();
}
modal.addEventListener('close', () => { if (returnFocus?.isConnected) returnFocus.focus(); });
function openRoute(path) {
  if (modal.open) modal.close();
  if (location.hash === '#'+path) render(true);
  else location.hash = path;
}
function log(operation, label) {
  fixture.events.push({operation,label});
}
function stepper(current) {
  return '<ol class="stepper" aria-label="Launch progress">'+stages.map((name,index)=>
    '<li '+(index===current?'aria-current="step"':index<current?'class="past"':'')+'><span class="step-dot" aria-hidden="true">'+(index<current?'✓':index+1)+'</span><span>'+name+'</span></li>').join('')+'</ol>';
}
function cover(product) {
  return '<div class="cover '+product.art+'" aria-hidden="true"><span class="cover-symbol">'+e(product.symbol)+'</span></div>';
}
function productCard(product) {
  return '<a class="card" href="'+href('/marketplace/'+product.id)+'">'+cover(product)+'<div class="card-content"><span class="card-heading"><h3>'+product.title+'</h3>'+
    icon('arrow')+'</span><p>'+product.summary+'</p><p class="meta"><span class="kind">'+product.category+'</span><span>'+product.publisher+'</span></p></div></a>';
}
function homePage() {
  return '<div class="wrap home">'+
    '<section class="hero"><div class="hero-content"><span class="eyebrow">Open-source application hosting</span><h1>A private home for your apps.</h1><p>Find platforms in the marketplace. Deploy and connect them in your own private Platfolio on Railway.</p><div class="btn-row">'+
    link('/marketplace','Explore platforms','primary','arrow')+link('/run-private','Run private Platfolio')+
    '</div></div><div class="hero-art" aria-hidden="true"></div></section>'+
    '<section aria-labelledby="home-platform-title"><div class="section-head"><div><h2 id="home-platform-title">Explore platforms</h2><p>Start a project, add a service, or install an app.</p></div><a class="text-button" href="#/marketplace">View marketplace '+icon('arrow')+'</a></div><div class="catalog-grid">'+products.map(productCard).join('')+'</div></section>'+
    '<section class="feature-band" aria-label="How Platfolio works"><div><h3>Launch a private workspace</h3><p>Connect Railway and launch Platfolio from the hub.</p></div><div><h3>Deploy with Compose</h3><p>Use a marketplace release or bring your existing Docker Compose project.</p></div><div><h3>Manage on your spoke</h3><p>Keep app configuration, credentials, and operations in the private workspace.</p></div></section></div>';
}
const categories = ['All platforms','Starter template','Shared service','Hosted application'];
const categoryLabels = ['All platforms','Starter templates','Shared services','Hosted applications'];
function filterButtons() {
  return '<h2>Platform types</h2>'+categories.map((category,index)=>
    '<button class="filter" data-action="filter" data-category="'+category+'" aria-pressed="'+(fixture.category===category)+'"><span>'+
    categoryLabels[index]+'</span><span class="filter-count">'+(index===0?products.length:products.filter(p=>p.category===category).length)+'</span></button>').join('');
}
function marketplacePage() {
  return '<div class="wrap">'+head('Marketplace','Find starters, shared services, and ready-to-run apps for your private Platfolio.',
    crumbs([['Home','/'],['Marketplace',null]]),link('/run-private','Run private Platfolio','secondary','arrow'))+
    '<div class="catalog-layout"><nav id="filters" class="filters" aria-label="Platform types">'+filterButtons()+
    '</nav><section aria-label="Platform results"><label class="search-field">'+icon('search')+'<span class="sr-only">Search platforms</span>'+
    '<input id="platform-search" type="search" placeholder="Search platforms, publishers, or capabilities" value="'+e(fixture.search)+'"></label>'+
    '<div id="market-results"></div><div class="catalog-next"><div><h2>Already have a Docker Compose project?</h2><p class="description">Import it from your private Platfolio workspace.</p></div>'+
    link('/run-private','Set up a workspace','secondary','arrow')+'</div></section></div></div>';
}
function fillMarketplace() {
  const result = document.querySelector('#market-results');
  if (!result) return;
  const q = fixture.search.trim().toLowerCase();
  const shown = products.filter(product =>
    (fixture.category==='All platforms'||product.category===fixture.category) &&
    [product.title,product.publisher,product.summary,product.category,product.provides].some(value=>value.toLowerCase().includes(q)));
  result.innerHTML='<div class="catalog-status"><span role="status">'+shown.length+(shown.length===1?' platform':' platforms')+
    '</span><span class="small">Preview catalog</span></div>'+
    (shown.length?'<div class="catalog-grid">'+shown.map(productCard).join('')+'</div>':
      '<div class="empty"><h2>No platforms match</h2><p class="subdued">Try another search or reset the platform type.</p>'+action('clear-filters','Clear filters','secondary small')+'</div>');
}
function releasePage(product, version) {
  const breadcrumb = [['Home','/'],['Marketplace','/marketplace'],[product.title,version?'/marketplace/'+product.id:null]];
  if (version) breadcrumb.push(['Version '+version,null]);
  const choice = version ? action('use-release','Use in private Platfolio','primary wide','data-product="'+product.id+'" data-version="'+version+'"'):
    link('/marketplace/'+product.id+'/releases/'+product.releases[0],'View latest release','primary wide');
  return '<div class="wrap">'+head(version?product.title+' '+version:product.title,product.summary,crumbs(breadcrumb),
    '<span class="kind">'+product.category+'</span>')+
    '<div class="detail-layout"><section class="card">'+cover(product)+'<div class="panel-pad"><h2>'+(version?'Release contents':'About '+product.title)+'</h2><p class="description">'+product.detail+'</p>'+
    '<div class="release-row"><span><strong>Delivery</strong><br><span class="description">'+product.delivery+'</span></span><span class="kind">'+(version?'Pinned '+version:'Release-based')+'</span></div>'+
    '<div class="release-row"><span><strong>Requirements</strong><br><span class="description">'+product.requires+'</span></span></div></div></section>'+
    '<aside class="stack"><section class="panel panel-pad"><h2>Install on a private workspace</h2><p class="description">From a spoke, prepare an app using this exact release.</p>'+
    '<div style="margin-top:12px">'+choice+'</div></section><section class="panel panel-pad"><h2>Releases</h2>'+product.releases.map(item=>
      '<div class="release-row"><a href="#/marketplace/'+product.id+'/releases/'+item+'" '+(item===version?'aria-current="page"':'')+'><code>'+item+'</code></a><span class="kind">'+(item===version?'Selected':item===product.releases[0]?'Latest sample':'Earlier sample')+'</span></div>').join('')+
    '</section></aside></div></div>';
}
function selectionBanner() {
  if (!fixture.selected) return '';
  return notice('Selected release · '+fixture.selected.title+' '+fixture.selected.version,
    'This release stays selected through sign-in, Railway authorization, and private workspace setup.');
}
function runPrivatePage() {
  return '<div class="wrap">'+head('Run private Platfolio','Launch a workspace to deploy and manage your apps privately.',
    crumbs([['Home','/'],['Run private Platfolio',null]]))+
    '<div class="detail-layout"><section class="panel overview-box"><h2>Start on Railway</h2><p class="description">Choose the Railway workspace where Platfolio will run. Review the release, environments, and planned resources before you launch.</p>'+
    '<ul class="how"><li>Pick a project name and environments.</li><li>Connect Railway if your team needs a grant.</li><li>Finish first sign-in in your private workspace.</li></ul>'+selectionBanner()+
    '<div class="btn-row">'+action('begin-launch','Set up private Platfolio','primary')+link('/marketplace','Explore platforms')+'</div></section>'+
    '<aside class="panel context"><h2>What runs privately</h2><p>The spoke runs its own Keycloak and OpenBao. Manage apps, credentials, and backups there.</p><h3>Hosting costs</h3><p>Railway bills usage in the workspace you choose.</p></aside></div></div>';
}
function loginPage() {
  return '<div class="wrap"><section class="panel signin-card"><a class="wordmark" href="#/" aria-label="Platfolio home"><img src="../../../apps/site/public/platfolio-wordmark.png" alt="Platfolio"></a>'+
    '<h1>Sign in to the hub</h1><p class="description">Continue with the example owner account. In the product, your Keycloak session returns you to the same authorized action.</p>'+
    action('sign-in-demo','Continue as demo owner','primary wide')+link('/run-private','Back to private setup')+'</section></div>';
}
function sidebar() {
  return '<nav class="panel workspace-nav" aria-label="Team workspace"><div class="workspace-name"><span class="mark sm">FS</span>'+TEAM+'</div>'+
    '<a href="#/dashboard"><span aria-hidden="true">◫</span>Overview</a><a class="active" href="#'+teamPath+'/spokes"><span aria-hidden="true">▦</span>Spokes</a>'+
    '<a href="#/marketplace"><span aria-hidden="true">⊞</span>Marketplace</a></nav>';
}
function launchFrame(current,title,description,mainHtml,context='') {
  return '<div class="wrap">'+head(title,description,crumbs([['Hub','/'],[TEAM,'/dashboard'],['Spokes',teamPath+'/spokes'],[title,null]]))+
    '<div class="launch-layout">'+sidebar()+'<div class="launch-body">'+stepper(current)+selectionBanner()+
    '<div class="launch-columns '+(current===1?'review-layout':'')+'"><div class="stack">'+mainHtml+'</div>'+context+'</div></div></div></div>';
}
function launchContext(extended=false) {
  return '<aside class="panel context"><h2>Deployment target</h2>'+infoTable([
    ['Hub team',TEAM],['Railway workspace',e(fixture.workspace)],['Project',e(fixture.project||'Name your project')],
    ['Environments',e(fixture.environments.join(', ')||'Choose at least one')],['Package','<code>Platfolio '+e(fixture.version)+'</code>'],
  ])+(extended?'<div class="proof-details"><h3>Installer digest</h3><code>'+packages[fixture.version]+'</code></div>':'')+
    '<h3>Provider billing</h3><p>Resource usage is billed by Railway.</p></aside>';
}
function planIdentity() {
  return JSON.stringify([TEAM,fixture.workspace,fixture.project,fixture.version,fixture.environments]);
}
function launchPage() {
  const checked = (name) => fixture.environments.includes(name)?'checked':'';
  return launchFrame(0,'Launch private Platfolio','Configure the spoke for '+TEAM+'.',
    '<form id="launch-form" class="panel form"><section><h2>Project configuration</h2><p class="description">Platfolio creates the project using a pinned installer package.</p></section>'+
    '<div class="field"><label for="project-name">Project name</label><input id="project-name" name="project" required maxlength="63" pattern="[a-z0-9][a-z0-9\\-]{0,62}" value="'+e(fixture.project)+'" aria-describedby="project-help"><p id="project-help" class="description">Use lowercase letters, numbers, and hyphens.</p></div>'+
    '<fieldset class="field" aria-describedby="environment-help"><legend>Environments</legend>'+
    '<label class="choice"><input type="checkbox" name="environment" value="staging" '+checked('staging')+'>Staging <span>Test deployments here first</span></label>'+
    '<label class="choice"><input type="checkbox" name="environment" value="production" '+checked('production')+'>Production <span>Run your teams’ apps here</span></label><span class="description" id="environment-help"></span></fieldset>'+
    '<div class="field"><label for="installer-version">Installer release</label><select id="installer-version" name="version">'+Object.keys(packages).map(version=>
      '<option '+(version===fixture.version?'selected':'')+'>'+version+'</option>').join('')+'</select></div>'+
    '<section><h2>Hosting</h2><p class="description">Railway · '+e(fixture.workspace)+'</p>'+
    '<div class="btn-row" style="margin-top:7px">'+
    (fixture.connected?status('Connection verified','ok'):fixture.expired?status('Authorization expired','warn'):status('Connection required','warn'))+
    (fixture.connected?'':action('railway',fixture.expired?'Reconnect Railway':'Connect Railway','secondary small'))+'</div></section>'+
    '<div class="form-foot">'+link(teamPath+'/spokes','Back to Spokes','secondary')+'<button class="btn primary" type="submit">Review launch plan '+icon('arrow')+'</button></div></form>',
    launchContext());
}
function reviewPage() {
  return launchFrame(1,'Review private launch','Approve the exact target and installer before creating the project.',
    '<section class="panel form"><div><h2>Resources to create</h2><p class="description">The resources below are provisioned for each selected environment.</p></div>'+
    '<ul class="service-list">'+services.map(([name,meaning])=>'<li><strong>'+name+'</strong><span class="kind">'+meaning+'</span></li>').join('')+'</ul>'+
    notice('Permissions','The Railway grant applies to this workspace so Platfolio can create and verify the project. Your spoke manages its own applications and secrets.')+
    '<details class="proof-details"><summary>Plan provenance</summary>'+infoTable([['Plan ID','<code>private-launch-demo</code>'],['Expected project',e(fixture.project)],['Package digest','<code>'+packages[fixture.version]+'</code>']])+'</details>'+
    '<div class="form-foot">'+link(launchPath,'Edit configuration','secondary')+action('apply','Approve and launch','primary')+'</div></section>',
    launchContext(true));
}
function domainsPanel() {
  return '<section class="panel panel-pad"><h2>Custom domain</h2>'+
    (!fixture.domain?'<p class="description">Add a hostname for the private workspace when you are ready.</p><div class="btn-row" style="margin-top:8px">'+action('domain-add','Preview DNS instructions','secondary small')+'</div>':
    '<div class="proof"><div class="btn-row">'+status(fixture.domainVerified?'DNS verified':'DNS pending',fixture.domainVerified?'ok':'warn')+
    status(fixture.domainVerified?'HTTPS ready':'HTTPS pending',fixture.domainVerified?'ok':'warn')+'</div>'+
    infoTable([['Type','<code>CNAME</code>'],['Name','<code>workspace.example</code>'],['Value','<code>studio.up.railway.example</code>']])+
    '<p class="description">Add the record in your DNS provider. These values are examples.</p><div class="btn-row">'+action('domain-copy','Copy record','secondary small')+
    (fixture.domainVerified?'':action('domain-verify','Simulate DNS verification','secondary small'))+'<span id="copy-status" role="status" class="small"></span></div></div>')+'</section>';
}
function operationPage() {
  const ready = fixture.phase===3;
  const label = ['Queued','Applying','Verifying','Verified'][fixture.phase];
  const messages = [
    'The approved request is in the launch journal.',
    'Railway is creating the project and its services.',
    'Platfolio is checking the deployed services and setup URL.',
    'The sample site, API, Keycloak and OpenBao readiness checks passed.',
  ];
  const rows = [
    ['00:00','Launch approved for '+fixture.project],
    ['00:01','Project created in '+fixture.workspace],
    ['00:03','Railway services reported ready'],
    ['00:05','Sample setup URL checked'],
  ];
  return launchFrame(2,ready?'Private workspace is ready':'Launch progress',
    ready?'Continue on the private installation to finish owner setup.':'Follow the same operation after authorization or a browser return.',
    '<section class="panel form"><div class="heading-row"><h2>'+e(fixture.project)+'</h2>'+status(label,ready?'ok':'')+'</div>'+
    '<p role="status" class="description">'+messages[fixture.phase]+'</p><ol class="timeline">'+rows.slice(0,fixture.phase+1).map(([when,message])=>
      '<li><time>'+when+'</time><span>'+e(message)+'</span></li>').join('')+'</ol>'+
    '<div class="form-foot">'+link(teamPath+'/spokes','Back to Spokes','secondary')+
    (ready?action('first-owner','Continue to first sign-in','primary'):action('check-launch','Refresh status','secondary'))+'</div></section>'+
    (ready?domainsPanel():''), launchContext(true));
}
function ownerSetupPage() {
  const steps = ['Temporary password','SMTP relay','OpenBao','Marketplace and registry'];
  const order = Object.keys(confirmations);
  const i = order.indexOf(fixture.ownerStep);
  const content = [
    '<p class="description">On the private sign-in page, use the temporary owner password from the hub. Choose a new password. The temporary one then expires.</p>'+
    notice('Preview handoff','This demo skips entering a password and continues as the private owner.'),
    '<p class="description">Verify the relay used for account recovery and app notifications.</p>'+
    infoTable([['Host','<code>smtp.example</code>'],['Port','<code>465</code>'],['User','<code>mail@workspace.example</code>']]),
    '<p class="description">Check the spoke’s own OpenBao service and save its recovery material privately.</p>'+
    notice('Spoke custody','The recovery material and seal key belong to this installation.'),
    '<label class="choice"><input type="checkbox" data-choice="marketplace" '+(fixture.marketplace?'checked':'')+'> Connect to the Platfolio marketplace</label>'+
    '<label class="choice"><input type="checkbox" data-choice="registry" '+(fixture.registry==='included'?'checked':'')+'> Use the included Platfolio registry</label>'+
    '<p class="description" id="registry-choice">'+(fixture.registry==='included'?'Platfolio provisions and verifies the registry for this spoke.':'The guided setup connects an existing registry and verifies pull access.')+'</p>',
  ];
  return '<div class="wrap setup-grid">'+head('Finish private workspace setup','You are on the private installation in this preview.',
    crumbs([['Private Platfolio',null],[fixture.project,null]]))+stepper(3)+
    '<div class="detail-layout" style="margin-top:13px"><section class="panel form"><div><h2>'+steps[i]+'</h2><p class="description">Step '+(i+1)+' of '+steps.length+'</p></div>'+
    content[i]+'<div class="form-foot">'+link(operationPath,'Back to hub','secondary')+
    action('setup-next',confirmations[fixture.ownerStep],'primary')+'</div></section>'+
    '<aside class="panel context"><h2>Setup checklist</h2><ul class="service-list">'+steps.map((step,index)=>
      '<li><span>'+step+'</span>'+status(index<i?'Done':index===i?'Current':'Next',index<i?'ok':index===i?'warn':'')+'</li>').join('')+'</ul></aside></div></div>';
}
function spokeHomePage() {
  const choice = fixture.selected?notice(fixture.selected.title+' '+fixture.selected.version+' is selected',
    fixture.marketplace?'The private workspace is connected to the marketplace. This exact release can be prepared here.':
      'Connect the marketplace on the spoke to prepare this release.'):'';
  return '<div class="wrap setup-grid">'+head('Private workspace is ready','Manage apps and connections from '+fixture.project+'.',
    crumbs([['Private Platfolio',null],['Marketplace',null]]))+
    '<div class="detail-layout"><div class="stack"><section class="panel overview-box"><h2>'+e(fixture.project)+'</h2>'+
    notice('Owner setup complete','Private identity, recovery mail, and vault readiness are verified in this preview.','success')+choice+
    '<div class="btn-row">'+(fixture.selected&&fixture.marketplace?action('prepare-selected','Preview selected release','primary'):link('/marketplace','Explore platforms','primary'))+
    link(teamPath+'/spokes','Back to hub Spokes','secondary')+'</div><div id="prepared-release"></div></section></div>'+
    '<aside class="panel context"><h2>Connections</h2>'+infoTable([['Marketplace',fixture.marketplace?'Connected':'Skipped'],['Registry',fixture.registry==='included'?'Included registry':'Existing registry'],['Railway workspace',e(fixture.workspace)]])+'</aside></div></div>';
}
function teamPage(workspaces=false) {
  const row = fixture.launched?'<div class="release-row"><div><a href="'+href(operationPath)+'"><strong>'+e(fixture.project)+'</strong></a><p class="description">'+e(fixture.workspace)+'</p></div>'+
    status(fixture.finished?'Ready':'Owner setup pending',fixture.finished?'ok':'warn')+'</div>':
    fixture.applied?'<div class="release-row">'+link(operationPath,'View launch progress')+status('Applying')+'</div>':
    '<p class="description">Launch the first private Platfolio for your team.</p>';
  return '<div class="wrap">'+head(workspaces?'Your workspaces':'Spokes',workspaces?'Choose a team or private installation.':'Private Platfolio installations managed by '+TEAM+'.',
    crumbs([['Hub','/'],[workspaces?'Workspaces':TEAM,null]]),
    link(launchPath,'Launch private Platfolio','primary','arrow'))+
    '<div class="launch-layout">'+sidebar()+'<section class="panel panel-pad"><h2>'+TEAM+'</h2>'+row+'</section></div></div>';
}
function signedRoute(path) {
  if (fixture.signedIn) return true;
  fixture.afterSignIn=path;
  if (location.hash!=='#/sign-in') location.replace('#/sign-in');
  return false;
}
function render(focus=false) {
  const path = location.hash.startsWith('#/') ? location.hash.slice(1) : '/';
  fixture.spokeScope = path===firstSetupPath||path===appPath;
  let page;
  if (path==='/') { activeRoute='home'; page=homePage(); }
  else if (path==='/marketplace') { activeRoute='marketplace'; page=marketplacePage(); }
  else if (path.startsWith('/marketplace/')) {
    const [, , id, releases, version] = path.split('/');
    const product=products.find(item=>item.id===id);
    if (!product||(releases&&releases!=='releases')||(releases&&!product.releases.includes(version))) {
      activeRoute='marketplace'; page='<div class="wrap">'+head('Release unavailable')+link('/marketplace','Back to marketplace')+'</div>';
    } else { activeRoute=version?'marketplace-release':'marketplace-listing'; page=releasePage(product,version); }
  } else if (path==='/run-private') { activeRoute='run-spoke'; page=runPrivatePage(); }
  else if (path==='/sign-in') {
    if (fixture.signedIn) { location.replace('#'+fixture.afterSignIn); return; }
    activeRoute='sign-in'; page=loginPage();
  } else if (!signedRoute(path)) return;
  else if (path===launchPath) {
    if (fixture.applied) { location.replace('#'+operationPath); return; }
    activeRoute='new-spoke'; page=launchPage();
  }
  else if (path===reviewPath) {
    if (fixture.applied) { location.replace('#'+operationPath); return; }
    if (!fixture.connected||fixture.plan!==planIdentity()) { location.replace('#'+launchPath); return; }
    activeRoute='review-plan'; page=reviewPage();
  } else if (path===operationPath) {
    if (!fixture.applied) { location.replace('#'+launchPath); return; }
    activeRoute='operation'; page=operationPage();
  } else if (path===firstSetupPath) {
    if (!fixture.launched) { location.replace('#'+launchPath); return; }
    activeRoute='owner-setup'; page=ownerSetupPage();
  } else if (path===appPath) {
    if (!fixture.finished) { location.replace('#'+firstSetupPath); return; }
    activeRoute='team-marketplace'; page=spokeHomePage();
  } else {
    activeRoute=path==='/dashboard'?'workspace':'spokes'; page=teamPage(path==='/dashboard');
  }
  main.innerHTML=page;
  fillMarketplace();
  document.title=(main.querySelector('h1')?.textContent ?? 'Platfolio')+' · Design preview';
  document.querySelector('#installation-label').textContent=fixture.spokeScope?'Private workspace':'Hub';
  document.querySelector('#top-nav').innerHTML=[
    ['Marketplace','/marketplace',activeRoute.startsWith('marketplace')],
    [fixture.signedIn?'Spokes':'Run private Platfolio',fixture.signedIn?teamPath+'/spokes':'/run-private',path.startsWith(teamPath+'/spokes')||path==='/run-private'],
  ].map(([label,where,current])=>'<a href="#'+where+'" '+(current?'aria-current="page"':'')+'>'+label+'</a>').join('');
  document.querySelector('#account').innerHTML=fixture.signedIn?
    '<button class="icon-button" data-action="account" aria-label="Account"><span class="avatar">AD</span></button>':
    activeRoute==='sign-in'?'':link('/sign-in','Sign in','secondary small signin');
  if (focus) {
    window.scrollTo(0,0);
    main.focus({preventScroll:true});
  }
}
function beginLaunch() {
  fixture.afterSignIn=launchPath;
  if (!fixture.signedIn) log('Preview browser state','Kept the exact selected release while the demo owner signs in');
  openRoute(fixture.signedIn?launchPath:'/sign-in');
}
function connectRailway() {
  log('beginConnection','Opened provider consent for '+fixture.workspace);
  openDialog('Connect Railway',
    notice('Simulated provider consent','Review the exact Railway workspace, then return to the same launch.')+
    infoTable([['Workspace',e(fixture.workspace)],['Purpose','Create and verify this private Platfolio project'],['Return to','<code>'+e(fixture.project)+'</code>']])+
    '<div class="btn-row">'+action('railway-confirm','Authorize in preview','primary')+
    action('railway-expire','Simulate expired consent','secondary')+action('close','Cancel')+'</div>');
}
function contractsPanel() {
  const route = reviewContracts[activeRoute];
  const operations = Object.entries(route.operations);
  const recent=fixture.events.slice(-6).reverse();
  openDialog('Inspect contracts',
    '<p class="description">The draft contracts behind this mockup. URLs shown here are the proposed product addresses.</p>'+
    (['run-spoke','sign-in','new-spoke','marketplace-release'].includes(activeRoute)?
      notice('Contract review finding','The preview retains a release selected before sign-in in browser state. The draft continuation API requires a session, and its input has no listing or release ID. The contract needs an explicit pre-sign-in continuation before this can ship.','wait'):'')+
    '<section class="contract-block"><h3>Sitemap <a href="../../sitemap.yaml">Open draft</a></h3>'+
    '<code>'+e(route.path)+'</code><p class="small subdued">Route <code>'+e(activeRoute)+'</code> · '+e(route.access.replaceAll('_',' '))+'</p></section>'+
    '<section class="contract-block"><h3>OpenAPI <a href="../../openapi.yaml">Open draft</a></h3>'+
    (operations.length?'<ul>'+operations.map(([name,operation])=>
      '<li><code>'+e(operation.method+' '+operation.path)+'</code><br><span class="small subdued">'+e(name)+' · '+e(operation.actor.replaceAll('_',' '))+'</span></li>').join('')+'</ul>':
      '<p class="small subdued">This step uses browser navigation or the identity handoff.</p>')+'</section>'+
    '<section class="contract-block"><h3>MCP <a href="../../mcp.yaml">Open draft</a></h3>'+
    (route.tools.length?'<ul>'+route.tools.map(tool=>'<li><code>'+e(tool.name)+'</code></li>').join('')+'</ul>':
      '<p class="small subdued">There is no product MCP tool for this step.</p>')+
    (activeRoute==='review-plan'?'<p class="small subdued">A human approves the plan in the browser. An authorized agent may apply the approved plan.</p>':'')+'</section>'+
    (recent.length?'<section class="contract-block"><h3>Preview trace</h3><ul>'+recent.map(item=>'<li><code>'+e(item.operation)+'</code><br><span class="small subdued">'+e(item.label)+'</span></li>').join('')+'</ul></section>':''),true);
}
function finishLaunchPhase(index) {
  if (fixture.phase>=index) return;
  fixture.phase=index;
  if (index===3) {
    fixture.launched=true;
    log('getOperation','Verified the exact pinned sample workspace');
  }
  if (activeRoute==='operation'&&!modal.open) render(false);
}
function startOperation() {
  if (fixture.applied) { openRoute(operationPath); return; }
  if (!fixture.connected||fixture.plan!==planIdentity()) { openRoute(launchPath); return; }
  fixture.applied=true;
  fixture.phase=0;
  log('approvePlan','Demo owner approved the project, provider target, and pinned installer');
  log('applyPlan','Applied the exact approved launch plan');
  openRoute(operationPath);
  timers = [1,2,3].map((phase)=>setTimeout(()=>finishLaunchPhase(phase),phase*900));
}
function continueSetup() {
  if (fixture.ownerStep==='password') { fixture.ownerStep='smtp'; }
  else if (fixture.ownerStep==='smtp') { log('verifyMail','Verified the sample shared SMTP relay'); fixture.ownerStep='vault'; }
  else if (fixture.ownerStep==='vault') { log('getVault','Checked the sample spoke vault'); fixture.ownerStep='choices'; }
  else {
    log('setSetupChoice','Saved enrollment and registry choices in the private workspace');
    if (fixture.marketplace) log('enrollMarketplace','Connected the matching hub team');
    log(fixture.registry==='included'?'provisionIncludedRegistry':'attachExistingRegistry','Verified the sample registry connection');
    fixture.finished=true;
    openRoute(appPath);
    return;
  }
  render(true);
}
const handlers = {
  close:()=>modal.close(),
  menu:()=>openDialog('Platfolio','<a class="menu-item" href="#/">Home '+icon('arrow')+'</a><a class="menu-item" href="#/marketplace">Marketplace '+icon('arrow')+'</a><a class="menu-item" href="#/run-private">Run private Platfolio '+icon('arrow')+'</a>'+
    (fixture.signedIn?'<a class="menu-item" href="#/dashboard">Your workspaces '+icon('arrow')+'</a>':'')),
  search:()=>openDialog('Search or go to','<form id="global-search"><label class="search-field">'+icon('search')+'<span class="sr-only">Search the marketplace</span><input type="search" name="q" placeholder="Search the marketplace" autofocus></label><div class="btn-row" style="margin-top:10px"><button class="btn primary" type="submit">Search platforms</button></div></form>'),
  theme:()=>openDialog('Appearance',['system','light','dark'].map(name=>'<button class="menu-item" data-action="choose-theme" data-theme-choice="'+name+'" aria-pressed="'+(themeChoice===name)+'">'+name[0].toUpperCase()+name.slice(1)+(themeChoice===name?'<span aria-hidden="true">✓</span>':'')+'</button>').join('')),
  'choose-theme':(button)=>{
    themeChoice=button.dataset.themeChoice;
    try { localStorage.setItem('platfolio-hub-design-theme',themeChoice); } catch { /* Theme remains active in this preview. */ }
    applyTheme(); modal.close();
  },
  account:()=>openDialog('Demo account','<p><strong>Adrian · Sample owner</strong></p><p class="description">Team · '+TEAM+'</p><a class="menu-item" href="#/dashboard">Your workspaces '+icon('arrow')+'</a>'+action('sign-out','Reset preview session')),
  'sign-out':()=>{
    timers.forEach(clearTimeout);
    Object.assign(fixture,{signedIn:false,connected:false,expired:false,selected:null,plan:null,applied:false,launched:false,phase:0,finished:false,ownerStep:'password',domain:false,domainVerified:false,events:[]});
    openRoute('/');
  },
  'use-release':(button)=>{
    const item=products.find(product=>product.id===button.dataset.product);
    if (!item?.releases.includes(button.dataset.version)) return;
    fixture.selected={id:item.id,title:item.title,version:button.dataset.version};
    log('getPlatformRelease','Selected '+item.title+' '+button.dataset.version);
    openRoute(fixture.finished?appPath:'/run-private');
  },
  'begin-launch':beginLaunch,
  'sign-in-demo':()=>{
    fixture.signedIn=true;
    log('getSession','Resolved the demo owner and original team action');
    openRoute(fixture.afterSignIn);
  },
  railway:connectRailway,
  'railway-confirm':()=>{
    fixture.connected=true; fixture.expired=false;
    log('completeIntegration','Returned to the same '+TEAM+' launch and kept its inputs');
    openRoute(launchPath);
  },
  'railway-expire':()=>{
    fixture.connected=false; fixture.expired=true;
    log('completeIntegration','Expired approval; saved project, package, and environments preserved');
    openRoute(launchPath);
  },
  apply:startOperation,
  'check-launch':()=>finishLaunchPhase(Math.min(3,fixture.phase+1)),
  'domain-add':()=>{ fixture.domain=true; log('listSpokeDomains','Read provider-issued example DNS records'); render(false); },
  'domain-verify':()=>{ fixture.domainVerified=true; log('probeSpokeDomain','Verified example DNS, HTTPS, and endpoint separately'); render(false); },
  'domain-copy':async ()=>{
    const record='CNAME workspace.example studio.up.railway.example';
    const label=document.querySelector('#copy-status');
    try { await navigator.clipboard.writeText(record); label.textContent='Record copied'; }
    catch { label.textContent=record; }
  },
  'first-owner':()=>{ log('revealSpokeBootstrap','Previewed the first-owner handoff without exposing a credential'); openRoute(firstSetupPath); },
  'setup-next':continueSetup,
  'prepare-selected':()=>{
    document.querySelector('#prepared-release').innerHTML=notice('Exact release retained',fixture.selected.title+' '+fixture.selected.version+' is the selected version for app preparation.','success');
  },
  contracts:contractsPanel,
  filter:(button)=>{
    fixture.category=button.dataset.category;
    document.querySelectorAll('.filter').forEach(filter=>filter.setAttribute('aria-pressed',String(filter.dataset.category===fixture.category)));
    fillMarketplace();
  },
  'clear-filters':()=>{
    fixture.category='All platforms'; fixture.search=''; render(false);
    document.querySelector('#platform-search').focus();
  },
};

document.addEventListener('click',event=>{
  const button=event.target.closest('[data-action]');
  if (button) handlers[button.dataset.action]?.(button);
  else if (modal.open&&event.target.closest('a[href^="#/"]')) modal.close();
  else if (event.target.closest('.skip-link')) {
    event.preventDefault();
    main.focus();
    main.scrollIntoView();
  }
});
document.addEventListener('input',event=>{
  if (event.target.id==='platform-search') {
    fixture.search=event.target.value; fillMarketplace();
  }
  if (event.target.closest('#launch-form')) {
    const form=new FormData(event.target.form);
    fixture.project=String(form.get('project'));
    fixture.version=String(form.get('version'));
    fixture.environments=form.getAll('environment');
    document.querySelector('.launch-columns .context').outerHTML=launchContext();
    document.querySelector('#environment-help').textContent='';
  }
  if (event.target.dataset.choice==='marketplace') fixture.marketplace=event.target.checked;
  if (event.target.dataset.choice==='registry') {
    fixture.registry=event.target.checked?'included':'existing';
    document.querySelector('#registry-choice').textContent=event.target.checked?
      'Platfolio provisions and verifies the registry for this spoke.':
      'The guided setup connects an existing registry and verifies pull access.';
  }
});
document.addEventListener('submit',event=>{
  if (event.target.id==='launch-form') {
    event.preventDefault();
    if (!fixture.environments.length) {
      const help=document.querySelector('#environment-help');
      help.textContent='Select at least one environment.';
      help.setAttribute('role','alert');
      event.target.querySelector('input[name="environment"]').focus();
    } else if (!fixture.connected) connectRailway();
    else {
      fixture.plan=planIdentity();
      log('planSpokeChange','Resolved the reviewed workspace, environments, and installer pin');
      openRoute(reviewPath);
    }
  }
  if (event.target.id==='global-search') {
    event.preventDefault();
    fixture.search=String(new FormData(event.target).get('q'));
    fixture.category='All platforms';
    openRoute('/marketplace');
  }
});
document.addEventListener('keydown',event=>{
  if (event.key==='/'&&!modal.open&&!event.metaKey&&!event.ctrlKey&&
      !event.target.closest('input,select,textarea,[contenteditable]')) {
    event.preventDefault(); handlers.search();
  }
});
window.addEventListener('hashchange',()=>{
  if (modal.open) modal.close();
  render(true);
});
render();

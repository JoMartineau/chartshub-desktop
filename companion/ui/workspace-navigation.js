/** Companion workspaces retain their existing DOM and live operations. */
export const WORKSPACES=Object.freeze([
 {id:'home',fr:'Accueil',en:'Overview',descriptionFr:'Découvrez, téléchargez et gérez vos charts pour vos jeux de rythme.',descriptionEn:'Discover, download, and manage charts for your rhythm games.'},
 {id:'library',fr:'Bibliothèque',en:'Library',descriptionFr:'Vos morceaux, leurs fichiers et leur état.',descriptionEn:'Your songs, files and library status.'},
 {id:'catalogue',fr:'Catalogue',en:'Catalogue',descriptionFr:'Explorez, trouvez et téléchargez des charts pour vos jeux de rythme.',descriptionEn:'Explore, find, and download charts for your rhythm games.'},
 {id:'player',fr:'Lecteur',en:'Player',descriptionFr:'Écouter les morceaux de votre bibliothèque.',descriptionEn:'Listen to songs in your library.'},
 {id:'game-editor',fr:'Éditeur du jeu',en:'Game editor',descriptionFr:'Personnaliser Clone Hero, tester les thèmes et retrouver le visuel original.',descriptionEn:'Customize Clone Hero, test themes and restore the original appearance.'},
 {id:'stream',fr:'Stream / OBS',en:'Stream / OBS',descriptionFr:'Préparer les widgets, profils et sources du stream.',descriptionEn:'Prepare stream widgets, profiles and sources.'},
 {id:'drums',fr:'Batterie / VST',en:'Drums / VST',descriptionFr:'Jouer avec un instrument virtuel et préparer le son pour OBS.',descriptionEn:'Play a virtual instrument and prepare its audio for OBS.'},
 {id:'calibration',fr:'Calibration · BETA',en:'Calibration · BETA',descriptionFr:'Préparer le connecteur et comparer vos essais audio et vidéo séparément.',descriptionEn:'Set up the connector and compare audio and video trials separately.'},
 {id:'chat',fr:'Chat',en:'Chat',descriptionFr:'Lire les messages de vos plateformes au même endroit.',descriptionEn:'Read messages from your platforms in one place.'},
 {id:'requests',fr:'Demandes',en:'Requests',descriptionFr:'Recevoir et gérer les demandes des spectateurs.',descriptionEn:'Receive and manage viewer requests.'},
 {id:'status',fr:'État',en:'Status',descriptionFr:'Connexions, bibliothèque, OBS et reprise après un redémarrage.',descriptionEn:'Connections, library, OBS and recovery after a restart.'},
 {id:'settings',fr:'Réglages',en:'Settings',descriptionFr:'Connexions du jeu, apparence, sauvegardes et mises à jour.',descriptionEn:'Game connections, appearance, backups and updates.'}
]);
const sections={'game-editor':['#game-editor-panel'],home:['#catalogue-home','#home-panel','#home-catalogue-discovery'],drums:['#drum-vst-panel'],library:['#library-panel'],catalogue:['#catalogue-panel','#downloads-panel','.floating-panels-card'],player:['#local-music-player-panel'],stream:['#performance-panel','#profiles-panel','.preview-card','#builder-inspector','.settings-card','.destinations-card','.behavior-note','#stream-panel','#session-widgets-panel','.overlay-switch'],calibration:['#calibration-panel'],chat:['#unified-chat-panel'],requests:['#song-requests-panel'],status:['#status-panel'],settings:['#language-panel','#clonehero-source','#game-filters','#simulation-panel','#theme-panel','.theme-widget-section','#updates-panel','#config-backup-panel']};
const icons = {
 home: 'm3 11 9-8 9 8 M5 10v10h5v-6h4v6h5V10',
 catalogue: 'M10 18V6l10-2v12 M10 9l10-2 M10 18c0 3-6 4-6 1s6-4 6-1 M20 16c0 3-6 4-6 1s6-4 6-1',
 library: 'M4 4h4v16H4z M10 4h4v16h-4z M16 5l3-1 4 15-3 1z',
 player: 'M9 5v14l12-7z M4 5v14',
 'game-editor': 'M6 7h12c2 0 3 1 3 3l1 7c0 3-3 4-5 2l-2-2H9l-2 2c-2 2-5 1-5-2l1-7c0-2 1-3 3-3z M8 10v5 M5.5 12.5h5 M17 11h.01 M19 14h.01',
 stream: 'M4 8a7 7 0 0 0 0 8m16-8a7 7 0 0 1 0 8M7 10a4 4 0 0 0 0 4m10-4a4 4 0 0 1 0 4 M12 11v2',
 drums: 'M3 12v2m4-5v8m5-12v14m5-11v10m4-7v3',
 calibration: 'M5 4v16m7-16v16m7-16v16M3 8h4m3 7h4m3-5h4',
 chat: 'M4 4h16v12H9l-5 4z M8 8h8m-8 4h5',
 requests: 'M7 3h10v3h3v15H4V6h3z M8 10h8m-8 4h8m-8 4h6',
 tools: 'M14.6 6a4 4 0 0 0-5 5L4 16.6a2.4 2.4 0 0 0 3.4 3.4l5.6-5.6a4 4 0 0 0 5-5l-2.4 2.4-3.4-3.4z',
 status: 'M2 12h5l3-7 4 14 3-7h5',
 settings: 'M8 3h8l1 4 4 2v6l-4 2-1 4H8l-1-4-4-2V9l4-2z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z'
};
const key='chartshub:companion-workspace-v1';
const navigationButton='[data-companion-workspace], [data-companion-nav-toggle]';
export class WorkspaceNavigation{
 constructor(root,{storage,language='fr',gameplayMeasurements=false,calibrationBeta=false}={}){
  this.root=root;this.document=root.ownerDocument;this.window=this.document.defaultView;this.storage=storage;this.language=language;this.active='home';this.nodes=new Map();this.listeners=[];
  gameplayMeasurements=gameplayMeasurements===true;calibrationBeta=gameplayMeasurements&&calibrationBeta===true;
  this.workspaces=WORKSPACES.filter(item=>item.id!=='calibration'||calibrationBeta===true);
  const calibrationPanel=root.querySelector('#calibration-panel');if(calibrationPanel)calibrationPanel.hidden=calibrationBeta!==true;
  const performancePanel=root.querySelector('#performance-panel');if(performancePanel)performancePanel.hidden=!gameplayMeasurements;
  try{this.storage??=this.window.localStorage;const saved=this.storage?.getItem(key);if(this.workspaces.some(item=>item.id===saved))this.active=saved;}catch{}
  for(const [id,selectors]of Object.entries(sections))for(const selector of selectors)for(const node of root.querySelectorAll(selector)){if((selector==='#performance-panel'&&!gameplayMeasurements)||(selector==='#calibration-panel'&&!calibrationBeta)){node.setAttribute('inert','');continue;}let allowed=this.nodes.get(node);if(!allowed){allowed=new Set();this.nodes.set(node,allowed);}allowed.add(id);}
  for(const [node,allowed]of this.nodes)node.dataset.companionWorkspaces=[...allowed].join(' ');
  this.nav=root.querySelector('#companion-workspace-nav');
  for(const button of this.nav?.querySelectorAll(navigationButton)||[]){
   const workspace=button.dataset.companionWorkspace;
   if(workspace){
    button.hidden=!this.workspaces.some(item=>item.id===workspace);
    button.toggleAttribute('inert',button.hidden);
   }
   const svg=this.document.createElementNS('http://www.w3.org/2000/svg','svg'), path=this.document.createElementNS('http://www.w3.org/2000/svg','path');
   svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.classList.add('companion-nav-icon');
   path.setAttribute('d',icons[workspace||button.dataset.companionNavToggle]);svg.append(path);
   const caption=this.document.createElement('span');caption.className='companion-nav-caption';caption.textContent=button.textContent;
   button.replaceChildren(svg,caption);
  }
  this.click=event=>{
   const button=event.target.closest?.(navigationButton);
   if(!button||!this.nav?.contains(button))return;
   const workspace=button.dataset.companionWorkspace;
   const expanded=button.getAttribute('aria-expanded')==='true';
   if(!workspace||(workspace===this.active&&expanded))this.setGroupExpanded(button,!expanded);
   else this.select(workspace,{scroll:true});
  };
  this.keys=event=>{
   const button=event.target.closest?.(navigationButton);
   if(!button||button.closest('[hidden], [inert]'))return;
   if(event.key==='Escape'){
    const group=button.closest('.companion-nav-children');
    const controller=group?this.groupController(group):button;
    if(controller?.getAttribute('aria-expanded')!=='true')return;
    event.preventDefault();
    this.setGroupExpanded(controller,false);
    controller.focus();
    return;
   }
   if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
   event.preventDefault();
   const list=[...this.nav.querySelectorAll(navigationButton)].filter(item=>!item.closest('[hidden], [inert]'));
   const at=list.indexOf(button);
   const forward=event.key==='ArrowDown'||event.key===(this.document.documentElement.dir==='rtl'?'ArrowLeft':'ArrowRight');
   const next=event.key==='Home'?0:event.key==='End'?list.length-1:(at+(forward?1:list.length-1))%list.length;
   const destination=list[next];
   destination.focus();
   if(destination.dataset.companionWorkspace)this.select(destination.dataset.companionWorkspace,{scroll:true});
  };
  this.nav?.addEventListener('click',this.click);this.nav?.addEventListener('keydown',this.keys);
  this.select(this.active);this.update(language);
 }
 setGroupExpanded(button,expanded){
  if(!button?.hasAttribute('aria-controls'))return;
  const group=this.document.getElementById(button.getAttribute('aria-controls'));
  if(!group||!this.nav?.contains(group))return;
  group.hidden=!expanded;
  button.setAttribute('aria-expanded',String(expanded));
 }
 groupController(group){
  return this.nav?.querySelector(`[aria-controls="${group.id}"]`);
 }
 select(id,{scroll=false}={}){
  if(!this.workspaces.some(item=>item.id===id))return false;
  this.active=id;this.root.dataset.workspace=id;
  for(const [node,allowed]of this.nodes){const inactive=!allowed.has(id)&&!node.closest('dialog');node.classList.toggle('workspace-inactive',inactive);if(inactive)node.setAttribute('inert','');else node.removeAttribute('inert');}
  const frame=this.root.querySelector('.workspace');if(frame){const active=[...this.nodes].some(([node,allowed])=>frame.contains(node)&&allowed.has(id));frame.classList.toggle('workspace-inactive',!active);}
  for(const button of this.nav?.querySelectorAll('[data-companion-workspace]')||[]){
   const selected=button.dataset.companionWorkspace===id;
   button.classList.toggle('is-active',selected);
   if(selected){
    button.setAttribute('aria-current','page');
    const group=button.closest('.companion-nav-children');
    this.setGroupExpanded(group?this.groupController(group):button,true);
   }else button.removeAttribute('aria-current');
  }
  try{this.storage?.setItem(key,id);}catch{}
  this.update(this.language);
  if(scroll)this.window.scrollTo({top:0,behavior:'instant'});
  this.window.dispatchEvent(new CustomEvent('companion:workspace-change',{detail:{workspace:id}}));
  this.window.requestAnimationFrame?.(()=>this.window.dispatchEvent(new Event('resize')));
  return true;
 }
 reveal(selector){const target=typeof selector==='string'?this.root.querySelector(selector):selector;if(!target||!this.root.contains(target))return false;const entry=[...this.nodes].find(([node])=>node===target||node.contains(target));return entry?this.select([...entry[1]][0]):false;}
 update(language){
  const locale=globalThis.ChartshubDesktopLocale;
  this.language=locale?.runtime.canonicalize(language)??(language==='fr'?'fr':'en');
  const tr=(fr,en)=>locale?.pair(fr,en,undefined,this.language)??(this.language==='fr'?fr:en);
  const item=WORKSPACES.find(value=>value.id===this.active);
  for(const button of this.nav?.querySelectorAll(navigationButton)||[]){
   const workspace=WORKSPACES.find(value=>value.id===button.dataset.companionWorkspace);
   const label=workspace?tr(workspace.fr,workspace.en):tr('Outils','Tools');
   button.querySelector('.companion-nav-caption').textContent=label;
   button.setAttribute('aria-label',label);
   button.title=label;
  }
  if(this.nav)this.nav.setAttribute('aria-label',tr('Rubriques du Tableau de bord','Dashboard workspaces'));
  const title=this.root.querySelector('#page-title'),description=this.root.querySelector('.page-heading .subtitle');if(title)title.textContent=item.id==='home'?'ChartsHub Desktop':tr(item.fr,item.en);if(description)description.textContent=tr(item.descriptionFr,item.descriptionEn);
 }
 dispose(){this.nav?.removeEventListener('click',this.click);this.nav?.removeEventListener('keydown',this.keys);}
}

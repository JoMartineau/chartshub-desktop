import{paintControl,paintTrail}from'./input-viewer-paint.js';
import{updateTrails,trailGeometry}from'./input-viewer-model.js';
// This renderer has no input API, device enumeration or editable configuration.
// It consumes only the director's visual projection through a read-only bridge
// or the token-protected local HTTP snapshot used by an OBS Browser Source.
const canvas=document.getElementById('output'),ctx=canvas.getContext('2d'),api=window.ChartsHubInputViewerOutput;
const stateUrl=api?null:new URL('../input-viewer-state',import.meta.url);
if(stateUrl)stateUrl.searchParams.set('token',new URLSearchParams(location.search).get('token')??'');
const ACTIVE_POLL_MS=33, STOPPED_POLL_MS=50, RETRY_POLL_MS=250, STALE_MS=600, TRAIL_FRAME_MS=1000/60-.7;
if(api)document.body.classList.add('game-output');
const locale=globalThis.ChartshubDesktopLocale;
function renderLanguage(language){
 if(language)locale?.set(language);
 if(!locale)return;
 document.getElementById('position-handle').textContent=tr('⠿ Déplacer le widget · Verrouiller depuis le Tableau de bord','⠿ Move widget · Lock it from the Dashboard');
 canvas.setAttribute('aria-label',tr('Affichage des entrées','Input display'));
}
const tr=(fr,en)=>locale.pair(fr,en);
window.addEventListener('chartshub:locale-ready',()=>renderLanguage());
renderLanguage(api?.language);
let state=null,previous={},trails=[],lastReply=0,stopped=false,configBytes='',frame=null,timer=null,staleTimer=null;
let lastPressSequence=0,lastRevision=-1,lastDraw=-Infinity,dirty=false,resolutionQuery;
function queueDraw(invalidate=false){
 if(stopped)return;
 if(invalidate)dirty=true;
 if(frame===null)frame=requestAnimationFrame(draw);
}
function checkFreshness(){
 if(stopped||staleTimer!==null||state?.phase!=='running'||!Object.values(state.pressed).some(Boolean))return;
 staleTimer=setTimeout(()=>{
  staleTimer=null;
  if(state?.phase!=='running'||!Object.values(state.pressed).some(Boolean))return;
  if(performance.now()-lastReply>=STALE_MS)queueDraw(true);
  else checkFreshness();
 },Math.max(1,Math.ceil(STALE_MS-(performance.now()-lastReply))));
}
function acceptPresses(value,now){
 if(!value.config?.trails.enabled||!value.config.trails.intensity||!Array.isArray(value.recentPresses))return false;
 const wallNow=Date.now(),received=[];
 for(const {id,at,sequence} of value.recentPresses){
  if(sequence<=lastPressSequence)continue;
  lastPressSequence=sequence;
  const age=wallNow-at;
  if(age>=0&&age<value.config.trails.durationMs)received.push({id,at:now-age});
 }
 if(!received.length)return false;
 // A tap can start and end between two polls. Paint its afterglow at the
 // original press time while leaving the released control in its idle state.
 trails.push(...received);
 trails.sort((a,b)=>a.at-b.at);
 previous={...previous,...Object.fromEntries(received.map(({id})=>[id,true]))};
 return true;
}
function accept(value){
 if(!value||value.version!==1||!['running','stopped'].includes(value.phase)||!Number.isSafeInteger(value.revision)||(value.config!==null&&(!Array.isArray(value.config.controls)||value.config.controls.length>24)))throw Error('Invalid display snapshot');
 const restarted=value.revision<lastRevision;
 const now=performance.now(),changed=!state||value.revision!==lastRevision||value.phase!==state.phase;
 const wasStale=now-lastReply>=STALE_MS;
 lastRevision=value.revision;
 if(restarted)lastPressSequence=0;
 if(changed){
  const bytes=JSON.stringify(value.config);
  if(bytes!==configBytes||restarted){configBytes=bytes;previous={};trails=[];}
 }
 if(api&&value.language!==locale?.get())renderLanguage(value.language);
 state=value;lastReply=now;document.body.classList.toggle('positioning',!!api&&value.positioning===true);
 const replay=value.phase==='running'&&acceptPresses(value,now);
 if(value.phase==='stopped'){previous={};trails=[];}
 if(changed||replay||wasStale)queueDraw(true);
 checkFreshness();
}
async function poll(){
 if(stopped)return;
 try{
  if(api){
   const value=await api.snapshot();if(!value?.ok)throw Error('Output unavailable');accept(value.state);
  }else{
   const reply=await fetch(stateUrl,{cache:'no-store',credentials:'omit'});if(!reply.ok)throw Error('Output unavailable');accept(await reply.json());
  }
 }
 catch{
  if(state)queueDraw(true);
  state=null;previous={};trails=[];document.body.classList.remove('positioning');
 }
 const delay=state?.phase==='running'?ACTIVE_POLL_MS:state?STOPPED_POLL_MS:RETRY_POLL_MS;
 if(!stopped)timer=setTimeout(poll,delay);
}
function draw(now){
 frame=null;
 if(!dirty&&now-lastDraw<TRAIL_FRAME_MS){queueDraw();return;}
 dirty=false;lastDraw=now;
 const config=state?.config,fresh=now-lastReply<STALE_MS,pressed=fresh&&state?.phase==='running'?state.pressed:{};
 if(!config){ctx.clearRect(0,0,canvas.width,canvas.height);canvas.dataset.active='';canvas.dataset.trailCount='0';return;}
 const dpr=Math.min(2,Math.max(1,window.devicePixelRatio||1)),width=Math.round(config.width*dpr),height=Math.round(config.height*dpr);
 if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,config.width,config.height);ctx.fillStyle=config.background;ctx.fillRect(0,0,config.width,config.height);
 trails=config.trails.intensity?updateTrails(trails,previous,pressed,config.controls,now,config.trails):[];previous=pressed;
 for(const trace of trails){const c=config.controls.find(item=>item.id===trace.id);if(!c?.visible)continue;const ghost=trailGeometry(c,trace,now,config.trails);if(ghost)paintTrail(ctx,c,ghost,config,trace,now);}
 for(const c of config.controls)if(c.visible)paintControl(ctx,c,pressed?.[c.id]===true,config,state?.counts?.[c.id]);
 canvas.dataset.active=config.controls.filter(c=>c.visible&&pressed?.[c.id]===true).map(c=>c.id).join(' ');canvas.dataset.trailCount=String(trails.length);
 if(trails.length)queueDraw();
}
function resize(){queueDraw(true);}
function watchResolution(){
 resolutionQuery?.removeEventListener?.('change',resolutionChanged);
 resolutionQuery=window.matchMedia?.(`(resolution: ${window.devicePixelRatio||1}dppx)`);
 resolutionQuery?.addEventListener?.('change',resolutionChanged,{once:true});
}
function resolutionChanged(){watchResolution();resize();}
window.addEventListener('resize',resize);
window.addEventListener('beforeunload',()=>{
 stopped=true;clearTimeout(timer);clearTimeout(staleTimer);cancelAnimationFrame(frame);
 resolutionQuery?.removeEventListener?.('change',resolutionChanged);
},{once:true});
watchResolution();void poll();queueDraw(true);

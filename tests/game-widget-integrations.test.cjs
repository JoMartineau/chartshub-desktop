'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createGameWidgetIntegrations}=require('../companion/game-widget-integrations.cjs');
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};}
function fixture(options={}){
  let context={active:true,lifecycle:1};const calls=[];
  const state={enabled:false,connected:false,status:'disabled',reason:null,gameVersion:'1.1.0.6142',capabilities:{hitTiming:true,clock:true,songMetadata:true,songIdentity:true,combo:true,calibrationTiming:true,calibrationResults:true},phase:'playing',active:{metadata:{title:'Signal fictif',artist:'Projet Démo',chartId:'a'.repeat(64),instrument:'Guitar',difficulty:'Expert'},stats:{combo:15,score:123},clock:{positionSeconds:10,durationSeconds:100,speed:1},coverage:'complete'},timing:{lastOffsetMs:-3,meanOffsetMs:2,meanAbsoluteOffsetMs:8,standardDeviationMs:10,withinWindowPercent:75,windowMs:20,sampleCount:50,coverage:'complete'},history:[{title:'old',at:1}],nonce:'private-nonce',descriptorFile:'C:/private/connection.json',calibration:{privateDraft:true}};
  const telemetry={snapshot(){calls.push('snapshot');return structuredClone(state);},start(){calls.push('start');},stop(){calls.push('stop');state.enabled=false;state.connected=false;state.status='disabled';},setEnabled(value){calls.push(['enabled',value]);state.enabled=value;state.connected=value;state.status=value?'connected':'disabled';return options.setEnabled?.(value)??Promise.resolve();}};
  const changes=[];const controller=createGameWidgetIntegrations({telemetry,getContext:()=>context,onChange:s=>{changes.push(s);options.onChange?.(s);},platform:options.platform??'win32'});
  const configure=(patch)=>controller.configure({revision:controller.status().revision,accuracy:false,lyrics:false,...patch});
  return{controller,telemetry,state,calls,changes,configure,setContext:c=>{context=c;}};
}
test('game widget integrations start disabled without any source call or saved activation',()=>{const f=fixture();assert.deepEqual(f.calls,[]);const s=f.controller.status();assert.equal(s.accuracy,false);assert.equal(s.lyrics,false);assert.equal(s.enabled,false);assert.equal(s.revision,0);assert.equal(f.controller.readings(),null);assert.deepEqual(f.calls,[]);});
test('Accuracy opt-in exposes signed timing and safe song labels without clock calibration or private identity',async()=>{const f=fixture();await f.configure({accuracy:true});const r=f.controller.readings();assert.equal(r.connected,true);assert.equal(r.timing.lastOffsetMs,-3);assert.equal(r.timing.sampleCount,50);assert.deepEqual(r.active.metadata,{title:'Signal fictif',artist:'Projet Démo',instrument:'Guitar',difficulty:'Expert'});assert.equal(r.capabilities.songMetadata,true);assert.equal(r.active.clock,null);assert.deepEqual(r.history,[]);assert.equal(r.capabilities.calibrationResults,false);assert.equal(r.hasChartIdentity,false);for(const secret of ['private-nonce','connection.json','privateDraft','chartId'])assert(!JSON.stringify(r).includes(secret));});
test('Lyrics opt-in exposes bounded musical clock and safe metadata while hiding accuracy and historical data',async()=>{const f=fixture();await f.configure({lyrics:true});const r=f.controller.readings();assert.equal(r.active.metadata.title,'Signal fictif');assert.equal(r.active.clock.positionSeconds,10);assert.equal(r.timing.lastOffsetMs,null);assert.equal(r.timing.sampleCount,0);assert.equal(r.capabilities.hitTiming,false);assert.deepEqual(r.history,[]);assert.equal(r.active.stats.combo,null);assert(!JSON.stringify(r).includes('chartId'));});
test('Enabling both then disabling only one keeps the same transport and immediately masks that data group',async()=>{const f=fixture();await f.configure({accuracy:true,lyrics:true});const starts=f.calls.filter(c=>c==='start').length,stops=f.calls.filter(c=>c==='stop').length,enables=f.calls.filter(c=>Array.isArray(c)&&c[1]===true).length;await f.configure({lyrics:true});assert.equal(f.calls.filter(c=>c==='start').length,starts);assert.equal(f.calls.filter(c=>c==='stop').length,stops);assert.equal(f.calls.filter(c=>Array.isArray(c)&&c[1]===true).length,enables);assert.equal(f.controller.readings().timing.sampleCount,0);assert.equal(f.controller.readings().active.clock.positionSeconds,10);});
test('Disabling both stops immediately and removes all stale readings',async()=>{const f=fixture();await f.configure({accuracy:true,lyrics:true});const pending=f.configure({});assert.equal(f.controller.status().enabled,false);assert.equal(f.controller.readings(),null);assert.equal(f.state.connected,false);await pending;assert.equal(f.controller.status().busy,false);});
test('Strict paired booleans and revision guard reject unknown or stale commands without changing data',async()=>{const f=fixture();for(const value of [{revision:0,accuracy:true},{revision:0,accuracy:true,lyrics:0},{revision:0,accuracy:true,lyrics:false,path:'private'}])await assert.rejects(f.controller.configure(value),{code:'GAME_WIDGETS_INVALID'});await f.configure({accuracy:true});await assert.rejects(f.controller.configure({revision:0,accuracy:false,lyrics:true}),{code:'GAME_WIDGETS_STALE'});assert.equal(f.controller.status().accuracy,true);});
test('Authentication/maintenance loss revokes synchronously and cannot auto-resume when active returns',async()=>{const f=fixture();await f.configure({accuracy:true,lyrics:true});f.setContext({active:false,lifecycle:1});assert.equal(f.controller.status().enabled,false);assert.equal(f.state.connected,false);assert.equal(f.controller.readings(),null);f.setContext({active:true,lifecycle:1});assert.equal(f.controller.status().enabled,false);assert.equal(f.controller.status().accuracy,false);await f.configure({lyrics:true});assert.equal(f.controller.status().lyrics,true);});
test('Lifecycle change while still active clears both opt-ins before a new explicit request',async()=>{const f=fixture();await f.configure({accuracy:true});f.setContext({active:true,lifecycle:2});const s=f.controller.update();assert.equal(s.enabled,false);assert.equal(s.accuracy,false);assert.equal(f.controller.readings(),null);});
test('status and live readings sample once, while context checks and phase-only readings do not clone telemetry', async () => {
  const f=fixture();
  await f.configure({accuracy:true,lyrics:true});
  f.calls.length=0;
  f.controller.updateContext();
  assert.deepEqual(f.calls,[]);
  assert.equal(f.controller.status().connected,true);
  assert.deepEqual(f.calls,['snapshot']);
  f.calls.length=0;
  assert.equal(f.controller.readings().timing.sampleCount,50);
  assert.deepEqual(f.calls,['snapshot']);
  await f.controller.setInputViewerEnabled(true);
  await f.configure({});
  f.calls.length=0;
  assert.equal(f.controller.readings(),null);
  assert.deepEqual(f.calls,[]);
  f.setContext({active:false,lifecycle:2});
  f.controller.updateContext();
  assert.deepEqual(f.calls,['stop',['enabled',false]]);
});
test('Late enable completion cannot revive a stopped session or overwrite its flags',async()=>{const gate=deferred(),f=fixture({setEnabled:v=>v?gate.promise:Promise.resolve()});const p=f.configure({accuracy:true});f.controller.stop();gate.resolve();await assert.rejects(p,{code:'GAME_WIDGETS_CANCELLED'});assert.equal(f.controller.status().enabled,false);assert.equal(f.state.enabled,false);assert.equal(f.controller.readings(),null);});
test('Late enable failure cannot replace a newer session state',async()=>{const gate=deferred(),f=fixture({setEnabled:v=>v?gate.promise:Promise.resolve()});const p=f.configure({accuracy:true});f.setContext({active:false,lifecycle:2});f.controller.update();gate.reject(Error('C:/private/source'));await assert.rejects(p,{code:'GAME_WIDGETS_CANCELLED'});assert.equal(f.controller.status().status,'disabled');assert.equal(f.controller.status().reason,null);});
test('An observer revoking during configure prevents any transport enable',async()=>{let f;f=fixture({onChange:s=>{if(s.accuracy)f.controller.stop();}});await assert.rejects(f.configure({accuracy:true}),{code:'GAME_WIDGETS_CANCELLED'});assert(!f.calls.some(c=>Array.isArray(c)&&c[1]===true));assert.equal(f.controller.status().enabled,false);});
test('A failed source activation is reported using only a bounded public code and leaves both opt-ins off',async()=>{const f=fixture({setEnabled:v=>v?Promise.reject(Error('private nonce/path failure')):Promise.resolve()});await assert.rejects(f.configure({accuracy:true}),{code:'GAME_WIDGETS_FAILED'});const s=f.controller.status();assert.equal(s.status,'error');assert.equal(s.reason,'GAME_WIDGETS_FAILED');assert.equal(s.enabled,false);assert(!JSON.stringify(s).includes('private'));});
test('Unsupported platforms and inactive contexts cannot start a source',async()=>{const f=fixture({platform:'linux'});await assert.rejects(f.configure({accuracy:true}),{code:'GAME_WIDGETS_UNAVAILABLE'});assert.deepEqual(f.calls,[]);const g=fixture();g.setContext({active:false,lifecycle:1});await assert.rejects(g.configure({lyrics:true}),{code:'GAME_WIDGETS_INACTIVE'});assert.deepEqual(g.calls,[]);});
test('Dispose revokes input and prevents further configuration or stale readings',async()=>{const f=fixture();await f.configure({lyrics:true});f.controller.dispose();await assert.rejects(f.configure({accuracy:true}),{code:'GAME_WIDGETS_CANCELLED'});assert.equal(f.controller.readings(),null);assert.equal(f.state.connected,false);});
test('Malformed source values cannot expose unbounded measurements, a private reason or trial history',async()=>{const f=fixture();await f.configure({accuracy:true,lyrics:true});f.state.timing.lastOffsetMs=Infinity;f.state.active.clock.durationSeconds=Infinity;f.state.reason='C:/private/connection.json';f.state.active.metadata.title='x'.repeat(513);const r=f.controller.readings();assert.equal(r.timing.lastOffsetMs,null);assert.equal(r.active.clock,null);assert.equal(r.active.metadata.title,undefined);assert.equal(f.controller.status().reason,null);assert.deepEqual(r.history,[]);});

test('the internal Input Viewer phase-only lease connects without enabling or exposing Accuracy, Lyrics, labels or history',async()=>{
 const f=fixture();assert.equal(f.controller.status().inputViewer,false);await f.controller.setInputViewerEnabled(true);
 const s=f.controller.status();assert.equal(s.inputViewer,true);assert.equal(s.enabled,true);assert.equal(s.connected,true);assert.equal(s.accuracy,false);assert.equal(s.lyrics,false);assert.equal(f.controller.readings(),null);
 assert.equal(f.calls.filter(c=>c==='start').length,1);await f.configure({});assert.equal(f.controller.status().inputViewer,true);assert.equal(f.controller.readings(),null);
 await f.controller.setInputViewerEnabled(false);assert.equal(f.controller.status().enabled,false);assert.equal(f.state.enabled,false);assert.equal(f.controller.readings(),null);
 for(const value of [null,{},'yes',1])await assert.rejects(f.controller.setInputViewerEnabled(value),{code:'GAME_WIDGETS_INVALID'});
 await assert.rejects(f.controller.configure({revision:f.controller.status().revision,accuracy:false,lyrics:false,inputViewer:true}),{code:'GAME_WIDGETS_INVALID'});
});

test('releasing Input Viewer tracking preserves existing Accuracy/Lyrics opt-ins and their shared transport',async()=>{
 const f=fixture();await f.configure({accuracy:true,lyrics:true});await f.controller.setInputViewerEnabled(true);const starts=f.calls.filter(c=>c==='start').length,stops=f.calls.filter(c=>c==='stop').length;
 await f.controller.setInputViewerEnabled(false);assert.equal(f.controller.status().accuracy,true);assert.equal(f.controller.status().lyrics,true);assert.equal(f.controller.status().connected,true);assert.equal(f.calls.filter(c=>c==='start').length,starts);assert.equal(f.calls.filter(c=>c==='stop').length,stops);assert.equal(f.controller.readings().timing.sampleCount,50);
 await f.controller.setInputViewerEnabled(true);await f.configure({});assert.equal(f.controller.status().inputViewer,true);assert.equal(f.controller.status().enabled,true);assert.equal(f.controller.readings(),null);f.controller.stop();assert.equal(f.controller.status().inputViewer,false);assert.equal(f.state.connected,false);
});

test('adding a phase-only lease during a pending source activation cannot strand or revive the transport',async()=>{
 const gate=deferred(),f=fixture({setEnabled:v=>v?gate.promise:Promise.resolve()});const accuracy=f.configure({accuracy:true});const tracking=f.controller.setInputViewerEnabled(true);gate.resolve();await assert.rejects(accuracy,{code:'GAME_WIDGETS_CANCELLED'});await tracking;assert.equal(f.controller.status().connected,true);assert.equal(f.controller.status().inputViewer,true);assert.equal(f.calls.filter(c=>c==='start').length,1);
 const stoppedGate=deferred(),g=fixture({setEnabled:v=>v?stoppedGate.promise:Promise.resolve()});const pending=g.controller.setInputViewerEnabled(true);g.controller.stop();stoppedGate.resolve();await assert.rejects(pending,{code:'GAME_WIDGETS_CANCELLED'});assert.equal(g.controller.status().enabled,false);assert.equal(g.state.enabled,false);assert.equal(g.calls.filter(c=>c==='start').length,0);
});

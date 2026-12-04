'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createTelemetryModel}=require('../companion/clonehero-telemetry-model.cjs'),{publicTelemetrySnapshot,telemetryStateView}=require('../companion/clonehero-telemetry-view.cjs'),contract=require('../companion/clonehero-telemetry-contract.cjs');
let api;test.before(async()=>{api=Object.assign({},...await Promise.all([import('../companion/dist/widgets/core/registerCoreWidgets.js'),import('../companion/dist/widgets/core/Gameplay/GameplayWidgets.js'),import('../companion/dist/widgets/engine/WidgetRenderer.js'),import('../companion/dist/overlay/stream/StreamConfig.js')]));});
const metadata={chartId:'c'.repeat(64),title:'Signal fictif',artist:'Groupe fictif',instrument:'Guitar',difficulty:'Expert'},stats={score:100,combo:1,notesHit:1,notesTotal:1,misses:0,overstrums:0};
function fixture(coverage='from-attempt-start'){let sequence=0,attemptId='one';const model=createTelemetryModel({now:()=>1000}),frame=(type,data={})=>({schema:contract.SCHEMA,provider:{id:'chartshub.clonehero.il2cpp',version:'0.1.0'},game:{version:'1.1.0.6142',runtimeBackend:'il2cpp',gameAssemblySha256:'a'.repeat(64),metadataSha256:'b'.repeat(64)},sessionId:'synthetic',attemptId,playerId:0,sequence:sequence++,type,data});model.ingest(frame('hello',{capabilities:Object.fromEntries(contract.CAPABILITIES.map(key=>[key,true])),coverage,state:{phase:'playing',metadata,stats,clock:{positionSeconds:10,durationSeconds:100,speed:1}}}));return{model,frame,attempt(value){attemptId=value;}};}
function rendered(model){const performance=publicTelemetrySnapshot(model.snapshot(),'en'),widgets=api.createGameplayWidgets().map(widget=>({...widget,visibility:{game:false,stream:true}})),state={performance,gameplay:{state:performance.phase,isChartActive:['playing','paused'].includes(performance.phase)},nowPlaying:null,serviceHealth:{},widgets:{instances:widgets},stream:api.createDefaultStream(widgets)};return new api.WidgetRenderer(api.createDefaultRegistry()).renderWidgetModels(api.projectStreamState(state),'stream');}

test('stream charter keeps native colors when live telemetry describes the same chart', () => {
  const f = fixture();
  const charterSegments = [{ text: 'Color', color: '#00ff00' }, { text: ' Guide', color: '#ff00ff' }];
  const widget = api.createDefaultWidgets().find(value => value.id === 'song-charter');
  const base = {
    nowPlaying: { title: metadata.title, artist: metadata.artist, charter: 'Color Guide', charterSegments },
    gameplay: { state: 'playing', isChartActive: true },
    serviceHealth: {},
    widgets: { instances: [{ ...widget, visibility: { game: false, stream: true } }] }
  };
  const renderer = new api.WidgetRenderer(api.createDefaultRegistry());
  const update = patch => {
    f.model.ingest(f.frame('state', { phase: 'playing', metadata: { ...metadata, charter: 'color guide', ...patch } }));
    return telemetryStateView(base, f.model.snapshot(), { liveMetadata: true });
  };
  const sameSong = update({ title: '  signal   fictif ', artist: 'GROUPE FICTIF' });
  assert.equal(sameSong.nowPlaying.instrument, 'Guitar');
  assert.deepEqual(renderer.renderWidgetModels(sameSong, 'stream')[0].segments, charterSegments);
  assert.equal(telemetryStateView(base, f.model.snapshot()).nowPlaying.charterSegments, undefined, 'demo metadata cannot supply source colors');
  for (const changes of [{ title: 'Another chart' }, { artist: 'Another artist' }, { charter: 'Another author' }]) {
    assert.equal(update(changes).nowPlaying.charterSegments, undefined);
  }
  const stale = { ...base, gameplay: { state: 'idle', isChartActive: false } };
  update({});
  assert.equal(telemetryStateView(stale, f.model.snapshot(), { liveMetadata: true }).nowPlaying.charterSegments, undefined);
  const wrongSegments = { ...base, nowPlaying: { ...base.nowPlaying, charterSegments: [{ text: 'Color Guide', color: 'url(https://invalid.example)' }] } };
  assert.equal(telemetryStateView(wrongSegments, f.model.snapshot(), { liveMetadata: true }).nowPlaying.charterSegments, undefined);
});

test('live telemetry with raw rich-text charter renders its own colors without the native export', () => {
  const f = fixture();
  f.model.ingest(f.frame('state', { phase: 'playing', metadata: { ...metadata, charter: '<color=#00ff00>Green</color> <#0000ff>Blue' } }));
  const view = telemetryStateView({ nowPlaying: null, gameplay: { state: 'idle', isChartActive: false } }, f.model.snapshot());
  assert.equal(view.nowPlaying.charter, 'Green Blue');
  assert.deepEqual(view.nowPlaying.charterSegments, [{ text: 'Green', color: '#00ff00' }, { text: ' ' }, { text: 'Blue', color: '#0000ff' }]);
});
test('live text widgets keep source colors for title, artist and localized instrument and difficulty', () => {
  const f = fixture();
  f.model.ingest(f.frame('state', { phase: 'playing', metadata: {
    ...metadata,
    title: '<color=#ab2040>Signal</color> fictif',
    artist: '<#bbadd1>Artiste',
    instrument: '<color=lime>Guitar</color>',
    difficulty: '<color=#b15a22>Hard</color>',
  } }));
  const base = { nowPlaying: null, gameplay: { state: 'idle', isChartActive: false }, language: 'fr',
    widgets: { instances: api.createDefaultWidgets().map(widget => ({ ...widget, enabled: true, visibility: { game: true, stream: true } })) } };
  const view = telemetryStateView(base, f.model.snapshot());
  const models = new api.WidgetRenderer(api.createDefaultRegistry()).renderWidgetModels(view, 'stream');
  const segments = id => models.find(widget => widget.id === id).segments;
  assert.deepEqual(segments('song-title'), [{ text: 'Signal', color: '#ab2040' }, { text: ' fictif' }]);
  assert.deepEqual(segments('song-artist'), [{ text: 'Artiste', color: '#bbadd1' }]);
  assert.deepEqual(segments('song-instrument'), [{ text: 'Guitare', color: '#00ff00' }]);
  assert.deepEqual(segments('song-difficulty'), [{ text: 'Difficile', color: '#b15a22' }]);
});
test('FC output requires a complete confirmed finish, never an abandonment, unknown end, reconnect or practice segment',()=>{
 const f=fixture();assert.match(rendered(f.model).find(w=>w.type==='gameplay.fc').lines[0],/FC possible/);f.model.ingest(f.frame('attemptEnd',{completed:false,state:{phase:'results',stats}}));assert.match(rendered(f.model).find(w=>w.type==='gameplay.fc').lines[0],/Interrupted attempt/);
 for(const coverage of ['since-connect','incomplete']){const p=publicTelemetrySnapshot({...f.model.snapshot(),active:{...f.model.snapshot().active,completed:true,coverage}},'en'),registration=api.createDefaultRegistry().get('gameplay.fc');assert.doesNotMatch(registration.component({performance:p},{}).lines[0],/^FC · FC$|FC possible/);}
 const unknown=publicTelemetrySnapshot({...f.model.snapshot(),active:{...f.model.snapshot().active,completed:undefined}},'en');assert.equal(unknown.active.completed,null);assert.doesNotMatch(api.createDefaultRegistry().get('gameplay.fc').component({performance:unknown},{}).lines[0],/^FC · FC$|FC possible/);
 const whole=fixture();whole.model.ingest(whole.frame('attemptEnd',{completed:true,state:{phase:'results',stats}}));assert.equal(rendered(whole.model).find(w=>w.type==='gameplay.fc').lines[0],'FC · FC');
});

test('retained measurements never appear as live widgets without a real chart while session history remains available',()=>{
 const f=fixture();f.model.ingest(f.frame('hit',{offsetMs:7}));f.model.ingest(f.frame('attemptEnd',{completed:true,state:{phase:'results',stats}}));
 assert.equal(rendered(f.model).filter(widget=>widget.type.startsWith('gameplay.')).length,5,'confirmed results remain visible');
 for(const phase of ['idle','menu','loading']){
  f.model.ingest(f.frame('state',{phase}));assert.equal(f.model.snapshot().timing.lastOffsetMs,7,'the underlying last attempt remains available for history');
  const models=rendered(f.model);assert.deepEqual(models.filter(widget=>widget.type.startsWith('gameplay.')),[],phase);
  assert(models.some(widget=>widget.type==='session.history'));assert(models.some(widget=>widget.type==='session.goal'));
  const p=publicTelemetrySnapshot(f.model.snapshot(),'en'),registration=api.createDefaultRegistry().get('gameplay.accuracy');
  assert.equal(registration.component({performance:p,gameplay:{state:'playing',isChartActive:true}},{}),null,'a builder demo phase cannot turn retained timing into live data');
 }
 f.model.connection('stale','PROVIDER_NOT_RUNNING');assert.deepEqual(rendered(f.model).filter(widget=>widget.type.startsWith('gameplay.')),[]);
 f.model.connection('waiting');assert.deepEqual(rendered(f.model).filter(widget=>widget.type.startsWith('gameplay.')),[]);
 const connected=fixture();connected.model.ingest(connected.frame('hit',{offsetMs:5}));for(const phase of ['playing','paused']){connected.model.ingest(connected.frame('state',{phase,clock:{positionSeconds:10,durationSeconds:100,speed:1},stats}));assert.equal(rendered(connected.model).filter(widget=>widget.type.startsWith('gameplay.')).length,5,phase);}
});
test('all seven actual stream models render with six accuracy lines and five completed historical attempts',()=>{
 const f=fixture();for(let i=0;i<5;i++){f.attempt('old-'+i);f.model.ingest(f.frame('reset',{reason:'song',state:{phase:'playing',metadata}}));f.model.ingest(f.frame('hit',{offsetMs:2}));f.model.ingest(f.frame('attemptEnd',{completed:true,state:{phase:'results',stats}}));}
 f.attempt('current');f.model.ingest(f.frame('reset',{reason:'song',state:{phase:'playing',metadata,stats,clock:{positionSeconds:20,durationSeconds:100,speed:1}}}));f.model.ingest(f.frame('hit',{offsetMs:-5,stats}));const models=rendered(f.model);assert.equal(models.length,7);assert.equal(models.find(w=>w.type==='gameplay.accuracy').lines.length,6);assert.equal(models.find(w=>w.type==='session.history').lines.length,6);assert.match(models.find(w=>w.type==='gameplay.fc').text,/FC possible/);
 for(const model of models){assert.ok(model.position.x>=0&&model.position.x+model.size.width<=1280,model.type+' horizontal canvas');assert.ok(model.position.y>=0&&model.position.y+model.size.height<=720,model.type+' vertical canvas');}
});
test('partial histories and comparisons disclose incomplete attempts and cannot display a new FC',()=>{
 const f=fixture();f.model.ingest(f.frame('reset',{reason:'seek',state:{phase:'playing',metadata,stats}}));f.model.ingest(f.frame('attemptEnd',{completed:true,state:{phase:'results',stats}}));const models=rendered(f.model);assert.match(models.find(w=>w.type==='session.history').text,/partial attempt/);assert.match(models.find(w=>w.type==='gameplay.comparison').text,/Partial attempt · best unchanged/);assert.doesNotMatch(models.find(w=>w.type==='gameplay.fc').lines[0],/^FC · FC$|FC possible/);
});
test('public history with absent or partial coverage cannot turn an asserted raw FC into a confirmed full-chart result',()=>{
 const f=fixture();for(const coverage of [undefined,'since-connect','incomplete']){const value={...f.model.snapshot(),history:[{title:'Ancien essai',score:100,completed:true,fullCombo:true,coverage,sampleCount:1,at:1000}]},publicValue=publicTelemetrySnapshot(value,'en');assert.equal(publicValue.history[0].completed,false);assert.equal(publicValue.history[0].fullCombo,null);const output=api.createDefaultRegistry().get('session.history').component({performance:publicValue},{});assert.match(output.text,/partial attempt/);assert.doesNotMatch(output.text,/ · FC/);}
});
test('seven Gameplay multiline blocks use fixed explicit lines while the five legacy song widgets retain nowrap',()=>{
 const document={createDocumentFragment(){return{children:[],appendChild(node){this.children.push(node);}};},createElement(){return{dataset:{},style:{},children:[],appendChild(node){this.children.push(node);},set textContent(value){this.value=value;},get textContent(){return this.value||'';}};}},container={ownerDocument:document,children:[],replaceChildren(fragment){this.children=fragment.children;}};
 const f=fixture();for(let i=0;i<5;i++){f.attempt('old-'+i);f.model.ingest(f.frame('reset',{reason:'song',state:{phase:'playing',metadata}}));f.model.ingest(f.frame('attemptEnd',{completed:true,state:{phase:'results',stats}}));}f.attempt('now');f.model.ingest(f.frame('reset',{reason:'song',state:{phase:'playing',metadata,stats,clock:{positionSeconds:1,durationSeconds:100}}}));f.model.ingest(f.frame('hit',{offsetMs:2}));
 const performance=publicTelemetrySnapshot(f.model.snapshot()),widgets=[...api.createDefaultWidgets().map(w=>({...w,visibility:{game:true,stream:true}})),...api.createGameplayWidgets().map(w=>({...w,visibility:{game:true,stream:true}}))],state={performance,gameplay:{state:'playing',isChartActive:true},nowPlaying:{...metadata,charter:'Charter fictif'},serviceHealth:{},widgets:{instances:widgets}};
 new api.WidgetRenderer(api.createDefaultRegistry()).render(container,state,'stream');assert.equal(container.children.length,12);for(const node of container.children){const gameplay=!node.dataset.widgetType.startsWith('song.');assert.equal(node.children[0].style.whiteSpace,gameplay?'pre':'nowrap');assert.equal(node.children[0].style.textOverflow,'ellipsis');}
 const history=rendered(f.model).find(w=>w.type==='session.history');assert.match(history.lines[1],/^1\. 100 · FC · /);
});

test('Accuracy preserves all six default measurements at16px and renders chosen Last/Mean values as two literal lines',async()=>{
 const {validateAccuracyConfig}=await import('../companion/dist/widgets/core/Gameplay/AccuracyConfig.js');
 const f=fixture();f.model.ingest(f.frame('hit',{offsetMs:-5}));const p=publicTelemetrySnapshot(f.model.snapshot(),'en'),widget=api.createGameplayWidgets().find(w=>w.type==='gameplay.accuracy'),component=api.createDefaultRegistry().get(widget.type).component;
 assert.equal(widget.style.fontSize,16);assert.equal(component({performance:p},widget).lines.length,6);assert.equal(validateAccuracyConfig(widget.config).fields.length,6);
 widget.config={fields:['lastOffsetMs','meanOffsetMs'],showTitle:false,showCoverage:false};assert.deepEqual(component({performance:p},widget).lines,['Last: -5.0 ms','Mean: -5.0 ms']);
 const unknown={...p,timing:{...p.timing,lastOffsetMs:null,meanOffsetMs:null}};assert.deepEqual(component({performance:unknown},widget).lines,['Last: —','Mean: —']);
 assert.equal(api.createGameplayWidgets().find(w=>w.type==='gameplay.combo').style.fontSize,20,'other widgets keep their defaults');
});

test('Accuracy schema rejects empty, duplicate, unknown or executable fields at both settings and IPC boundaries',async()=>{
 const {validateAccuracyConfig,ACCURACY_FIELDS}=await import('../companion/dist/widgets/core/Gameplay/AccuracyConfig.js'),{validateSettings}=await import('../companion/dist/storage/SettingsRepository.js'),{createDefaultTheme}=await import('../companion/dist/themes/ThemeService.js'),{validCommand}=require('../companion/security.cjs');
 const widgets=api.createGameplayWidgets(),accuracy=widgets.find(w=>w.type==='gameplay.accuracy'),document={version:3,widgets,theme:createDefaultTheme(),stream:api.createDefaultStream(widgets)};
 const good={fields:['meanOffsetMs','lastOffsetMs'],showTitle:false,showCoverage:false};assert.deepEqual(validateAccuracyConfig(good).fields,['lastOffsetMs','meanOffsetMs']);
 assert.equal(validCommand('widget.accuracy',{revision:0,id:accuracy.id,config:good},[accuracy.id]),true);
 for(const config of [{fields:[]},structuredClone({fields:Array(1)}),structuredClone({fields:['lastOffsetMs',,]}),{fields:['lastOffsetMs','lastOffsetMs']},{fields:['<img onerror=alert(1)>']},{fields:[...ACCURACY_FIELDS,'meanOffsetMs']},{fields:['constructor']},{fields:'sampleCount'},{fields:['sampleCount'],showTitle:1},{html:'<b>fake</b>'},null]){
  assert.throws(()=>validateAccuracyConfig(config));assert.equal(validCommand('widget.accuracy',{revision:0,id:accuracy.id,config},[accuracy.id]),false);accuracy.config=config;assert.throws(()=>validateSettings(document));
 }
 accuracy.config={};assert.deepEqual(validateSettings(document).widgets.find(w=>w.id===accuracy.id).config,{},'old empty configs remain compatible');
 assert.equal(validCommand('widget.accuracy',{revision:0,id:accuracy.id,config:good,path:'outside'},[accuracy.id]),false);
});

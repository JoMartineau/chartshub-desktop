import {packager} from '@electron/packager';
import path from 'node:path';
import {readFileSync,writeFileSync,copyFileSync,existsSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const version=JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8')).version;
const {twitchClientId}=createRequire(import.meta.url)('./companion/song-request-config.cjs');
const {publicMeasurementBundleIgnore}=createRequire(import.meta.url)('./companion/gameplay-measurements.cjs');
const {inspectDrumHost,copyDrumHost}=createRequire(import.meta.url)('./package-drum-host.cjs');
const {inspectQuickImport,copyQuickImport}=createRequire(import.meta.url)('./package-quick-import.cjs');
const {inspectGameWidgets,copyGameWidgets}=createRequire(import.meta.url)('./package-game-widgets.cjs');
const {inspectGameVisuals,copyGameVisuals}=createRequire(import.meta.url)('./package-game-visuals.cjs');
if(typeof twitchClientId!=='string'||!/^[a-zA-Z0-9]{1,128}$/.test(twitchClientId))throw Error('Configure the public ChartsHub Twitch Client ID before packaging. See docs/SONG-REQUESTS-PUBLISHER.md.');
const platform=process.argv[2]||process.platform,arch=process.argv[3]||process.arch;
if(!['win32','darwin','linux'].includes(platform)||!['x64','arm64'].includes(arch))throw Error('Unsupported platform');
if(platform==='win32'&&arch==='x64'&&!existsSync(new URL('./native-filters/bin/dxgi.dll',import.meta.url)))throw Error('Compile the native filter engine with native-filters/build.ps1 before packaging Windows x64. See native-filters/README.md.');
if(platform==='win32'&&arch==='x64'&&!existsSync(new URL('./reshade-bridge/bin/ChartsHubReShade.addon64',import.meta.url)))throw Error('Compile the ReShade bridge with reshade-bridge/build.ps1 before packaging Windows x64.');
if(platform==='win32'&&arch==='x64')for(const notice of ['native-filters/bin/MinHook-LICENSE.txt','reshade-bridge/bin/ReShade-SDK-LICENSE.md','reshade-bridge/bin/nlohmann-LICENSE.MIT'])if(!existsSync(new URL('./'+notice,import.meta.url)))throw Error('Missing dependency license: '+notice);
if(platform==='win32'&&arch==='x64')inspectDrumHost(import.meta.dirname);
if(platform==='win32'&&arch==='x64')inspectQuickImport(import.meta.dirname);
if(platform==='win32'&&arch==='x64')inspectGameWidgets(import.meta.dirname);
if(platform==='win32'&&arch==='x64')inspectGameVisuals(import.meta.dirname);
const electronZipDir=process.env.CHARTSHUB_ELECTRON_ZIP_DIR;
const outputDirectory=process.env.CHARTSHUB_DESKTOP_OUT||path.resolve(import.meta.dirname,'dist');
if(electronZipDir){
 const archive=`electron-v44.4.5-${platform}-${arch}.zip`;
 const checksums=JSON.parse(readFileSync(new URL('./node_modules/electron/checksums.json',import.meta.url),'utf8'));
 if(!checksums[archive]||createHash('sha256').update(readFileSync(path.join(electronZipDir,archive))).digest('hex')!==checksums[archive])throw Error('Cached Electron archive failed SHA-256 verification.');
}
const outputs=await packager({dir:import.meta.dirname,name:'ChartsHub',appBundleId:'ca.chartshub.desktop',appVersion:version,icon:path.join(import.meta.dirname,platform==='win32'?'icon.ico':platform==='darwin'?'icon.icns':'icon.png'),platform,arch,electronVersion:'44.4.5',electronZipDir,out:outputDirectory,overwrite:true,asar:true,prune:true,download:{cacheRoot:path.resolve(import.meta.dirname,'../electron-cache')},ignore:[...publicMeasurementBundleIgnore,/^\/game-visuals-mod(?:\/|$)/,/^\/package-game-visuals\.cjs$/,/^\/quick-import-mod(?:\/|$)/,/^\/package-quick-import\.cjs$/,/^\/game-widgets-mod(?:\/|$)/,/^\/package-game-widgets\.cjs$/,/^\/native-drum-host(?:\/|$)/,/^\/package-drum-host\.cjs$/,/^\/outputs(?:\/|$)/,/^\/dist(?:\/|$)/,/^\/tests(?:\/|$)/,/^\/\.github(?:\/|$)/,/^\/smoke-test\.js$/,/^\/build\.mjs$/,/^\/package-filters-windows\.cjs$/,/^\/package-lock\.json$/,/^\/Companion-Data(?:\/|$)/,/^\/native-filters\/(?!bin(?:\/|$)|README\.md$)/,/^\/native-filters\/bin\/(?!dxgi\.dll$|MinHook-LICENSE\.txt$)/,/^\/reshade-bridge\/(?!bin(?:\/|$)|README\.md$)/,/^\/reshade-bridge\/bin\/(?!ChartsHubReShade\.addon64$|ReShade-SDK-LICENSE\.md$|nlohmann-LICENSE\.MIT$)/]});
if(!outputs.length)throw Error('No application was built. Build on a native runner for this platform.');
for(const output of outputs){
 if(platform==='win32'&&arch==='x64')copyDrumHost(import.meta.dirname,output);
 mkdirSync(path.join(output,'Batterie VST'),{recursive:true});
 copyFileSync(new URL('./docs/DRUMS-VST.md',import.meta.url),path.join(output,'Batterie VST','Guide.md'));
 mkdirSync(path.join(output,'Quick Import'),{recursive:true});
 copyFileSync(new URL('./docs/QUICK-IMPORT.md',import.meta.url),path.join(output,'Quick Import','Guide.md'));
 if(platform==='win32'&&arch==='x64')copyQuickImport(import.meta.dirname,output);
 if(platform==='win32'&&arch==='x64')copyGameWidgets(import.meta.dirname,output);
 if(platform==='win32'&&arch==='x64'){
  copyGameVisuals(import.meta.dirname,output);
  copyFileSync(new URL('./docs/GAME-VISUALS.md',import.meta.url),path.join(output,'Game Visuals','Guide.md'));
 }
 copyFileSync(new URL('./COMPANION-README.txt',import.meta.url),path.join(output,'Lisez-moi.txt'));
 mkdirSync(path.join(output,'Song Request'),{recursive:true});
 copyFileSync(new URL('./docs/SONG-REQUESTS.md',import.meta.url),path.join(output,'Song Request','Configuration.md'));
 for(const notice of ['SONG-REQUESTS-PUBLISHER.md','SONG-REQUESTS-THIRD-PARTY.md'])copyFileSync(new URL('./docs/'+notice,import.meta.url),path.join(output,'Song Request',notice));
 mkdirSync(path.join(output,'Song Request','docs','licenses'),{recursive:true});
 for(const notice of ['TikTok-Live-Connector-LICENSE.txt','TikTok-Live-Proto-LICENSE.txt'])copyFileSync(new URL('./docs/licenses/'+notice,import.meta.url),path.join(output,'Song Request','docs','licenses',notice));
 copyFileSync(new URL('./docs/song-requests/ChartsHub-SongRequest.cs',import.meta.url),path.join(output,'Song Request','ChartsHub-SongRequest.cs'));
 if(platform==='win32')writeFileSync(path.join(output,'Lancer Tableau de bord.cmd'),[
  '@echo off','setlocal','set "ELECTRON_RUN_AS_NODE="',
  'start "ChartsHub" "%~dp0ChartsHub.exe" --companion',
  'exit /b 0',''
 ].join('\r\n'),'utf8');
}
console.log(outputs.join('\n'));

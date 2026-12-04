'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { moduleBuilds } = require('./companion/clonehero-builds.cjs');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const MODULE = 'ChartsHub.CloneHero.Visuals.dll';
const PANEL = 'ChartsHubVisuals.addon64';

function read(filename, maximum = 16 * 1024 * 1024) {
  const stat = fs.lstatSync(filename);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size < 1 || stat.size > maximum) throw Error('Invalid visual module package member');
  return fs.readFileSync(filename);
}

function folder(directory) {
  for (let at = path.resolve(directory);; at = path.dirname(at)) {
    const stat = fs.lstatSync(at);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('Linked visual module package folder refused');
    if (at === path.dirname(at)) return;
  }
}

function inspectGameVisuals(sourceRoot) {
  const root = path.join(sourceRoot, 'game-visuals-mod');
  folder(root);
  const manifest = JSON.parse(read(path.join(root, 'MODULE.json'), 131072).toString('utf8'));
  if (manifest.moduleFile !== MODULE || !/^[a-f0-9]{64}$/.test(manifest.moduleSha256) || !Array.isArray(manifest.supportedBuilds) || !manifest.supportedBuilds.length) throw Error('Invalid visual module manifest');
  for (const item of manifest.supportedBuilds) if (!moduleBuilds.some(build => item.build === build.build && (!item.gameAssemblySha256 || item.gameAssemblySha256 === build.gameAssemblySha256))) throw Error('Unknown visual module game build');
  const moduleBytes = read(path.join(root, MODULE));
  if (hash(moduleBytes) !== manifest.moduleSha256 || moduleBytes.toString('ascii', 0, 2) !== 'MZ') throw Error('Visual module checksum differs');
  if (manifest.panelSha256) {
    const bytes = read(path.join(root, PANEL));
    if (hash(bytes) !== manifest.panelSha256 || bytes.toString('ascii', 0, 2) !== 'MZ') throw Error('Visual panel checksum differs');
    for (const notice of ['native-ui/vendor/imgui/LICENSE.txt']) read(path.join(root, notice));
  }
  const files = [];
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw Error('Linked visual module package member refused');
      if (['bin', 'obj', '.git', '.vs'].includes(entry.name)) continue;
      const filename = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(filename);
      else {
        const name = path.relative(root, filename).replaceAll('\\', '/');
        if (!/\.(?:cs|csproj|json|md|txt|ps1|cpp|h|hpp|dll|addon64)$/.test(name)) continue;
        const bytes = read(filename);
        files.push({ name, bytes: bytes.length, sha256: hash(bytes) });
      }
    }
  }
  visit(root);
  files.sort((a, b) => a.name.localeCompare(b.name));
  return { protocol: 1, version: manifest.version, moduleSha256: manifest.moduleSha256, panelSha256: manifest.panelSha256 ?? null, supportedBuilds: manifest.supportedBuilds, files };
}

function copyGameVisuals(sourceRoot, applicationOutput) {
  const before = inspectGameVisuals(sourceRoot);
  folder(applicationOutput);
  const destination = path.join(applicationOutput, 'Game Visuals');
  fs.mkdirSync(destination);
  for (const file of before.files) {
    const bytes = read(path.join(sourceRoot, 'game-visuals-mod', file.name));
    if (hash(bytes) !== file.sha256) throw Error('Visual module source changed during packaging');
    const target = path.join(destination, file.name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, bytes, { flag: 'wx' });
    if (hash(read(target)) !== file.sha256) throw Error('Visual module copy checksum differs');
  }
  if (JSON.stringify(inspectGameVisuals(sourceRoot)) !== JSON.stringify(before)) throw Error('Visual module package changed during copying');
  fs.writeFileSync(path.join(destination, 'PACKAGE-MANIFEST.json'), JSON.stringify(before, null, 2) + '\n', { flag: 'wx' });
  return before;
}

module.exports = { inspectGameVisuals, copyGameVisuals };

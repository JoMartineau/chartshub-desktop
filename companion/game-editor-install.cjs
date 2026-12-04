'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { moduleBuilds } = require('./clonehero-builds.cjs');

const MODULE_NAME = 'ChartsHub.CloneHero.Visuals.dll';
const PANEL_NAME = 'ChartsHubVisuals.addon64';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const error = code => Object.assign(new Error(code), { code });

async function checkedFile(filename, maximum = 64 * 1024 * 1024) {
  const stat = await fs.lstat(filename);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > maximum) throw error('GAME_EDITOR_PACKAGE_FILE');
  return fs.readFile(filename);
}

async function ensureFolder(folder) {
  await fs.mkdir(folder, { recursive: true });
  const stat = await fs.lstat(folder);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw error('GAME_EDITOR_INSTALL_PATH');
  if ((await fs.realpath(folder)).toLowerCase() !== path.resolve(folder).toLowerCase()) throw error('GAME_EDITOR_INSTALL_PATH');
}

/** Checks our small installed files without re-hashing the game's large assembly at each app launch. */
async function readVisualInstallation(gameRoot) {
  if (typeof gameRoot !== 'string' || !path.isAbsolute(gameRoot)) return null;
  const root = path.resolve(gameRoot);
  if ((await fs.realpath(root)).toLowerCase() !== root.toLowerCase()) throw error('GAME_EDITOR_INSTALL_PATH');
  const directory = path.join(root, 'UserData', 'ChartsHubGameVisuals');
  const receiptPath = path.join(directory, 'install-receipt.json');
  let receipt;
  try {
    if ((await fs.realpath(directory)).toLowerCase() !== directory.toLowerCase()) throw error('GAME_EDITOR_INSTALL_PATH');
    receipt = JSON.parse((await checkedFile(receiptPath, 128 * 1024)).toString('utf8'));
  } catch (problem) { if (problem.code === 'ENOENT') return null; throw problem; }
  if (receipt.protocol !== 1 || !Array.isArray(receipt.files) || receipt.files.length < 1 || receipt.files.length > 2) throw error('GAME_EDITOR_RECEIPT_INVALID');
  const allowed = new Set(['Mods/' + MODULE_NAME, PANEL_NAME]), found = new Set();
  for (const file of receipt.files) {
    if (!file || !allowed.has(file.path) || found.has(file.path) || !/^[a-f0-9]{64}$/.test(file.sha256)) throw error('GAME_EDITOR_RECEIPT_INVALID');
    const filename = path.join(root, ...file.path.split('/'));
    if ((await fs.realpath(path.dirname(filename))).toLowerCase() !== path.dirname(filename).toLowerCase()) throw error('GAME_EDITOR_INSTALL_PATH');
    if (hash(await checkedFile(filename)) !== file.sha256) throw error('GAME_EDITOR_INSTALLATION_CHANGED');
    found.add(file.path);
  }
  if (!found.has('Mods/' + MODULE_NAME)) throw error('GAME_EDITOR_RECEIPT_INVALID');
  return { installed: true, panelInstalled: found.has(PANEL_NAME), restartRequired: false,
    version: typeof receipt.version === 'string' ? receipt.version.slice(0, 80) : null,
    gameBuild: typeof receipt.gameBuild === 'string' ? receipt.gameBuild.slice(0, 80) : null };
}

async function inspectVisualModule(gameRoot, packageDirectory) {
  if (typeof gameRoot !== 'string' || !path.isAbsolute(gameRoot)) throw error('GAME_EDITOR_GAME_REQUIRED');
  const root = await fs.realpath(gameRoot);
  if (root.toLowerCase() !== path.resolve(gameRoot).toLowerCase()) throw error('GAME_EDITOR_INSTALL_PATH');
  await checkedFile(path.join(root, 'Clone Hero.exe'), 300 * 1024 * 1024);
  const gameBytes = await checkedFile(path.join(root, 'GameAssembly.dll'), 300 * 1024 * 1024);
  const build = moduleBuilds.find(item => item.gameAssemblySha256 === hash(gameBytes));
  if (!build) throw error('GAME_EDITOR_UNSUPPORTED_BUILD');
  const metadata = await checkedFile(path.join(root, 'Clone Hero_Data', 'il2cpp_data', 'Metadata', 'global-metadata.dat'), 100 * 1024 * 1024);
  if (hash(metadata) !== build.metadataSha256) throw error('GAME_EDITOR_UNSUPPORTED_BUILD');
  const loader = await checkedFile(path.join(root, 'MelonLoader', 'net6', 'MelonLoader.dll'), 20 * 1024 * 1024);
  if (!loader.subarray(0, 2).equals(Buffer.from('MZ'))) throw error('GAME_EDITOR_LOADER_REQUIRED');
  const manifest = JSON.parse((await checkedFile(path.join(packageDirectory, 'MODULE.json'), 128 * 1024)).toString('utf8'));
  const moduleBytes = await checkedFile(path.join(packageDirectory, MODULE_NAME));
  const expectedModule = manifest.moduleSha256;
  if (manifest.moduleFile !== MODULE_NAME || !/^[a-f0-9]{64}$/.test(expectedModule) || hash(moduleBytes) !== expectedModule) throw error('GAME_EDITOR_PACKAGE_INVALID');
  const supported = manifest.supportedBuilds;
  if (!Array.isArray(supported) || !supported.length || !supported.some(item => item && item.build === build.build
    && (!item.gameAssemblySha256 || item.gameAssemblySha256 === build.gameAssemblySha256))) throw error('GAME_EDITOR_UNSUPPORTED_BUILD');
  let panelBytes = null;
  if (manifest.panelSha256) {
    panelBytes = await checkedFile(path.join(packageDirectory, PANEL_NAME));
    if (hash(panelBytes) !== manifest.panelSha256) throw error('GAME_EDITOR_PACKAGE_INVALID');
    await checkedFile(path.join(root, 'dxgi.dll'), 30 * 1024 * 1024);
    await checkedFile(path.join(root, 'ReShade.ini'), 128 * 1024);
  }
  return { root, build: build.build, manifest, moduleBytes, panelBytes };
}

async function installVisualModule({ gameRoot, packageDirectory, isGameRunning = async () => false }) {
  if (await isGameRunning()) throw error('GAME_EDITOR_CLOSE_GAME');
  const plan = await inspectVisualModule(gameRoot, packageDirectory);
  const directory = path.join(plan.root, 'UserData', 'ChartsHubGameVisuals');
  const mods = path.join(plan.root, 'Mods');
  await ensureFolder(mods);
  await ensureFolder(directory);
  const receiptPath = path.join(directory, 'install-receipt.json');
  let prior = null;
  try {
    prior = JSON.parse((await checkedFile(receiptPath, 128 * 1024)).toString('utf8'));
    if (prior.protocol !== 1 || !Array.isArray(prior.files)) throw error('GAME_EDITOR_RECEIPT_INVALID');
  } catch (problem) { if (problem.code !== 'ENOENT') throw problem; }
  const members = [{ filename: path.join(mods, MODULE_NAME), relativePath: 'Mods/' + MODULE_NAME, bytes: plan.moduleBytes }];
  if (plan.panelBytes) members.push({ filename: path.join(plan.root, PANEL_NAME), relativePath: PANEL_NAME, bytes: plan.panelBytes });
  for (const member of members) {
    try {
      const bytes = await checkedFile(member.filename);
      const current = hash(bytes);
      const owned = prior?.files.find(file => file.path === member.relativePath && file.sha256 === current);
      if (current !== hash(member.bytes) && !owned) throw error('GAME_EDITOR_EXISTING_MODULE');
      member.before = bytes;
    } catch (problem) { if (problem.code !== 'ENOENT') throw problem; }
  }
  if (await isGameRunning()) throw error('GAME_EDITOR_CLOSE_GAME');
  const temporary = [];
  const committed = [];
  try {
    for (const member of members) {
      member.temporary = path.join(path.dirname(member.filename), '.' + path.basename(member.filename) + '-' + randomUUID() + '.tmp');
      await fs.writeFile(member.temporary, member.bytes, { flag: 'wx' });
      temporary.push(member.temporary);
    }
    if (await isGameRunning()) throw error('GAME_EDITOR_CLOSE_GAME');
    for (const member of members) {
      await fs.rename(member.temporary, member.filename);
      committed.push(member);
    }
    const receipt = { protocol: 1, version: plan.manifest.version, gameBuild: plan.build, installedAt: new Date().toISOString(),
      files: members.map(member => ({ path: member.relativePath, sha256: hash(member.bytes) })) };
    const receiptTemporary = path.join(directory, '.receipt-' + randomUUID() + '.tmp');
    temporary.push(receiptTemporary);
    await fs.writeFile(receiptTemporary, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
    await fs.rename(receiptTemporary, receiptPath);
    return { ok: true, installed: true, restartRequired: true, gameBuild: plan.build, panelInstalled: !!plan.panelBytes };
  } catch (problem) {
    for (const member of committed.reverse()) {
      if (hash(await checkedFile(member.filename)) !== hash(member.bytes)) continue;
      if (member.before) await fs.writeFile(member.filename, member.before);
      else await fs.unlink(member.filename);
    }
    throw problem;
  } finally {
    await Promise.all(temporary.map(filename => fs.unlink(filename).catch(() => {})));
  }
}

module.exports = { inspectVisualModule, installVisualModule, readVisualInstallation };

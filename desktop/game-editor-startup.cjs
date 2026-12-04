'use strict';

const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { VERSION, LIMITS } = require('../companion/game-editor-model.cjs');

async function hasGameEditorStartupState(dataDirectory) {
  const filename = path.join(dataDirectory, 'game-editor.json');
  let handle;
  try {
    const info = await fs.lstat(filename);
    if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size > LIMITS.bytes) return false;
    handle = await fs.open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    const opened = await handle.stat();
    if (opened.dev !== info.dev || opened.ino !== info.ino || opened.size !== info.size) return false;
    const bytes = Buffer.alloc(info.size + 1);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    if (bytesRead !== info.size) return false;
    const document = JSON.parse(bytes.subarray(0, bytesRead).toString('utf8').replace(/^\uFEFF/, ''));
    if (document?.version !== VERSION || !Number.isSafeInteger(document.revision) || document.revision < 0) return false;
    return (Object.hasOwn(document, 'lastApplied') && document.lastApplied === null)
      || document.lastApplied?.theme?.enabled === true
      || (Array.isArray(document.bindings) && document.bindings.length > 0)
      || document.controller?.enabled === true;
  } catch {
    return false;
  } finally {
    await handle?.close().catch(() => {});
  }
}

module.exports = { hasGameEditorStartupState };

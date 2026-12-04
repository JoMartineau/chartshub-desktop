'use strict';

const builds = Object.freeze([
  Object.freeze({
    version: '1.1.0.6161', runtimeBackend: 'il2cpp',
    gameAssemblySha256: 'c528a4e00fd14392e9c436ccd2c5a7ed5ff51907295c4d8cf2434b5175a0122f',
    metadataSha256: 'ffaa221195ad5f91e3e4954cd52b1de3a58a4c4a9acc4a425248bc8aba326ae3'
  }),
  Object.freeze({
    version: '1.1.0.6142', runtimeBackend: 'il2cpp',
    gameAssemblySha256: '12bc21e5a88a2fc9abc259d5d67f24835145eabca6c3f863b075ba37ad75f197',
    metadataSha256: '5f14231810f2641639167eb72956e85cced2f36cb4a84682bdefb1e9da3e3d42'
  })
]);

const moduleBuilds = Object.freeze(builds.map(({ version, gameAssemblySha256, metadataSha256 }) => Object.freeze({
  build: `CH-${version}-win-x64-${gameAssemblySha256.slice(0, 16)}`, gameAssemblySha256, metadataSha256
})));

function sameModuleBuilds(actual, expected = moduleBuilds) {
  return Array.isArray(actual) && actual.length === expected.length && expected.every((entry, index) => {
    const value = actual[index];
    return value && Object.keys(value).length === 3 && value.build === entry.build
      && value.gameAssemblySha256 === entry.gameAssemblySha256 && value.metadataSha256 === entry.metadataSha256;
  });
}

module.exports = { builds, moduleBuilds, sameModuleBuilds };

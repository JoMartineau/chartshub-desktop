'use strict';
const { moduleBuilds } = require('./clonehero-builds.cjs');

module.exports = Object.freeze({ expectedBuild: Object.freeze(moduleBuilds.map(entry => entry.build)) });

// Resolves the auto-incrementing build id written by scripts/bump-build-id.js
// into build-meta.json. That file lives alongside electron.js/menu.js here in
// public/ (dev) and gets copied next to them into build/ (packaged), via
// CRA's copy-public-folder step, so a plain relative require always finds the
// copy that matches the running code.
//
// The counter is based at 90000 (see scripts/bump-build-id.js) rather than 0,
// so build ids are visually distinct from other small numbers shown nearby
// (e.g. the semver version). Falls back to that same base if the file is
// somehow missing/unreadable so callers never need to null-check.
const { app } = require('electron');

const BUILD_ID_BASE = 90000;

let buildId = BUILD_ID_BASE;
try {
    buildId = require('./build-meta.json').buildId || BUILD_ID_BASE;
} catch (e) {
    console.warn(`Could not read build-meta.json, defaulting buildId to ${BUILD_ID_BASE}:`, e.message);
}

// No surrounding parentheses here -- every call site that composes a
// title-bar/About-panel string already wraps this whole label in its own
// parens (e.g. "Petmate 9 (0.9.26 build 90005) - ...").
function getVersionLabel() {
    return `${app.getVersion()} build ${buildId}`;
}

module.exports = { buildId, getVersionLabel };

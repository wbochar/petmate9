// Increments the committed build id counter in public/build-meta.json.
// Run automatically via the "prestart"/"prebuild" npm scripts, so every
// `npm start` and `npm run build` gets a fresh, monotonically increasing
// build id, surfaced in the title bar and About panel (see public/buildInfo.js).
//
// The counter is based at 90000 so build ids read as a distinct, obviously-
// not-a-version-number range rather than starting from 1.
const fs = require('fs');
const path = require('path');

const BUILD_ID_BASE = 90000;
const buildMetaPath = path.join(__dirname, '..', 'public', 'build-meta.json');

let meta = { buildId: BUILD_ID_BASE };
try {
  meta = JSON.parse(fs.readFileSync(buildMetaPath, 'utf-8'));
} catch (e) {
  // Missing or invalid file -- start fresh from the base.
}

const nextBuildId = (typeof meta.buildId === 'number' ? meta.buildId : BUILD_ID_BASE) + 1;
fs.writeFileSync(buildMetaPath, JSON.stringify({ buildId: nextBuildId }, null, 2) + '\n');
console.log(`Build ID bumped to ${nextBuildId}`);

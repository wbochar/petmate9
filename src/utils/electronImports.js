
// See: https://github.com/electron/electron/issues/7300

const electron = window.require('electron');
const remote = window.require('@electron/remote');

// Attach @electron/remote as electron.remote for backward compatibility
electron.remote = remote;

const app = remote.app;
const fs = window.require('fs');
const path = window.require('path');
const buffer = window.require('buffer');

// Version string including the auto-incrementing build id (e.g.
// "0.9.26 (build 147)"), used for the title bar. Resolved lazily (and
// cached) via a sendSync IPC round trip to the main process, which is the
// single source of truth for the build id (see public/buildInfo.js) --
// falls back to the plain semver version if the round trip fails for any
// reason.
let appVersionLabel;
function getAppVersionLabel() {
  if (appVersionLabel === undefined) {
    try {
      appVersionLabel = electron.ipcRenderer.sendSync('get-version-label');
    } catch (e) {
      appVersionLabel = app.getVersion();
    }
  }
  return appVersionLabel;
}

export { electron, fs, path, buffer, app, getAppVersionLabel};

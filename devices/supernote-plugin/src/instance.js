/* The one controller of the plugin, wired to the real device (src/device.js), the bundled core, and the writing pad:
 * the pad hub (App.js mounts the ink view on it) and the recogniser (both through src/pad/adapter.js). */
import {createController} from './controller';
import {sdk, ui, fs, http, ensurePermission, pluginDir, PUBLIC} from './device';
import {createPadHub} from './pad/hub';
import {makeRecognizer} from './pad/adapter';
import core from './core/core';
import coreInfo from './core/info.json';
import buildInfo from './core/build.json';

export const padHub = createPadHub();

export const controller = createController({
  core, sdk, ui, fs, http, perm: ensurePermission, dir: pluginDir, publicDirs: PUBLIC,
  pad: padHub, recognizer: makeRecognizer(),
  info: {...coreInfo, build: buildInfo},
});

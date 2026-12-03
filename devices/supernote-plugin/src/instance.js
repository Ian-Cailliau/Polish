/* The one controller of the plugin, wired to the real device (src/device.js) and the bundled core. */
import {createController} from './controller';
import {sdk, ui, fs, http, ensurePermission, pluginDir, PUBLIC} from './device';
import core from './core/core';
import coreInfo from './core/info.json';
import buildInfo from './core/build.json';

export const controller = createController({
  core, sdk, ui, fs, http, perm: ensurePermission, dir: pluginDir, publicDirs: PUBLIC,
  info: {...coreInfo, build: buildInfo},
});

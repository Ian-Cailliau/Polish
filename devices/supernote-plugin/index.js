/**
 * Polski for Supernote: entry. Registers the panel (App.js), initialises the SDK, the buttons and the controller.
 * @format
 */
import {AppRegistry, Image} from 'react-native';
import {PluginManager} from 'sn-plugin-lib';
import App from './App';
import {name as appName} from './app.json';
import {controller} from './src/instance';
import {registerButtons, listen} from './src/device';

AppRegistry.registerComponent(appName, () => App);

const ready = Promise.resolve(PluginManager.init()).catch(() => {});

registerButtons({
  polski: Image.resolveAssetSource(require('./assets/icon.png')).uri,
  check: Image.resolveAssetSource(require('./assets/check.png')).uri,
});
listen({
  onButton: id => { controller.onButton(id); },
  onClosed: () => { controller.onClosed(); },
});
// the stored progress is loaded once the SDK is up (it needs the plugin folder's path)
ready.then(() => controller.init());

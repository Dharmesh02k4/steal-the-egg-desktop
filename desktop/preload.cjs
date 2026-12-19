// The only bridge between the game page and the desktop shell.
const { contextBridge } = require('electron');

const arg = (name) => (process.argv.find((a) => a.startsWith('--' + name + '=')) || '').slice(name.length + 3);
contextBridge.exposeInMainWorld('eggDesktop', {
  desktop: true,
  platform: process.platform,
  serverUrl: arg('egg-server'),
  steamName: arg('egg-steam'),
});

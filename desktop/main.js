// Desktop shell (Windows / Linux / Steam Deck): serves the built game from app://game and opens one window.
//   EGG_SERVER_URL=wss://host   dedicated server for online rooms (otherwise rooms are peer-to-peer)
//   STEAM_APP_ID=480            enables Steam when the optional steamworks.js module is installed
import { app, BrowserWindow, protocol, net, shell, globalShortcut } from 'electron';
import { existsSync, readFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const here = fileURLToPath(new URL('.', import.meta.url)), dist = join(here, '..', 'dist');
const settingsFile = join(here, '..', 'desktop.json');            // optional overrides next to the app
const settings = existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile, 'utf8')) : {};
const serverUrl = process.env.EGG_SERVER_URL || settings.serverUrl || '';

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }]);
// Laptops with two GPUs should use the fast one, and a covered window must not stall a hosted room.
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let steam = null;
function startSteam() {
  const id = Number(process.env.STEAM_APP_ID || settings.steamAppId);
  if (!id) return;
  try {
    const steamworks = createRequire(import.meta.url)('steamworks.js');
    steam = steamworks.init(id);
    steamworks.electronEnableSteamOverlay();
    console.log('Steam ready for', steam.localplayer.getName());
  } catch (e) { console.warn('Steam is not available:', e.message); }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1600, height: 900, minWidth: 960, minHeight: 540, backgroundColor: '#120806', autoHideMenuBar: true, show: false,
    fullscreen: settings.fullscreen !== false && !process.env.EGG_WINDOWED, title: 'Steal the Egg',
    webPreferences: {
      preload: join(here, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false,
      additionalArguments: ['--egg-server=' + serverUrl, '--egg-steam=' + (steam ? steam.localplayer.getName() : '')],
    },
  });
  win.removeMenu();
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (event, url) => { if (!url.startsWith('app://game/')) event.preventDefault(); });
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' || (input.key === 'Enter' && input.alt)) { win.setFullScreen(!win.isFullScreen()); event.preventDefault(); }
  });
  win.loadURL('app://game/index.html');
  return win;
}

app.whenReady().then(() => {
  protocol.handle('app', (request) => {
    const path = normalize(decodeURIComponent(new URL(request.url).pathname));
    let file = join(dist, path);
    if (!file.startsWith(dist)) return new Response('Forbidden', { status: 403 });
    if (!existsSync(file) || path === '/' || path === '\\') file = join(dist, 'index.html');
    return net.fetch(pathToFileURL(file).href);
  });
  startSteam();
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());

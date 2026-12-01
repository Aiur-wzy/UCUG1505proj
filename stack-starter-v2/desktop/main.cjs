const { app, BrowserWindow, ipcMain, net, protocol, session } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { SerialPort } = require('serialport');
const { SerialConnection } = require('./serial.cjs');

const origin = 'flock://game';
const dist = path.resolve(__dirname, '../dist');
protocol.registerSchemesAsPrivileged([{ scheme: 'flock', privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true,
} }]);

let game;
let connection;
let queue = Promise.resolve();
const serialize = work => { const result = queue.then(work); queue = result.catch(() => {}); return result; };
const isGame = url => { try { const u = new URL(url); return u.protocol === 'flock:' && u.host === 'game'; } catch { return false; } };
const entry = process.argv.includes('--lab') ? '/dev/game.html' : '/';

function showGame() {
  if (!game || game.isDestroyed()) return;
  if (game.isMinimized()) game.restore();
  game.show();
  game.focus();
}

if (!app.requestSingleInstanceLock()) {
  console.log('Flock & Flick is already running. Bringing its game window to the front.');
  app.quit();
}
else {
  app.on('second-instance', showGame);
  app.whenReady().then(async () => {
    protocol.handle('flock', request => {
      if (!isGame(request.url) || request.method !== 'GET') return new Response(null, { status: 403 });
      let pathname;
      try { pathname = decodeURIComponent(new URL(request.url).pathname); } catch { return new Response(null, { status: 400 }); }
      const file = path.resolve(dist, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!file.startsWith(dist + path.sep)) return new Response(null, { status: 403 });
      return net.fetch(pathToFileURL(file).href);
    });
    session.defaultSession.setPermissionCheckHandler((wc, permission, originURL) =>
      wc === game?.webContents && permission === 'media' && isGame(originURL));
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) =>
      callback(wc === game?.webContents && permission === 'media' && isGame(wc.getURL()) && details.mediaTypes?.includes('video') && !details.mediaTypes.includes('audio')));
    const secure = { contextIsolation: true, nodeIntegration: false, sandbox: true };
    game = new BrowserWindow({ show: false, width: 1440, height: 940, autoHideMenuBar: true, icon: path.join(__dirname, 'serialcontrol.ico'),
      webPreferences: { ...secure, backgroundThrottling: false, preload: path.join(__dirname, 'preload.cjs') } });
    game.removeMenu();
    const contents = game.webContents;
    for (const event of ['minimize', 'hide', 'restore', 'show']) {
      game.on(event, () => contents.send('game:background', game.isMinimized() || !game.isVisible()));
    }
    contents.on('will-navigate', event => event.preventDefault());
    contents.setWindowOpenHandler(({ url }) => url === 'about:blank'
      ? { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: secure } }
      : { action: 'deny' });
    contents.on('did-create-window', child => {
      child.removeMenu();
      child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      child.webContents.on('will-navigate', event => event.preventDefault());
    });
    connection = new SerialConnection(SerialPort, (id, message) => {
      if (!contents.isDestroyed()) contents.send('contact:packet', id, message);
    });
    ipcMain.handle('contact:command', (event, id, method, data) => {
      if (event.sender !== contents || event.senderFrame !== contents.mainFrame || !isGame(event.senderFrame.url)) throw Error('Unknown serial client');
      return serialize(() => connection.command(id, method, data));
    });
    contents.on('render-process-gone', () => serialize(() => connection.close()));
    contents.on('did-start-navigation', details => {
      if (details.isMainFrame && !details.isSameDocument) serialize(() => connection.close());
    });
    game.on('closed', () => { game = null; app.quit(); });
    await game.loadURL(origin + entry);
    showGame();
  }).catch(error => { console.error(error); app.exit(1); });
}

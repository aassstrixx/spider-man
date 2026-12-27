// The desktop shell. The game is served from its own address, game://app/, out
// of the files beside this one; nothing is ever fetched from a network.
const { app, BrowserWindow, Menu, protocol, session, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');

const ORIGIN = 'game://app';
const APP_DIR = path.join(__dirname, 'app');
/** where `data/...` is looked for, first find wins: beside the program, then inside it */
const dataDirs = () => [
  ...(app.isPackaged ? [path.join(path.dirname(process.execPath), 'data')] : []),
  path.join(APP_DIR, 'data'),
];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.bin': 'application/octet-stream',
};
// (the physics engine compiles its WebAssembly from text inside the script)
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; worker-src 'self' blob:; media-src 'self' data: blob:";

// the save folder is %APPDATA%\BrokenDimension
app.setName('BrokenDimension');
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
// on laptops with two graphics chips, take the faster one
app.commandLine.appendSwitch('force_high_performance_gpu');

protocol.registerSchemesAsPrivileged([{ scheme: 'game', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }]);

/** the file `name` under `root`, or null if the name tries to leave it */
function within(root, name) {
  const file = path.resolve(root, name);
  return file.startsWith(path.resolve(root) + path.sep) ? file : null;
}

async function serve(request) {
  const url = new URL(request.url);
  const missing = () => new Response('not found', { status: 404 });
  if (url.host !== 'app') return missing();
  let name;
  try { name = decodeURIComponent(url.pathname).slice(1) || 'index.html'; } catch { return missing(); }
  const isData = name.startsWith('data/');
  for (const root of isData ? dataDirs() : [APP_DIR]) {
    const file = within(root, isData ? name.slice(5) : name);
    if (!file) continue;
    const stat = await fs.promises.stat(file).catch(() => null);
    if (!stat?.isFile()) continue;
    const headers = { 'content-type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'content-security-policy': CSP };
    // data files can be large and are streamed; the program's own files sit in an archive
    const body = isData ? Readable.toWeb(fs.createReadStream(file)) : await fs.promises.readFile(file);
    return new Response(body, { headers });
  }
  return missing();
}

async function listData() {
  const names = new Set();
  const walk = async (root, rel) => {
    const entries = await fs.promises.readdir(path.join(root, rel), { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      const at = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(root, at);
      else if (e.isFile()) names.add(at);
    }
  };
  for (const root of dataDirs()) await walk(root, '');
  return [...names].sort();
}

// ---- the window

const prefsFile = () => path.join(app.getPath('userData'), 'window.json');
function readPrefs() {
  try { return JSON.parse(fs.readFileSync(prefsFile(), 'utf8')); } catch { return {}; }
}
function writePrefs(prefs) {
  try { fs.writeFileSync(prefsFile(), JSON.stringify(prefs)); } catch { /* a read-only profile: forget it */ }
}

let win = null;
function open() {
  win = new BrowserWindow({
    width: 1600, height: 900, minWidth: 960, minHeight: 540,
    fullscreen: readPrefs().fullscreen ?? true,
    backgroundColor: '#070506', title: 'The Broken Dimension', autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, devTools: !app.isPackaged,
    },
  });
  const tell = (on) => {
    writePrefs({ fullscreen: on });
    win.webContents.send('fullscreen', on);
  };
  win.on('enter-full-screen', () => tell(true));
  win.on('leave-full-screen', () => tell(false));
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat) return;
    if (input.key === 'F11' || (input.key === 'Enter' && input.alt)) {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    }
  });
  // the page stays where it is and opens nothing
  win.webContents.on('will-navigate', (event, url) => { if (!url.startsWith(`${ORIGIN}/`)) event.preventDefault(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadURL(`${ORIGIN}/index.html`);
}

/** only the game's own page may ask for anything */
const ours = (event) => !!event.senderFrame?.url.startsWith(`${ORIGIN}/`);

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    // no menu bar, and with it no Ctrl+W or Ctrl+R: Ctrl is a key of the game
    Menu.setApplicationMenu(null);
    protocol.handle('game', serve);
    const ses = session.defaultSession;
    ses.webRequest.onBeforeRequest((details, done) => done({ cancel: !/^(game|data|blob|devtools):/.test(details.url) }));
    const allowed = new Set(['pointerLock', 'fullscreen']);
    ses.setPermissionRequestHandler((_contents, permission, done) => done(allowed.has(permission)));
    ses.setPermissionCheckHandler((_contents, permission) => allowed.has(permission));
    ipcMain.on('quit', (event) => { if (ours(event)) { ses.flushStorageData(); app.quit(); } });
    ipcMain.on('fullscreen:set', (event, on) => { if (ours(event)) win.setFullScreen(on === true); });
    ipcMain.handle('fullscreen:get', (event) => ours(event) && win.isFullScreen());
    ipcMain.handle('data:list', (event) => (ours(event) ? listData() : []));
    open();
  });
  app.on('window-all-closed', () => app.quit());
}

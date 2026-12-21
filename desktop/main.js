'use strict';

/**
 * Pocket Remix Studio desktop shell (Windows + Linux).
 *
 * Serves the existing static PWA through the secure, standard "prs://" app
 * protocol (so ES modules and the service worker work), enables Web MIDI, and
 * adds one-click local neural server setup plus OS audio-settings shortcuts.
 */

const { app, BrowserWindow, Menu, protocol, ipcMain, shell, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { spawn, spawnSync } = require('node:child_process');

const APP_SCHEME = 'prs';
const APP_HOST = 'app';
const SERVER_PORT = 8000;
const SERVER_URL = `http://127.0.0.1:${SERVER_PORT}`;
const APP_TITLE = 'Pocket Remix Studio';
const APP_ID = 'com.pocketremix.studio';

const ALLOWED_ROOT_FILES = new Set(['index.html', 'manifest.webmanifest', 'sw.js']);
const ALLOWED_DIRS = ['css/', 'js/', 'icons/'];
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2'
};

let mainWindow = null;
let serverProcess = null;
let serverBusy = false;
let serverStarting = false;
let serverLastError = '';
let logBuffer = [];

app.setName(APP_TITLE);
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
      allowServiceWorkers: true
    }
  }
]);

/* ------------------------------------------------------------------ */
/* App file serving over prs://                                        */
/* ------------------------------------------------------------------ */
function appRoot() {
  return path.join(__dirname, '..');
}

function bundledServerDir() {
  return app.isPackaged ? path.join(process.resourcesPath, 'server') : path.join(appRoot(), 'server');
}

function serverWorkDir() {
  return path.join(app.getPath('userData'), 'server');
}

function venvPythonPath() {
  return process.platform === 'win32'
    ? path.join(serverWorkDir(), '.venv', 'Scripts', 'python.exe')
    : path.join(serverWorkDir(), '.venv', 'bin', 'python');
}

function mimeFor(filePath) {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

function resolveAppPath(rawPathname) {
  let pathname;
  try { pathname = decodeURIComponent(rawPathname || '/'); }
  catch (_) { return null; }
  if (pathname === '/' || pathname === '') pathname = '/index.html';
  if (!pathname.startsWith('/')) return null;
  const rel = pathname.slice(1);
  const allowed = ALLOWED_ROOT_FILES.has(rel) || ALLOWED_DIRS.some((dir) => rel.startsWith(dir));
  if (!allowed) return null;
  const root = path.normalize(appRoot());
  const full = path.normalize(path.join(root, rel));
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  return full;
}

async function handleAppRequest(request) {
  try {
    const url = new URL(request.url);
    if (url.host !== APP_HOST) return new Response('Not found', { status: 404 });
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
    }
    const filePath = resolveAppPath(url.pathname);
    if (!filePath) return new Response('Not found', { status: 404 });
    const data = await fsp.readFile(filePath);
    const headers = {
      'content-type': mimeFor(filePath),
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff'
    };
    return new Response(request.method === 'HEAD' ? null : data, { status: 200, headers });
  } catch (err) {
    if (err && err.code === 'ENOENT') return new Response('Not found', { status: 404 });
    console.error('prs:// request failed', err);
    return new Response('Could not serve the app file.', { status: 500 });
  }
}

/* ------------------------------------------------------------------ */
/* Permissions (Web MIDI, audio, clipboard)                            */
/* ------------------------------------------------------------------ */
function setupPermissions() {
  const ses = session.defaultSession;
  const allowed = new Set([
    'midi', 'midiSysex', 'media', 'fullscreen', 'clipboard-read', 'clipboard-sanitized-write',
    'notifications', 'pointerLock', 'unknown'
  ]);
  ses.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(allowed.has(permission));
  });
  ses.setPermissionCheckHandler((_webContents, permission) => allowed.has(permission));
  // Allow Web MIDI / audio devices without an extra OS prompt inside the app.
  ses.setDevicePermissionHandler(() => true);
}

/* ------------------------------------------------------------------ */
/* Server workspace + process management                               */
/* ------------------------------------------------------------------ */
async function copyDirSkipping(from, to) {
  const skip = new Set(['data', '.venv', '__pycache__', '.git']);
  await fsp.mkdir(to, { recursive: true });
  const entries = await fsp.readdir(from, { withFileTypes: true });
  for (const entry of entries) {
    if (skip.has(entry.name) || entry.name.endsWith('.pyc')) continue;
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) await copyDirSkipping(src, dst);
    else if (entry.isFile()) await fsp.copyFile(src, dst);
  }
}

async function ensureServerWorkspace() {
  const src = bundledServerDir();
  const dest = serverWorkDir();
  await fsp.mkdir(dest, { recursive: true });
  try {
    const stat = await fsp.stat(src);
    if (stat.isDirectory()) await copyDirSkipping(src, dest);
  } catch (_) {
    // Bundled server folder is missing; still create the user workspace.
  }
  for (const sub of ['data', path.join('data', 'uploads'), path.join('data', 'cache'), 'Music']) {
    await fsp.mkdir(path.join(dest, sub), { recursive: true });
  }
  return dest;
}

function serverStatus() {
  const running = Boolean(serverProcess && !serverProcess.killed);
  let installed = false;
  let venvExists = false;
  try { installed = fs.existsSync(venvPythonPath()); } catch (_) { installed = false; }
  try { venvExists = fs.existsSync(path.join(serverWorkDir(), '.venv')); } catch (_) { venvExists = false; }
  return {
    desktop: true,
    running,
    installed,
    venvExists,
    starting: serverStarting,
    busy: serverBusy,
    pid: running ? serverProcess.pid : null,
    url: SERVER_URL,
    port: SERVER_PORT,
    serverDir: serverWorkDir(),
    lastError: serverLastError || '',
    logLines: logBuffer.slice(-120)
  };
}

function broadcast(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.webContents.send(channel, payload); } catch (_) { /* window is closing */ }
  }
}

function sendStatus() {
  broadcast('desktop:server-status', serverStatus());
}

function logLine(source, data) {
  if (data == null) return;
  const text = String(data).replace(/\r/g, '');
  for (const part of text.split('\n')) {
    if (!part.trim()) continue;
    const entry = { source, line: part, time: Date.now() };
    logBuffer.push(entry);
    if (logBuffer.length > 500) logBuffer.shift();
    broadcast('desktop:server-log', entry);
  }
}

function runProcess(command, args, env, source) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    let child;
    try {
      child = spawn(command, args, {
        cwd: serverWorkDir(),
        env: { ...process.env, ...env },
        windowsHide: true
      });
    } catch (err) {
      finish({ ok: false, error: err.message || String(err) });
      return;
    }
    let stderrTail = '';
    child.stdout?.on('data', (chunk) => logLine(source, chunk.toString()));
    child.stderr?.on('data', (chunk) => {
      const text = chunk.toString();
      stderrTail = (stderrTail + text).slice(-2400);
      logLine(source, text);
    });
    child.on('error', (err) => finish({ ok: false, error: err.message || String(err) }));
    child.on('close', (code) => {
      if (code === 0) {
        finish({ ok: true, code });
      } else {
        const tail = stderrTail.trim().split('\n').filter(Boolean).pop();
        finish({ ok: false, code, error: tail || `${source} exited with code ${code}` });
      }
    });
  });
}

async function installServer() {
  if (serverBusy) return { ok: false, error: 'A server operation is already running.' };
  serverBusy = true;
  serverStarting = true;
  serverLastError = '';
  sendStatus();
  try {
    const dir = await ensureServerWorkspace();
    logLine('system', `Server workspace: ${dir}`);
    if (process.platform === 'win32') {
      const script = path.join(dir, 'install_windows.ps1');
      try { await fsp.access(script); }
      catch (_) { throw new Error('Bundled install_windows.ps1 is missing from the app resources.'); }
      logLine('system', 'Running install_windows.ps1 -NoPause (first run downloads PyTorch + Demucs)…');
      const result = await runProcess(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-NoPause'],
        {}, 'install'
      );
      if (!result.ok) throw new Error(result.error || 'Prerequisite installation failed.');
    } else if (process.platform === 'linux') {
      const script = path.join(dir, 'install_linux.sh');
      try { await fsp.access(script); }
      catch (_) { throw new Error('Bundled install_linux.sh is missing from the app resources.'); }
      logLine('system', 'Running install_linux.sh (first run downloads PyTorch + Demucs)…');
      const result = await runProcess('bash', [script], {}, 'install');
      if (!result.ok) throw new Error(result.error || 'Prerequisite installation failed.');
    } else {
      throw new Error('One-click server setup is supported on Windows and Linux.');
    }
    if (!fs.existsSync(venvPythonPath())) {
      throw new Error('Install finished but the virtual environment was not found. Check the log above.');
    }
    serverLastError = '';
    logLine('system', 'Prerequisites installed. You can start the local server now.');
    return { ok: true, status: serverStatus() };
  } catch (err) {
    serverLastError = err?.message || String(err);
    logLine('error', serverLastError);
    return { ok: false, error: serverLastError, status: serverStatus() };
  } finally {
    serverBusy = false;
    serverStarting = false;
    sendStatus();
  }
}

async function startServer() {
  if (serverProcess && !serverProcess.killed) return { ok: true, alreadyRunning: true, status: serverStatus() };
  if (serverBusy || serverStarting) return { ok: false, error: 'A server operation is already running.', status: serverStatus() };
  serverLastError = '';
  try {
    const dir = await ensureServerWorkspace();
    const python = venvPythonPath();
    if (!fs.existsSync(python)) {
      throw new Error(process.platform === 'win32'
        ? 'Server prerequisites are not installed. Install 64-bit Python 3.10–3.12, then tap Install Server Prerequisites.'
        : 'Server prerequisites are not installed. Install Python 3.10–3.12 with python3-venv, then tap Install Server Prerequisites.');
    }
    const mainPy = path.join(dir, 'main.py');
    if (!fs.existsSync(mainPy)) throw new Error('The bundled server/main.py is missing.');
    serverStarting = true;
    sendStatus();
    const env = {
      ...process.env,
      PRS_MUSIC_DIR: path.join(dir, 'Music'),
      PRS_DATA_DIR: path.join(dir, 'data'),
      PRS_HOST: '127.0.0.1',
      PRS_PORT: String(SERVER_PORT),
      PRS_SERVE_PWA: '0',
      PYTHONUNBUFFERED: '1'
    };
    logLine('system', `Starting FastAPI + Demucs at ${SERVER_URL} (${python})…`);
    const child = spawn(python, [mainPy], { cwd: dir, env, windowsHide: true });
    serverProcess = child;
    child.stdout?.on('data', (chunk) => logLine('server', chunk.toString()));
    child.stderr?.on('data', (chunk) => logLine('server', chunk.toString()));
    child.on('error', (err) => {
      serverLastError = `Server process error: ${err.message || err}`;
      logLine('error', serverLastError);
      if (serverProcess === child) serverProcess = null;
      serverStarting = false;
      sendStatus();
    });
    child.on('exit', (code, signal) => {
      if (serverProcess === child) serverProcess = null;
      serverStarting = false;
      if (code && code !== 0) {
        serverLastError = `Server exited with code ${code}. See the log above.`;
        logLine('error', serverLastError);
      } else if (signal) {
        logLine('system', `Server stopped (${signal}).`);
      }
      sendStatus();
    });
    await new Promise((resolve) => setTimeout(resolve, 900));
    if (!serverProcess || serverProcess.killed || serverStarting === false) {
      throw new Error(serverLastError || 'The server process stopped immediately. Is port 8000 already in use?');
    }
    serverStarting = false;
    logLine('system', `Server process running (PID ${serverProcess.pid}). It may take several seconds to import PyTorch/Demucs and listen.`);
    sendStatus();
    return { ok: true, status: serverStatus() };
  } catch (err) {
    serverLastError = err?.message || String(err);
    serverStarting = false;
    logLine('error', serverLastError);
    sendStatus();
    return { ok: false, error: serverLastError, status: serverStatus() };
  }
}

async function stopServer() {
  const child = serverProcess;
  if (!child) {
    return { ok: true, status: serverStatus() };
  }
  logLine('system', 'Stopping local server…');
  try {
    if (process.platform === 'win32') {
      const result = spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
      if (result.error) {
        try { child.kill(); } catch (_) { /* already gone */ }
      }
    } else {
      try { child.kill('SIGTERM'); } catch (_) { /* already gone */ }
    }
  } catch (err) {
    logLine('error', `Could not stop the server: ${err.message || err}`);
  }
  await new Promise((resolve) => {
    if (!serverProcess) { resolve(); return; }
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    child.once('exit', finish);
    setTimeout(() => {
      if (serverProcess === child) {
        try { child.kill('SIGKILL'); } catch (_) { /* already gone */ }
      }
      finish();
    }, 3000);
  });
  if (serverProcess === child) serverProcess = null;
  serverStarting = false;
  sendStatus();
  return { ok: true, status: serverStatus() };
}

async function openAudioSettings() {
  try {
    if (process.platform === 'win32') {
      await shell.openExternal('ms-settings:sound');
      return { ok: true, message: 'Opened Windows Sound settings. Choose Voicemeeter or your output device.' };
    }
    if (process.platform === 'linux') {
      const candidates = [
        ['pavucontrol', []],
        ['pwvucontrol', []],
        ['gnome-control-center', ['sound']],
        ['systemsettings5', ['kcm_pulseaudio']],
        ['systemsettings', ['kcm_pulseaudio']]
      ];
      for (const [cmd, args] of candidates) {
        const found = spawnSync('which', [cmd], { encoding: 'utf8' });
        if (!found || found.status !== 0) continue;
        const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
        child.unref();
        return { ok: true, message: `Opened ${cmd}. Choose PipeWire, PulseAudio or ALSA output there.` };
      }
      return { ok: false, error: 'No graphical audio control found. Install pavucontrol or pwvucontrol, or use your desktop sound settings for PipeWire/PulseAudio/ALSA.' };
    }
    return { ok: false, error: 'The sound-settings shortcut is supported on Windows and Linux.' };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
}

/* ------------------------------------------------------------------ */
/* Backstage Ghost Performer loopback session discovery                */
/* ------------------------------------------------------------------ */
function ghostSessionPath() {
  const local = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Local');
  return path.join(local, 'Backstage', 'ghost', 'session.json');
}

function isLoopbackGhostUrl(raw) {
  try {
    const url = new URL(String(raw || '').trim());
    return url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]' || url.hostname === '::1');
  } catch (_) { return false; }
}

/**
 * Reads Backstage's published Ghost Performer session record (127.0.0.1 only) and the per-run
 * token file it names. The token stays in the main process and is handed only to this app's
 * renderer; nothing is sent off the machine.
 */
function readGhostSession() {
  try {
    const recordPath = process.env.PRS_GHOST_SESSION_FILE || ghostSessionPath();
    if (!fs.existsSync(recordPath)) return null;
    const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
    if (!record || typeof record !== 'object') return null;
    if (String(record.protocol || '') !== 'ghost/v1' || !isLoopbackGhostUrl(record.baseUrl)) return null;
    const tokenFile = typeof record.tokenFile === 'string' && record.tokenFile ? record.tokenFile : '';
    if (!tokenFile || !fs.existsSync(tokenFile)) return null;
    const token = fs.readFileSync(tokenFile, 'utf8').trim();
    if (!token) return null;
    return { baseUrl: String(record.baseUrl).replace(/\/$/, ''), token, tokenFile };
  } catch (err) {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* IPC                                                                 */
/* ------------------------------------------------------------------ */
function registerIpc() {
  ipcMain.handle('desktop:info', () => ({
    desktop: true,
    platform: process.platform,
    arch: process.arch,
    appVersion: app.getVersion(),
    versions: {
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node
    },
    userData: app.getPath('userData'),
    serverDir: serverWorkDir()
  }));
  ipcMain.handle('desktop:server-status', async () => serverStatus());
  ipcMain.handle('desktop:start-server', () => startServer());
  ipcMain.handle('desktop:stop-server', () => stopServer());
  ipcMain.handle('desktop:install-server', () => installServer());
  ipcMain.handle('desktop:open-server-folder', async () => {
    try {
      const dir = await ensureServerWorkspace();
      const error = await shell.openPath(dir);
      return error ? { ok: false, error } : { ok: true, path: dir };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  });
  ipcMain.handle('desktop:open-audio-settings', () => openAudioSettings());
  ipcMain.handle('desktop:toggle-fullscreen', () => {
    if (!mainWindow) return { ok: false, error: 'No app window.' };
    const next = !mainWindow.isFullScreen();
    mainWindow.setFullScreen(next);
    return { ok: true, fullscreen: next };
  });
  ipcMain.handle('desktop:open-external', async (_event, rawUrl) => {
    try {
      const url = new URL(String(rawUrl));
      if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only http/https links are allowed.');
      await shell.openExternal(url.toString());
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  });
  ipcMain.handle('desktop:ghost-session', () => readGhostSession());
}

/* ------------------------------------------------------------------ */
/* Window + menu                                                       */
/* ------------------------------------------------------------------ */
function buildMenu() {
  const template = [];
  if (process.platform === 'darwin') {
    template.push({
      label: app.name,
      submenu: [
        { role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' },
        { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }
      ]
    });
  }
  template.push({
    label: 'File',
    submenu: [{ role: 'quit' }]
  });
  template.push({
    label: 'View',
    submenu: [
      { role: 'reload' },
      { role: 'forceReload' },
      { role: 'toggleDevTools' },
      { type: 'separator' },
      {
        label: 'Toggle Fullscreen',
        click: () => { if (mainWindow) mainWindow.setFullScreen(!mainWindow.isFullScreen()); }
      },
      { type: 'separator' },
      { role: 'resetZoom' },
      { role: 'zoomIn' },
      { role: 'zoomOut' }
    ]
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function runSmokeTest() {
  const deadline = Date.now() + 35000;
  let lastError = '';
  while (Date.now() < deadline) {
    try {
      const ready = await mainWindow.webContents.executeJavaScript(
        'Boolean(window.pocketRemixStudio && window.pocketRemixStudio.midi && window.prsDesktop)'
      );
      if (ready) {
        const details = await mainWindow.webContents.executeJavaScript(`(async () => {
          const info = await window.prsDesktop.getInfo();
          const status = await window.prsDesktop.getServerStatus();
          const sw = await fetch('prs://app/sw.js').then((r) => r.ok).catch(() => false);
          const css = await fetch('prs://app/css/app.css').then((r) => r.ok).catch(() => false);
          const profile = window.pocketRemixStudio.midi.activeProfileId();
          const ghostPanel = Boolean(document.getElementById('ghostPanel'));
          const routingOptions = Array.from(document.querySelectorAll('#ghostRoutingMode option')).map((o) => o.value);
          const ghostNote = document.getElementById('ghostNote')?.textContent || '';
          const strips = document.querySelectorAll('#channelStrips .strip').length;
          const profiles = document.querySelectorAll('#midiProfileSelect option').length;
          return { info, status, sw, css, profile, ghostPanel, routingOptions, ghostNote, strips, profiles };
        })()`);
        if (!details.info || details.info.desktop !== true) throw new Error('desktop info IPC failed');
        if (details.info.appVersion !== '2.8.0') throw new Error(`expected appVersion 2.8.0, got ${details.info.appVersion}`);
        if (!details.status || details.status.desktop !== true) throw new Error('server status IPC failed');
        if (!details.sw || !details.css) throw new Error('prs:// static files were not served');
        if (!details.ghostPanel) throw new Error('Clone Hero performance panel is missing');
        if (JSON.stringify(details.routingOptions) !== JSON.stringify(['NormalCloneHero', 'LiveRemixPerformance', 'Monitoring'])) throw new Error(`unexpected routing options ${details.routingOptions}`);
        if (!/Manual synchronization only/.test(details.ghostNote)) throw new Error('manual synchronization note is missing');
        if (details.strips !== 4) throw new Error(`expected 4 default stems, got ${details.strips}`);
        if (details.profiles !== 5) throw new Error(`expected 5 MIDI profiles, got ${details.profiles}`);
        console.log('[smoke] Electron renderer + prs:// protocol + preload bridge OK', JSON.stringify(details));
        app.exit(0);
        return;
      }
    } catch (err) {
      lastError = err?.message || String(err);
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  console.error(`[smoke] Electron smoke test failed: ${lastError || 'renderer did not become ready'}`);
  app.exit(1);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#07090d',
    title: APP_TITLE,
    show: false,
    autoHideMenuBar: process.platform !== 'darwin',
    icon: path.join(appRoot(), 'icons', 'icon-512.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false
    }
  });
  mainWindow.once('ready-to-show', () => { if (mainWindow) mainWindow.show(); });
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`${APP_SCHEME}://${APP_HOST}/`)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    }
  });
  if (process.env.PRS_SMOKE === '1') {
    const smokeTimer = setTimeout(() => {
      console.error('[smoke] timed out waiting for the window to finish loading');
      app.exit(1);
    }, 60000);
    mainWindow.webContents.once('did-finish-load', () => {
      clearTimeout(smokeTimer);
      runSmokeTest().catch((err) => {
        console.error('[smoke] crashed', err);
        app.exit(1);
      });
    });
    mainWindow.webContents.once('did-fail-load', (_event, code, description, failedUrl) => {
      clearTimeout(smokeTimer);
      console.error(`[smoke] did-fail-load ${code} ${description} ${failedUrl}`);
      app.exit(1);
    });
  }
  mainWindow.loadURL(`${APP_SCHEME}://${APP_HOST}/index.html`).catch((err) => {
    console.error('Could not load the Pocket Remix Studio UI', err);
  });
}

/* ------------------------------------------------------------------ */
/* Lifecycle                                                           */
/* ------------------------------------------------------------------ */
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    setupPermissions();
    protocol.handle(APP_SCHEME, handleAppRequest);
    registerIpc();
    buildMenu();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  }).catch((err) => {
    console.error('Desktop startup failed', err);
  });

  app.on('before-quit', () => {
    if (serverProcess) {
      try {
        if (process.platform === 'win32') {
          spawnSync('taskkill', ['/pid', String(serverProcess.pid), '/T', '/F'], { windowsHide: true });
        } else {
          serverProcess.kill('SIGTERM');
        }
      } catch (_) { /* best effort */ }
      serverProcess = null;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

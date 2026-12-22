import { app, BrowserWindow, dialog, shell, utilityProcess } from 'electron';
import electronUpdater from 'electron-updater';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
const SINGLE_INSTANCE = app.requestSingleInstanceLock();

let mainWindow = null;
let serverProcess = null;
let appIsQuitting = false;
let serverPort = 4317;

if (!SINGLE_INSTANCE) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(startApplication).catch(error => {
    console.error('AFES STUDIO startup failed:', error);
    dialog.showErrorBox('AFES STUDIO tidak dapat dibuka', error instanceof Error ? error.message : String(error));
    app.quit();
  });
}

async function readConfiguredPort() {
  const serverPath = path.join(app.getAppPath(), 'server.mjs');
  const source = await fs.readFile(serverPath, 'utf8');
  const match = source.match(/const\s+PORT\s*=\s*Number\(process\.env\.PORT\s*\|\|\s*(\d+)\s*\)/);
  if (!match) throw new Error('Port default tidak ditemukan pada server.mjs. Pastikan server memiliki pola const PORT = Number(process.env.PORT || 4317).');

  const configured = Number(process.env.PORT || match[1]);
  if (!Number.isInteger(configured) || configured < 1 || configured > 65535) {
    throw new Error(`Nomor port AFES STUDIO tidak valid: ${process.env.PORT}`);
  }
  return configured;
}

function startServer() {
  const serverPath = path.join(app.getAppPath(), 'server.mjs');
  const dataPath = path.join(app.getPath('userData'), 'data');
  serverProcess = utilityProcess.fork(serverPath, [], {
    serviceName: 'AFES STUDIO local server',
    cwd: app.getAppPath(),
    env: {
      ...process.env,
      PORT: String(serverPort),
      AFES_DATA_DIR: dataPath,
    },
    stdio: 'pipe',
  });

  serverProcess.stdout?.on('data', chunk => console.log(`[AFES server] ${String(chunk).trimEnd()}`));
  serverProcess.stderr?.on('data', chunk => console.error(`[AFES server] ${String(chunk).trimEnd()}`));
  serverProcess.on('error', error => {
    if (!appIsQuitting) console.error('AFES local server process error:', error);
  });
  serverProcess.on('exit', code => {
    serverProcess = null;
    if (appIsQuitting) return;
    const message = `Server AFES STUDIO berhenti dengan kode ${code}. Tutup aplikasi lalu buka lagi.`;
    if (mainWindow && !mainWindow.isDestroyed()) dialog.showErrorBox('Koneksi aplikasi terhenti', message);
    app.quit();
  });
}

async function waitForServer(timeoutMs = 25_000) {
  const url = `http://127.0.0.1:${serverPort}/api/status`;
  const deadline = Date.now() + timeoutMs;
  let lastError = 'server belum memberi jawaban';

  while (Date.now() < deadline) {
    if (!serverProcess) throw new Error('Server lokal AFES STUDIO berhenti sebelum siap. Periksa keluaran server di konsol aplikasi.');
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (response.ok) return url.replace('/api/status', '/');
      lastError = `server membalas HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise(resolve => setTimeout(resolve, 300));
  }

  throw new Error(`Server lokal tidak siap di http://127.0.0.1:${serverPort} setelah 25 detik (${lastError}).`);
}

async function createWindow(appUrl) {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'afes-icon.ico')
    : path.join(APP_DIR, 'public', 'afes-icon.ico');

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    show: false,
    title: 'AFES STUDIO',
    icon: iconPath,
    autoHideMenuBar: true,
    backgroundColor: '#090a0d',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url).catch(error => console.error('Could not open external link:', error));
    return { action: 'deny' };
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => { mainWindow = null; });
  await mainWindow.loadURL(appUrl);
}

function configureAutoUpdates() {
  if (!app.isPackaged || process.platform !== 'win32') return;

  const { autoUpdater } = electronUpdater;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('error', error => console.error('AFES update check failed:', error));
  autoUpdater.on('update-downloaded', async info => {
    if (appIsQuitting) return;
    const message = {
      type: 'info',
      title: 'Pembaruan AFES STUDIO siap',
      message: `Versi ${info.version} sudah diunduh.`,
      detail: 'Pembaruan akan dipasang saat Anda menutup aplikasi. Anda juga bisa memulai ulang sekarang.',
      buttons: ['Mulai ulang dan pasang', 'Nanti'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    };
    const result = mainWindow && !mainWindow.isDestroyed()
      ? await dialog.showMessageBox(mainWindow, message)
      : await dialog.showMessageBox(message);
    if (result.response === 0) {
      appIsQuitting = true;
      autoUpdater.quitAndInstall(false, true);
    }
  });

  setTimeout(() => {
    autoUpdater.checkForUpdates().catch(error => console.error('AFES update check failed:', error));
  }, 5000).unref();
}

async function startApplication() {
  serverPort = await readConfiguredPort();
  startServer();
  const appUrl = await waitForServer();
  await createWindow(appUrl);
  configureAutoUpdates();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(appUrl).catch(error => {
      dialog.showErrorBox('Jendela AFES STUDIO tidak dapat dibuka', error instanceof Error ? error.message : String(error));
    });
  });
}

app.on('before-quit', () => {
  appIsQuitting = true;
  if (serverProcess) {
    try { serverProcess.kill(); } catch (error) { console.error('Could not stop AFES local server:', error); }
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

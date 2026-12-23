import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell, utilityProcess } from 'electron';
import electronUpdater from 'electron-updater';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
const SINGLE_INSTANCE = app.requestSingleInstanceLock();
const PROTOCOL = 'afes-studio';
const PROVIDER_ENV_KEYS = Object.freeze({
  openai: ['OPENAI_API_KEY'],
  anthropic: ['ANTHROPIC_API_KEY'],
  gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  deepseek: ['DEEPSEEK_API_KEY'],
  openrouter: ['OPENROUTER_API_KEY'],
  groq: ['GROQ_API_KEY'],
  together: ['TOGETHER_API_KEY'],
  custom: ['CUSTOM_API_KEY', 'OPENAI_API_KEY'],
});

let mainWindow = null;
let serverProcess = null;
let appIsQuitting = false;
let serverPort = 4317;
let pendingOAuthState = '';

registerProtocolClient();
app.on('open-url', (event, url) => {
  event.preventDefault();
  handleProtocolUrl(url);
});

const initialProtocolUrl = process.argv.find(argument => argument.startsWith(`${PROTOCOL}://`));
if (initialProtocolUrl) handleProtocolUrl(initialProtocolUrl);

if (!SINGLE_INSTANCE) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const protocolUrl = commandLine.find(argument => argument.startsWith(`${PROTOCOL}://`));
    if (protocolUrl) handleProtocolUrl(protocolUrl);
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

function registerProtocolClient() {
  if (process.defaultApp && process.argv[1]) {
    app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
  } else {
    app.setAsDefaultProtocolClient(PROTOCOL);
  }
}

function handleProtocolUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== `${PROTOCOL}:` || url.hostname !== 'oauth-callback') return;
    const state = url.searchParams.get('state') || '';
    if (!/^[A-Za-z0-9_-]{40,100}$/.test(state)) return;
    pendingOAuthState = state;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('afes:oauth-callback', { state });
    }
  } catch (error) {
    console.error('Ignored invalid AFES deep link:', error instanceof Error ? error.message : String(error));
  }
}

function deliverPendingOAuthState() {
  if (!pendingOAuthState || !mainWindow || mainWindow.isDestroyed()) return;
  const state = pendingOAuthState;
  pendingOAuthState = '';
  mainWindow.webContents.send('afes:oauth-callback', { state });
}

function trustedSender(event) {
  try {
    const url = new URL(event.senderFrame?.url || event.sender.getURL());
    return url.protocol === 'http:' && url.hostname === '127.0.0.1' && Number(url.port) === serverPort;
  } catch {
    return false;
  }
}

function requireTrustedSender(event) {
  if (!trustedSender(event)) throw new Error('Permintaan desktop AFES STUDIO ditolak untuk halaman yang tidak dikenal.');
}

function environmentCredential(provider) {
  for (const variable of PROVIDER_ENV_KEYS[provider] || []) {
    const key = String(process.env[variable] || '').trim();
    if (key) return { key, variable };
  }
  return null;
}

function providerCredentialsPath() {
  return path.join(app.getPath('userData'), 'provider-credentials.enc.json');
}

async function readEncryptedProviderCredentials() {
  try {
    if (!await safeStorage.isAsyncEncryptionAvailable()) return {};
    const file = JSON.parse(await fs.readFile(providerCredentialsPath(), 'utf8'));
    if (file.version !== 1 || typeof file.data !== 'string') return {};
    const decrypted = await safeStorage.decryptStringAsync(Buffer.from(file.data, 'base64'));
    const value = JSON.parse(typeof decrypted === 'string' ? decrypted : decrypted.result);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

async function writeEncryptedProviderCredentials(credentials) {
  if (!await safeStorage.isAsyncEncryptionAvailable()) {
    throw new Error('Windows tidak menyediakan penyimpanan terenkripsi. API key tidak disimpan; atur environment variable atau coba lagi nanti.');
  }
  const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(credentials));
  const filePath = providerCredentialsPath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.tmp`;
  await fs.writeFile(temporaryPath, JSON.stringify({ version: 1, data: encrypted.toString('base64') }), { encoding: 'utf8', mode: 0o600 });
  await fs.rename(temporaryPath, filePath);
}

async function getProviderCredential(provider) {
  if (!Object.hasOwn(PROVIDER_ENV_KEYS, provider)) throw new Error('Provider API key tidak dikenal.');
  const credentials = await readEncryptedProviderCredentials();
  const environment = environmentCredential(provider);
  if (environment) {
    let savedSecurely = credentials[provider] === environment.key;
    if (!savedSecurely) {
      try {
        await writeEncryptedProviderCredentials({ ...credentials, [provider]: environment.key });
        savedSecurely = true;
      } catch (error) {
        console.error(`Could not securely cache ${environment.variable}:`, error instanceof Error ? error.message : String(error));
      }
    }
    return { key: environment.key, source: 'environment', variable: environment.variable, savedSecurely };
  }
  const key = String(credentials[provider] || '').trim();
  return { key, source: key ? 'secure-storage' : 'none', variable: '', savedSecurely: Boolean(key) };
}

function registerDesktopIpc() {
  ipcMain.handle('afes:open-google-auth', async (event, rawUrl) => {
    requireTrustedSender(event);
    const url = new URL(String(rawUrl || ''));
    if (url.protocol !== 'https:' || url.hostname !== 'accounts.google.com' || url.pathname !== '/o/oauth2/v2/auth') {
      throw new Error('URL login Google tidak valid.');
    }
    await shell.openExternal(url.toString());
    return { opened: true };
  });

  ipcMain.handle('afes:provider-credential:get', async (event, provider) => {
    requireTrustedSender(event);
    return getProviderCredential(String(provider || ''));
  });

  ipcMain.handle('afes:provider-credential:save', async (event, provider, rawKey) => {
    requireTrustedSender(event);
    provider = String(provider || '');
    if (!Object.hasOwn(PROVIDER_ENV_KEYS, provider)) throw new Error('Provider API key tidak dikenal.');
    const credentials = await readEncryptedProviderCredentials();
    const key = String(rawKey || '').trim();
    if (key) credentials[provider] = key;
    else delete credentials[provider];
    await writeEncryptedProviderCredentials(credentials);
    return { saved: Boolean(key), source: key ? 'secure-storage' : 'none' };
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
      preload: path.join(APP_DIR, 'preload.cjs'),
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url).catch(error => console.error('Could not open external link:', error));
    return { action: 'deny' };
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => { mainWindow = null; });
  await mainWindow.loadURL(appUrl);
  deliverPendingOAuthState();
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
  registerDesktopIpc();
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

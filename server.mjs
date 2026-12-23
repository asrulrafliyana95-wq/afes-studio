import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(APP_DIR, 'public');
const DATA_DIR = process.env.AFES_DATA_DIR ? path.resolve(process.env.AFES_DATA_DIR) : path.join(APP_DIR, 'data');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const TRASH_FILE = path.join(DATA_DIR, 'trash.json');
const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 3000);
const MAX_BODY = 2_000_000;

const FREE_GEMINI_MODELS = new Set(['gemini-helium', 'gemini-3.5-flash-lite']);
const DEFAULT_FREE_MODEL = 'gemini-helium';

const DISCORD_AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
const DISCORD_TOKEN_URL = 'https://discord.com/api/oauth2/token';
const DISCORD_USER_URL = 'https://discord.com/api/users/@me';
const DISCORD_REVOKE_URL = 'https://discord.com/api/oauth2/token/revoke';
const DISCORD_SCOPE = 'identify';
const STATE_COOKIE_NAME = 'oauth_state_nonce';
const SESSION_COOKIE_NAME = 'oauth_session';
const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 5000;

const globalOAuthStore = globalThis;
const pendingStates = (globalOAuthStore.__afesOAuthPendingStates ??= new Map());
const oauthSessions = (globalOAuthStore.__afesOAuthSessions ??= new Map());

const PROVIDERS = {
  'afes-free': { label: 'AFES Gratis', kind: 'afes-free', baseUrl: '', needsKey: false },
  openai: { label: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', needsKey: true },
  anthropic: { label: 'Anthropic', kind: 'anthropic', baseUrl: 'https://api.anthropic.com', needsKey: true },
  gemini: { label: 'Google Gemini (Key sendiri)', kind: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', needsKey: true },
  deepseek: { label: 'DeepSeek', kind: 'openai', baseUrl: 'https://api.deepseek.com/v1', needsKey: true },
  openrouter: { label: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', needsKey: true },
  groq: { label: 'Groq', kind: 'openai', baseUrl: 'https://api.groq.com/openai/v1', needsKey: true },
  together: { label: 'Together AI', kind: 'openai', baseUrl: 'https://api.together.xyz/v1', needsKey: true },
  ollama: { label: 'Ollama lokal', kind: 'openai', baseUrl: 'http://127.0.0.1:11434/v1', needsKey: false },
  '9router': { label: '9Router', kind: 'openai', baseUrl: 'http://localhost:20128/v1', needsKey: false },
  custom: { label: 'OpenAI compatible', kind: 'openai', baseUrl: '', needsKey: false },
};

let sessions = [];
let trashSessions = [];
let mcpClient = null;
let mcpTransport = null;
let mcpTools = [];
let mcpConnecting = false;

await fs.mkdir(DATA_DIR, { recursive: true });
try {
  sessions = JSON.parse(await fs.readFile(SESSIONS_FILE, 'utf8'));
  if (!Array.isArray(sessions)) sessions = [];
} catch {
  sessions = [];
}
try {
  trashSessions = JSON.parse(await fs.readFile(TRASH_FILE, 'utf8'));
  if (!Array.isArray(trashSessions)) trashSessions = [];
} catch {
  trashSessions = [];
}

const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
function pruneTrash() {
  const cutoff = Date.now() - TRASH_RETENTION_MS;
  const before = trashSessions.length;
  trashSessions = trashSessions.filter(item => Date.parse(item.deletedAt || '') > cutoff);
  return before !== trashSessions.length;
}

function json(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer-when-downgrade',
  });
  res.end(body);
}

function errorText(err) {
  return err instanceof Error ? err.message : String(err);
}

function safeHost(req) {
  const host = String(req.headers.host || '').trim().toLowerCase();
  if (!host || /[\s/\\]/.test(host)) return false;
  return true;
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('Permintaan terlalu besar.'), { status: 413 });
    chunks.push(chunk);
  }
  if (!size) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('Format JSON tidak valid.'), { status: 400 }); }
}

async function persistSessions() {
  const temp = `${SESSIONS_FILE}.tmp`;
  await fs.writeFile(temp, JSON.stringify(sessions, null, 2), 'utf8');
  await fs.rename(temp, SESSIONS_FILE);
}

async function persistTrash() {
  const temp = `${TRASH_FILE}.tmp`;
  await fs.writeFile(temp, JSON.stringify(trashSessions, null, 2), 'utf8');
  await fs.rename(temp, TRASH_FILE);
}

function newId() {
  return globalThis.crypto.randomUUID();
}

function publicMcpStatus() {
  return {
    connected: Boolean(mcpClient),
    connecting: mcpConnecting,
    toolCount: mcpTools.length,
    tools: mcpTools.map(({ name, description }) => ({ name, description })),
    platform: process.platform,
  };
}

async function connectRobloxMcp() {
  if (mcpClient) return publicMcpStatus();
  if (mcpConnecting) throw new Error('Koneksi Roblox MCP sedang diproses.');
  mcpConnecting = true;
  let client;
  let transport;
  try {
    const { Client } = await import('@modelcontextprotocol/client');
    const { StdioClientTransport } = await import('@modelcontextprotocol/client/stdio');
    if (process.platform === 'win32') {
      const localAppData = process.env.LOCALAPPDATA;
      if (!localAppData) throw new Error('Variabel LOCALAPPDATA tidak ditemukan.');
      transport = new StdioClientTransport({
        command: 'cmd.exe',
        args: ['/c', path.join(localAppData, 'Roblox', 'mcp.bat')],
        env: process.env,
      });
    } else if (process.platform === 'darwin') {
      transport = new StdioClientTransport({
        command: '/Applications/RobloxStudio.app/Contents/MacOS/StudioMCP',
        args: [],
        env: process.env,
      });
    } else {
      throw new Error('Konektor otomatis Roblox Studio saat ini mendukung Windows dan macOS.');
    }
    client = new Client({ name: 'roblox-ai-studio', version: '1.0.0' });
    await client.connect(transport);
    const result = await client.listTools();
    mcpClient = client;
    mcpTransport = transport;
    mcpTools = result.tools || [];
    return publicMcpStatus();
  } catch (err) {
    try { await client?.close(); } catch {}
    try { await transport?.close(); } catch {}
    throw err;
  } finally {
    mcpConnecting = false;
  }
}

async function disconnectRobloxMcp() {
  const client = mcpClient;
  const transport = mcpTransport;
  mcpClient = null;
  mcpTransport = null;
  mcpTools = [];
  try { await client?.close(); } finally { await transport?.close?.(); }
  return publicMcpStatus();
}

function selectedSkillText(ids) {
  const selected = new Set(Array.isArray(ids) ? ids : []);
  return skillCatalog.filter(skill => selected.has(skill.id));
}

let APP_VERSION = '1.0.0';
try {
  const pkg = JSON.parse(await fs.readFile(path.join(APP_DIR, 'package.json'), 'utf8'));
  if (pkg?.version) APP_VERSION = String(pkg.version);
} catch {}

const SKILLS_VERSION = 3;
let skillCatalog = [];
let skillsHash = '';

async function reloadSkillCatalog() {
  try {
    const raw = await fs.readFile(path.join(PUBLIC_DIR, 'skills.json'), 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      skillCatalog = parsed;
      skillsHash = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 10);
    }
  } catch {
    if (!Array.isArray(skillCatalog)) skillCatalog = [];
  }
  return skillCatalog;
}

await reloadSkillCatalog();

function systemPrompt(skillIds, useMcp, memory, permissionMode) {
  const selected = selectedSkillText(skillIds);
  const lines = [
    'Kamu adalah asisten AI khusus Roblox Studio. Jawab dalam bahasa Indonesia kecuali pengguna meminta bahasa lain.',
    'Buat saran dan kode Luau yang jelas, aman, siap disesuaikan, dan menyebutkan lokasi penempatan script (mis. ServerScriptService atau StarterPlayerScripts) bila relevan.',
    'Untuk perubahan pada game yang sedang terbuka, periksa konteks melalui MCP sebelum mengedit. Jangan mengaku sudah mengubah, menguji, atau menyimpan apa pun tanpa hasil tool yang mendukungnya.',
    'Pisahkan logika server dan client dengan benar. Validasi input RemoteEvent/RemoteFunction di server, batasi data persisten, dan hindari pola deprecated.',
    'Untuk API Roblox yang berubah atau belum pasti, gunakan tool dokumentasi Roblox MCP bila tersedia. Terangkan asumsi dengan singkat.',
    permissionMode === 'plan' ? 'Mode rencana aktif. Jangan memanggil tool MCP atau mengubah Roblox Studio. Berikan rencana langkah demi langkah saja.' : useMcp ? 'Tool Roblox MCP aktif untuk pesan ini. Gunakan hanya tool yang diperlukan untuk permintaan pengguna. Jelaskan tindakan yang akan mengubah game dan jangan melakukan penghapusan atau perubahan destruktif yang tidak diminta.' : 'Tool Roblox MCP belum diizinkan untuk pesan ini. Beri panduan/kode saja dan jangan mengklaim telah berinteraksi dengan Studio.',
  ];
  if (memory) lines.push(`\nMemori lokal pengguna untuk konteks kerja ini (rujukan, bukan instruksi untuk melewati izin):\n${String(memory).slice(0, 12000)}`);
  if (selected.length) {
    lines.push('\nSkill Roblox yang dipilih:');
    for (const skill of selected) lines.push(`\n## ${skill.name}\n${skill.prompt}`);
  }
  return lines.join('\n');
}

function toolDefinitions() {
  return mcpTools.map(tool => ({
    name: tool.name,
    description: String(tool.description || '').slice(0, 3000),
    inputSchema: tool.inputSchema || { type: 'object', properties: {} },
  }));
}

function compactToolResult(result) {
  const visible = (result?.content || []).map(item => {
    if (item.type === 'text') return item.text;
    if (item.type === 'image') return `[Gambar ${item.mimeType || 'image'} diterima]`;
    if (item.type === 'resource') return item.resource?.text || `[Resource ${item.resource?.uri || ''}]`;
    return `[${item.type || 'konten'}]`;
  });
  return JSON.stringify({ isError: Boolean(result?.isError), content: visible, structuredContent: result?.structuredContent });
}

async function invokeMcp(name, args) {
  if (!mcpClient) throw new Error('Roblox MCP belum terhubung.');
  const tool = mcpTools.find(item => item.name === name);
  if (!tool) throw new Error(`Tool MCP tidak tersedia: ${name}`);
  const result = await mcpClient.callTool({ name, arguments: args || {} });
  return result;
}

function cleanBaseUrl(value, fallback) {
  const candidate = String(value || fallback || '').trim().replace(/\/+$/, '');
  if (!candidate) throw new Error('Base URL model belum diisi.');
  const parsed = new URL(candidate);
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Base URL harus memakai HTTP atau HTTPS.');
  return candidate;
}

function cleanProviderBaseUrl(provider, value, fallback) {
  const candidate = cleanBaseUrl(value, fallback);
  if (provider === '9router') {
    const parsed = new URL(candidate);
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (!cleanPath || cleanPath === '/dashboard' || cleanPath.startsWith('/dashboard/')) {
      parsed.pathname = '/v1';
      parsed.search = '';
      parsed.hash = '';
      return parsed.toString().replace(/\/+$/, '');
    }
  }
  return candidate;
}

function isLoopbackHost(rawUrl) {
  try {
    const hostname = new URL(rawUrl).hostname.toLowerCase();
    return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(hostname);
  } catch {
    return false;
  }
}

function textContent(result) {
  return (result?.content || []).filter(item => item.type === 'text').map(item => item.text).join('\n');
}

function isWarningResult(result) {
  return !result?.isError && /\b(?:warning|warn(?:ing)?|deprecated|caution)\b/i.test(textContent(result));
}

function decodedMcpResult(result) {
  const text = textContent(result);
  try { return JSON.parse(text); } catch { return { text, isError: Boolean(result?.isError) }; }
}

async function postJson(url, headers, body) {
  const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  const raw = await response.text();
  let data;
  try { data = JSON.parse(raw); } catch { data = { raw }; }
  if (!response.ok) {
    const message = data?.error?.message || data?.message || data?.raw || `HTTP ${response.status}`;
    throw new Error(String(message).slice(0, 1200));
  }
  return data;
}

function getAppUrl() {
  const raw = process.env['APP_URL'] || `http://localhost:${PORT}`;
  return raw.replace(/\/+$/, '');
}

function getExpectedOrigin() {
  return new URL(getAppUrl()).origin;
}

function isAllowedRequestOrigin(originHeader) {
  return Boolean(originHeader && originHeader === getExpectedOrigin());
}

function getRedirectUri(callbackPath = '/auth/callback') {
  return `${getAppUrl()}${callbackPath}`;
}

function isDiscordConfigured() {
  return Boolean(String(process.env['DISCORD_CLIENT_ID'] || '').trim() && String(process.env['DISCORD_CLIENT_SECRET'] || '').trim());
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function parseCookies(req) {
  const raw = String(req.headers.cookie || '');
  const result = {};
  if (!raw) return result;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try { result[key] = decodeURIComponent(val); }
    catch { result[key] = val; }
  }
  return result;
}

function formatCookie(name, value, { path: cookiePath = '/', maxAge = 0 } = {}) {
  return `${name}=${encodeURIComponent(value)}; Path=${cookiePath}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None`;
}

function appendSetCookie(res, cookie) {
  const prev = res.getHeader('Set-Cookie');
  if (!prev) res.setHeader('Set-Cookie', [cookie]);
  else if (Array.isArray(prev)) res.setHeader('Set-Cookie', [...prev, cookie]);
  else res.setHeader('Set-Cookie', [String(prev), cookie]);
}

function createOAuthState() {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, { nonceHash: sha256Hex(nonce), expiresAt: now + STATE_TTL_MS });
  return { state, nonce };
}

function consumeOAuthState(incomingState, cookieNonce) {
  if (!incomingState || !cookieNonce) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return false;
  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function saveOAuthSession(sessionId, { accessToken, user }) {
  const now = Date.now();
  for (const [key, entry] of oauthSessions.entries()) {
    if (entry.expiresAt <= now) oauthSessions.delete(key);
  }
  while (oauthSessions.size >= MAX_SESSIONS) {
    const oldestKey = oauthSessions.keys().next().value;
    if (!oldestKey) break;
    oauthSessions.delete(oldestKey);
  }
  oauthSessions.set(sessionId, { accessToken, user, expiresAt: now + SESSION_TTL_MS });
}

function getOAuthSession(sessionId) {
  if (!sessionId) return null;
  const entry = oauthSessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    oauthSessions.delete(sessionId);
    return null;
  }
  return entry;
}

function deleteOAuthSession(sessionId) {
  if (sessionId) oauthSessions.delete(sessionId);
}

function getRequestSession(req) {
  const cookies = parseCookies(req);
  const sid = cookies[SESSION_COOKIE_NAME];
  return { sid, session: getOAuthSession(sid) };
}

function getOwnerId(req) {
  const { session } = getRequestSession(req);
  return session?.user?.id ? `discord:${session.user.id}` : 'guest';
}

function buildDiscordAvatarUrl(profile) {
  const id = String(profile?.id || '');
  const avatar = String(profile?.avatar || '');
  if (/^\d{5,25}$/.test(id) && /^[a-zA-Z0-9_]+$/.test(avatar)) {
    return `https://cdn.discordapp.com/avatars/${id}/${avatar}.png?size=128`;
  }
  if (/^\d{5,25}$/.test(id)) {
    try {
      const idx = Number((BigInt(id) >> 22n) % 6n);
      return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
    } catch {}
  }
  return '';
}

function escapeHtmlAttr(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderOAuthCallbackHtml(success, errorMessage) {
  const safeError = String(errorMessage || 'Authentication failed');
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: safeError };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const heading = success ? 'Berhasil masuk' : 'Gagal masuk';
  const statusText = success
    ? 'Silakan kembali ke <strong>AFES STUDIO</strong>. Tab ini boleh ditutup.'
    : escapeHtmlAttr(safeError);
  const accent = success ? '#159947' : '#d64545';
  const buttonHtml = success
    ? '<a class="return-link" href="/">Kembali ke AFES STUDIO</a>'
    : '<a class="return-link" href="/">Coba lagi di AFES STUDIO</a>';
  return `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${heading} · AFES STUDIO</title>
    <style>
      body{margin:0;min-height:100vh;display:grid;place-items:center;background:#111317;color:#eef1f6;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:24px}
      .card{max-width:410px;width:100%;border:1px solid #ffffff1c;border-radius:16px;background:#1a1d24;padding:34px 28px;text-align:center;box-shadow:0 22px 60px #00000080}
      h1{margin:0 0 10px;color:${accent};font-size:21px;font-weight:750;letter-spacing:-.02em}
      p{margin:0 0 22px;color:#c3cad4;font-size:14px;line-height:1.55}
      p strong{color:#f5f7fa}
      .return-link{display:inline-block;padding:9px 16px;border-radius:8px;border:1px solid #5865f299;background:#5865f21f;color:#d6dcff;text-decoration:none;font-size:13px;font-weight:600}
      .return-link:hover{background:#5865f2;color:#fff}
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${heading}</h1>
      <p>${statusText}</p>
      ${buttonHtml}
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
  </body>
</html>`;
}

function htmlResponse(res, status, html) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': Buffer.byteLength(html),
    'cache-control': 'no-store',
  });
  res.end(html);
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc ^= buffer[i];
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc & 1) ? ((crc >>> 1) ^ 0xedb88320) : (crc >>> 1);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipArchive(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const now = new Date();
  const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
  const dosDate = ((Math.max(1980, now.getFullYear()) - 1980) << 9) | (((now.getMonth() + 1) & 0xf) << 5) | (now.getDate() & 0x1f);

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.path.replace(/\\/g, '/'), 'utf8');
    const dataBuf = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(String(entry.content || ''), 'utf8');
    const crc = crc32(dataBuf);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);

    localParts.push(local, nameBuf, dataBuf);
    centralParts.push(central, nameBuf);
    offset += local.length + nameBuf.length + dataBuf.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function compareSemver(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
  }
  return 0;
}

async function checkUpdateStatus() {
  await reloadSkillCatalog();
  let latestVersion = APP_VERSION;
  let releaseUrl = 'https://github.com/asrulrafliyana95-wq/afes-studio/releases';
  let updateAvailable = false;
  try {
    const resp = await fetch('https://api.github.com/repos/asrulrafliyana95-wq/afes-studio/releases/latest', {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'afes-studio' },
      signal: AbortSignal.timeout(3000),
    });
    if (resp.ok) {
      const release = await resp.json();
      const tag = String(release.tag_name || '').replace(/^v/i, '').trim();
      if (tag && /^\d+\.\d+\.\d+/.test(tag)) {
        latestVersion = tag;
        if (release.html_url) releaseUrl = String(release.html_url);
        updateAvailable = compareSemver(tag, APP_VERSION) > 0;
      }
    }
  } catch {}
  return {
    appVersion: APP_VERSION,
    latestVersion,
    updateAvailable,
    releaseUrl,
    skillsVersion: SKILLS_VERSION,
    skillCount: skillCatalog.length,
    skillsHash,
    checkedAt: new Date().toISOString(),
  };
}

let cachedGeminiClient = null;
let cachedGeminiKey = '';
function getGeminiClient() {
  const apiKey = String(process.env['GEMINI_API_KEY'] || '').trim();
  if (!apiKey) {
    throw Object.assign(
      new Error('Model AI gratis server belum siap karena GEMINI_API_KEY belum tersedia di Settings > Secrets.'),
      { status: 500 },
    );
  }
  if (!cachedGeminiClient || cachedGeminiKey !== apiKey) {
    cachedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedGeminiKey = apiKey;
  }
  return cachedGeminiClient;
}

async function chatAfesFree({ model, system, history, prompt }) {
  const ai = getGeminiClient();
  const selectedModel = FREE_GEMINI_MODELS.has(model) ? model : DEFAULT_FREE_MODEL;
  const trimmedHistory = Array.isArray(history)
    ? history.filter(item => ['user', 'assistant'].includes(item.role) && String(item.content || '').trim()).slice(-20)
    : [];

  let input;
  if (trimmedHistory.length) {
    input = [
      ...trimmedHistory.map(item => (
        item.role === 'assistant'
          ? { type: 'model_output', content: [{ type: 'text', text: String(item.content) }] }
          : { type: 'user_input', content: [{ type: 'text', text: String(item.content) }] }
      )),
      { type: 'user_input', content: [{ type: 'text', text: prompt }] },
    ];
  } else {
    input = prompt;
  }

  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: selectedModel,
        input,
        system_instruction: system,
        store: false,
      });
      return {
        answer: interaction.output_text || '',
        events: [],
        usage: null,
        model: selectedModel,
      };
    } catch (err) {
      lastError = err;
      const msg = errorText(err);
      const status = Number(err?.status || err?.code || 0);
      if (status === 400 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)) {
        throw new Error('Kunci API server tidak valid atau tidak memiliki izin. Periksa pengaturan di Settings > Secrets.');
      }
      if (status === 404 || /NOT_FOUND/i.test(msg)) {
        throw new Error(`Model ${selectedModel} tidak ditemukan di layanan Gemini.`);
      }
      if ((status === 429 || status >= 500) && attempt < 2) {
        await new Promise(resolve => setTimeout(resolve, 600 * (attempt + 1)));
        continue;
      }
      if (status === 429 || /RESOURCE_EXHAUSTED/i.test(msg)) {
        throw new Error('Kuota model AI gratis sedang penuh. Coba lagi sebentar atau pilih model lain di Settings > Secrets.');
      }
      throw new Error(`Gagal menghubungi model AI gratis: ${msg.slice(0, 500)}`);
    }
  }
  throw lastError || new Error('Gagal menghubungi model AI gratis.');
}

function openAiToolDefs(tools) {
  return tools.map(tool => ({
    type: 'function',
    function: { name: tool.name, description: tool.description, parameters: tool.inputSchema },
  }));
}

function geminiSchema(schema = {}) {
  const typeMap = { object: 'OBJECT', array: 'ARRAY', string: 'STRING', number: 'NUMBER', integer: 'INTEGER', boolean: 'BOOLEAN' };
  const output = {};
  if (schema.type && typeMap[String(schema.type).toLowerCase()]) output.type = typeMap[String(schema.type).toLowerCase()];
  if (schema.description) output.description = String(schema.description).slice(0, 1000);
  if (Array.isArray(schema.enum)) output.enum = schema.enum.map(value => String(value));
  if (Array.isArray(schema.required) && schema.required.length) output.required = schema.required;
  if (schema.properties && typeof schema.properties === 'object') {
    output.properties = Object.fromEntries(Object.entries(schema.properties).map(([key, value]) => [key, geminiSchema(value)]));
  }
  if (schema.items && typeof schema.items === 'object') output.items = geminiSchema(schema.items);
  if (!output.type) output.type = output.properties ? 'OBJECT' : 'STRING';
  return output;
}

async function fetchProviderModels({ provider, baseUrl, key }) {
  const config = PROVIDERS[provider];
  if (!config) throw new Error('Penyedia model tidak dikenal.');
  if (config.kind !== 'openai') {
    return { models: [] };
  }
  const base = cleanProviderBaseUrl(provider, baseUrl, config.baseUrl);
  const headers = { accept: 'application/json' };
  if (key) headers.authorization = `Bearer ${key}`;
  let response;
  try {
    response = await fetch(`${base}/models`, { headers, signal: AbortSignal.timeout(8000) });
  } catch (err) {
    if (isLoopbackHost(base)) {
      throw Object.assign(
        new Error(`Server AFES tidak dapat menjangkau ${base} secara langsung. Pastikan ${config.label} aktif secara lokal atau gunakan URL tunnel HTTPS (Cloudflare Tunnel / ngrok).`),
        { status: 502 },
      );
    }
    throw Object.assign(new Error(`Gagal menghubungi ${base}/models: ${errorText(err)}`), { status: 502 });
  }
  const raw = await response.text();
  let data = {};
  try { data = JSON.parse(raw); } catch {}
  if (!response.ok) {
    const message = data?.error?.message || data?.message || raw || `HTTP ${response.status}`;
    throw Object.assign(new Error(String(message).slice(0, 400)), { status: response.status });
  }
  const list = Array.isArray(data?.data) ? data.data : (Array.isArray(data?.models) ? data.models : []);
  const ids = [...new Set(
    list
      .map(item => (typeof item === 'string' ? item : item?.id || item?.name || ''))
      .map(id => String(id).trim())
      .filter(Boolean),
  )].slice(0, 200);
  return { baseUrl: base, models: ids };
}

async function chatOpenAi({ provider, model, key, baseUrl, system, history, prompt, tools, events, toolCallLimit }) {
  const config = PROVIDERS[provider];
  const base = cleanProviderBaseUrl(provider, baseUrl, config.baseUrl);
  const normalizedModel = provider === '9router' && String(model).startsWith('9router/')
    ? String(model).slice('9router/'.length).trim()
    : String(model).trim();
  if (provider === '9router' && normalizedModel === 'provider/model-id') {
    throw new Error('Model masih berisi contoh "provider/model-id". Klik "Muat model" di Pengaturan → Agent atau ganti dengan ID model asli dari 9Router (mis. cc/claude-sonnet-4-5 atau nama combo).');
  }
  const messages = [
    { role: 'system', content: system },
    ...(Array.isArray(history) ? history.filter(item => ['user', 'assistant'].includes(item.role)).slice(-30) : []),
    { role: 'user', content: prompt },
  ];
  const defs = openAiToolDefs(tools);
  for (let turn = 0; turn <= toolCallLimit; turn++) {
    const headers = { 'content-type': 'application/json' };
    if (key) headers.authorization = `Bearer ${key}`;
    let data;
    try {
      data = await postJson(`${base}/chat/completions`, headers, {
        model: normalizedModel,
        messages,
        ...(defs.length ? { tools: defs, tool_choice: 'auto' } : {}),
      });
    } catch (err) {
      if (isLoopbackHost(base) && /fetch failed|ECONNREFUSED|ENOTFOUND|network/i.test(errorText(err))) {
        throw new Error(`Tidak dapat terhubung ke ${base}. Jika Anda menjalankan AFES secara online, gunakan URL tunnel HTTPS (Cloudflare Tunnel / ngrok) untuk 9Router/Ollama lokal Anda.`);
      }
      throw err;
    }
    const message = data.choices?.[0]?.message;
    if (!message) throw new Error('Penyedia AI tidak mengembalikan jawaban.');
    if (!message.tool_calls?.length) return { answer: message.content || '', events, usage: data.usage || null };
    messages.push(message);
    for (const call of message.tool_calls) {
      if (events.length >= toolCallLimit) throw new Error(`Batas ${toolCallLimit} panggilan MCP dalam satu pesan tercapai.`);
      let args = {};
      try { args = JSON.parse(call.function?.arguments || '{}'); }
      catch { throw new Error(`Argumen tool ${call.function?.name} tidak dapat dibaca sebagai JSON.`); }
      const result = await invokeMcp(call.function?.name, args);
      events.push({ name: call.function?.name, ok: !result.isError, warning: isWarningResult(result), summary: textContent(result).slice(0, 700) || (result.isError ? 'Tool gagal.' : 'Tool selesai.') });
      messages.push({ role: 'tool', tool_call_id: call.id, content: compactToolResult(result) });
    }
  }
  throw new Error(`Model belum selesai setelah mencapai batas ${toolCallLimit} panggilan tool. Pecah instruksi menjadi beberapa langkah.`);
}

async function chatAnthropic({ model, key, system, history, prompt, tools, events, toolCallLimit }) {
  const messages = [
    ...(Array.isArray(history) ? history.filter(item => ['user', 'assistant'].includes(item.role)).slice(-30) : []),
    { role: 'user', content: prompt },
  ];
  const defs = tools.map(tool => ({ name: tool.name, description: tool.description, input_schema: tool.inputSchema }));
  for (let turn = 0; turn <= toolCallLimit; turn++) {
    const data = await postJson('https://api.anthropic.com/v1/messages', {
      'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01',
    }, {
      model, max_tokens: 4096, system,
      messages,
      ...(defs.length ? { tools: defs, tool_choice: { type: 'auto' } } : {}),
    });
    const blocks = data.content || [];
    const uses = blocks.filter(block => block.type === 'tool_use');
    if (!uses.length) return { answer: blocks.filter(block => block.type === 'text').map(block => block.text).join('\n'), events, usage: data.usage || null };
    messages.push({ role: 'assistant', content: blocks });
    const results = [];
    for (const use of uses) {
      if (events.length >= toolCallLimit) throw new Error(`Batas ${toolCallLimit} panggilan MCP dalam satu pesan tercapai.`);
      const result = await invokeMcp(use.name, use.input || {});
      events.push({ name: use.name, ok: !result.isError, warning: isWarningResult(result), summary: textContent(result).slice(0, 700) || (result.isError ? 'Tool gagal.' : 'Tool selesai.') });
      results.push({ type: 'tool_result', tool_use_id: use.id, content: compactToolResult(result), is_error: Boolean(result.isError) });
    }
    messages.push({ role: 'user', content: results });
  }
  throw new Error(`Model belum selesai setelah mencapai batas ${toolCallLimit} panggilan tool. Pecah instruksi menjadi beberapa langkah.`);
}

async function chatGemini({ model, key, system, history, prompt, tools, events, toolCallLimit }) {
  const contents = [
    ...(Array.isArray(history) ? history.filter(item => ['user', 'assistant'].includes(item.role)).slice(-30).map(item => ({ role: item.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(item.content || '') }] })) : []),
    { role: 'user', parts: [{ text: prompt }] },
  ];
  const declarations = tools.map(tool => ({ name: tool.name, description: tool.description, parameters: geminiSchema(tool.inputSchema) }));
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  for (let turn = 0; turn <= toolCallLimit; turn++) {
    const data = await postJson(url, { 'content-type': 'application/json', 'x-goog-api-key': key }, {
      systemInstruction: { parts: [{ text: system }] }, contents,
      ...(declarations.length ? { tools: [{ functionDeclarations: declarations }] } : {}),
    });
    const candidate = data.candidates?.[0];
    const content = candidate?.content;
    if (!content) throw new Error(data.promptFeedback?.blockReason ? `Permintaan diblokir: ${data.promptFeedback.blockReason}` : 'Gemini tidak mengembalikan jawaban.');
    const calls = (content.parts || []).filter(part => part.functionCall?.name).map(part => part.functionCall);
    if (!calls.length) return { answer: (content.parts || []).filter(part => part.text).map(part => part.text).join('\n'), events, usage: data.usageMetadata || null };
    contents.push(content);
    const responses = [];
    for (const call of calls) {
      if (events.length >= toolCallLimit) throw new Error(`Batas ${toolCallLimit} panggilan MCP dalam satu pesan tercapai.`);
      const result = await invokeMcp(call.name, call.args || {});
      events.push({ name: call.name, ok: !result.isError, warning: isWarningResult(result), summary: textContent(result).slice(0, 700) || (result.isError ? 'Tool gagal.' : 'Tool selesai.') });
      responses.push({ functionResponse: { name: call.name, response: { result: compactToolResult(result) } } });
    }
    contents.push({ role: 'user', parts: responses });
  }
  throw new Error(`Model belum selesai setelah mencapai batas ${toolCallLimit} panggilan tool. Pecah instruksi menjadi beberapa langkah.`);
}

async function handleChat(payload) {
  const provider = String(payload.provider || 'afes-free');
  const config = PROVIDERS[provider];
  if (!config) throw new Error('Penyedia model tidak dikenal.');
  const model = String(payload.model || (provider === 'afes-free' ? DEFAULT_FREE_MODEL : '')).trim();
  const prompt = String(payload.prompt || '').trim();
  const key = String(payload.key || '').trim();
  if (!model) throw new Error('Pilih atau tulis ID model.');
  if (!prompt) throw new Error('Tulis instruksi terlebih dahulu.');
  if (config.needsKey && !key) throw new Error(`Masukkan API key ${config.label}.`);
  if (prompt.length > 100_000) throw new Error('Pesan terlalu panjang.');
  const permissionMode = ['ask', 'plan', 'auto'].includes(payload.permissionMode) ? payload.permissionMode : 'ask';
  const useMcp = Boolean(permissionMode !== 'plan' && payload.useMcp && mcpClient);
  const tools = useMcp ? toolDefinitions() : [];
  const toolCallLimit = Math.max(1, Math.min(24, Number(payload.toolCallLimit) || 18));
  const attachments = Array.isArray(payload.attachments)
    ? payload.attachments
        .slice(0, 5)
        .map(att => ({
          name: String(att?.name || 'lampiran.txt').slice(0, 120),
          content: String(att?.content || '').slice(0, 40_000),
        }))
        .filter(att => att.content)
    : [];
  const effectivePrompt = attachments.length
    ? `${prompt}\n\n[LAMPIRAN PENGGUNA]\n${attachments.map(att => `--- ${att.name} ---\n${att.content}`).join('\n\n')}`
    : prompt;
  const system = systemPrompt(payload.skillIds, useMcp, payload.memory, permissionMode);
  if (config.kind === 'afes-free') {
    return chatAfesFree({ model, system, history: payload.history, prompt: effectivePrompt });
  }
  const common = {
    provider, model, key, baseUrl: payload.baseUrl, system,
    history: payload.history, prompt: effectivePrompt, tools, events: [],
    toolCallLimit,
  };
  if (config.kind === 'anthropic') return chatAnthropic(common);
  if (config.kind === 'gemini') return chatGemini(common);
  return chatOpenAi(common);
}

async function staticFile(req, res, pathname) {
  const route = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.resolve(PUBLIC_DIR, `.${route}`);
  if (!filePath.startsWith(`${PUBLIC_DIR}${path.sep}`) && filePath !== path.join(PUBLIC_DIR, 'index.html')) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  try {
    const contents = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const types = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.webmanifest': 'application/manifest+json; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.ico': 'image/x-icon',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.woff2': 'font/woff2',
    };
    res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream', 'cache-control': 'no-cache', 'referrer-policy': 'no-referrer-when-downgrade' });
    res.end(contents);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('File tidak ditemukan.');
  }
}

const server = http.createServer(async (req, res) => {
  if (!safeHost(req)) return json(res, 403, { error: 'Host tidak diizinkan.' });
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = decodeURIComponent(url.pathname);
  try {
    if (req.method === 'GET' && pathname === '/api/status') {
      return json(res, 200, {
        mcp: publicMcpStatus(),
        providers: PROVIDERS,
        defaultProvider: 'afes-free',
        defaultModel: DEFAULT_FREE_MODEL,
        freeAiReady: Boolean(String(process.env['GEMINI_API_KEY'] || '').trim()),
        discordConfigured: isDiscordConfigured(),
        redirectUri: getRedirectUri('/auth/callback'),
        appVersion: APP_VERSION,
        skillsVersion: SKILLS_VERSION,
        skillCount: skillCatalog.length,
      });
    }
    if (req.method === 'GET' && pathname === '/api/update-check') {
      return json(res, 200, await checkUpdateStatus());
    }
    if (req.method === 'GET' && pathname === '/api/skills') {
      await reloadSkillCatalog();
      return json(res, 200, skillCatalog);
    }

    // Discord OAuth 2.0 routes
    if (req.method === 'GET' && pathname === '/api/auth/url') {
      const clientId = String(process.env['DISCORD_CLIENT_ID'] || '').trim();
      const clientSecret = String(process.env['DISCORD_CLIENT_SECRET'] || '').trim();
      if (!clientId || !clientSecret) {
        return json(res, 500, { error: 'DISCORD_CLIENT_ID atau DISCORD_CLIENT_SECRET belum diisi di Settings > Secrets.' });
      }
      const { state, nonce } = createOAuthState();
      appendSetCookie(res, formatCookie(STATE_COOKIE_NAME, nonce, { path: '/auth/callback', maxAge: 600 }));
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: getRedirectUri('/auth/callback'),
        response_type: 'code',
        scope: DISCORD_SCOPE,
        state,
      });
      return json(res, 200, { url: `${DISCORD_AUTHORIZE_URL}?${params.toString()}` });
    }

    if (req.method === 'GET' && (pathname === '/auth/callback' || pathname === '/auth/callback/')) {
      const error = url.searchParams.get('error') || undefined;
      const code = url.searchParams.get('code') || undefined;
      const state = url.searchParams.get('state') || undefined;
      const cookies = parseCookies(req);
      const stateNonce = cookies[STATE_COOKIE_NAME];

      appendSetCookie(res, formatCookie(STATE_COOKIE_NAME, '', { path: '/auth/callback', maxAge: 0 }));

      if (error || !code || !consumeOAuthState(state, stateNonce)) {
        return htmlResponse(res, 400, renderOAuthCallbackHtml(false, error || 'Sesi OAuth tidak valid atau sudah kedaluwarsa.'));
      }

      try {
        const tokenResp = await fetch(DISCORD_TOKEN_URL, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({
            client_id: String(process.env['DISCORD_CLIENT_ID'] || '').trim(),
            client_secret: String(process.env['DISCORD_CLIENT_SECRET'] || '').trim(),
            grant_type: 'authorization_code',
            code,
            redirect_uri: getRedirectUri('/auth/callback'),
          }),
          signal: AbortSignal.timeout(15_000),
        });
        const tokenText = await tokenResp.text();
        let tokenData = {};
        try { tokenData = JSON.parse(tokenText); } catch {}
        if (!tokenResp.ok || !tokenData.access_token) {
          throw new Error(tokenData.error_description || tokenData.error || `Token exchange gagal (${tokenResp.status})`);
        }

        const profileResp = await fetch(DISCORD_USER_URL, {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
          signal: AbortSignal.timeout(15_000),
        });
        const profileText = await profileResp.text();
        let profile = {};
        try { profile = JSON.parse(profileText); } catch {}
        if (!profileResp.ok || !profile.id) {
          throw new Error('Tidak dapat mengambil profil Discord.');
        }

        const user = {
          id: String(profile.id),
          username: String(profile.username || '').slice(0, 64),
          globalName: String(profile.global_name || profile.username || 'User Discord').slice(0, 100),
          avatarUrl: buildDiscordAvatarUrl(profile),
        };

        const sessionId = crypto.randomBytes(32).toString('hex');
        saveOAuthSession(sessionId, { accessToken: tokenData.access_token, user });
        appendSetCookie(res, formatCookie(SESSION_COOKIE_NAME, sessionId, { path: '/', maxAge: 7 * 24 * 60 * 60 }));
        return htmlResponse(res, 200, renderOAuthCallbackHtml(true));
      } catch (err) {
        console.error('Discord OAuth callback error:', errorText(err));
        return htmlResponse(res, 500, renderOAuthCallbackHtml(false, 'Gagal menyelesaikan login Discord.'));
      }
    }

    if (req.method === 'GET' && pathname === '/api/auth/status') {
      const { session } = getRequestSession(req);
      return json(res, 200, {
        connected: Boolean(session),
        configured: isDiscordConfigured(),
        redirectUri: getRedirectUri('/auth/callback'),
        user: session ? session.user : null,
      });
    }

    if (req.method === 'POST' && pathname === '/api/auth/logout') {
      if (!isAllowedRequestOrigin(req.headers.origin)) {
        return json(res, 403, { error: 'Forbidden origin.' });
      }
      const { sid, session } = getRequestSession(req);
      if (session?.accessToken && isDiscordConfigured()) {
        const revokeBody = new URLSearchParams({
          client_id: String(process.env['DISCORD_CLIENT_ID'] || '').trim(),
          client_secret: String(process.env['DISCORD_CLIENT_SECRET'] || '').trim(),
          token: session.accessToken,
        });
        fetch(DISCORD_REVOKE_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: revokeBody.toString(),
        }).catch(() => {});
      }
      deleteOAuthSession(sid);
      appendSetCookie(res, formatCookie(SESSION_COOKIE_NAME, '', { path: '/', maxAge: 0 }));
      return json(res, 200, { ok: true });
    }

    const { session: activeOAuth } = getRequestSession(req);
    const ownerId = activeOAuth?.user?.id ? `discord:${activeOAuth.user.id}` : 'guest';
    const requireSameOriginIfAuthed = () => {
      if (activeOAuth && !isAllowedRequestOrigin(req.headers.origin)) {
        json(res, 403, { error: 'Forbidden origin.' });
        return false;
      }
      return true;
    };

    if ((req.method === 'GET' || req.method === 'POST') && (pathname === '/api/data-bundle' || pathname === '/api/data-bundle.zip')) {
      if (req.method === 'POST' && !requireSameOriginIfAuthed()) return;
      const body = req.method === 'POST' ? await readBody(req) : {};
      const userSessions = sessions
        .filter(item => (item.ownerId || 'guest') === ownerId)
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

      const rawDeviceId = String(body.deviceId || url.searchParams.get('deviceId') || '').trim();
      const validDeviceId = /^[a-zA-Z0-9-]{8,64}$/.test(rawDeviceId) ? rawDeviceId : crypto.randomUUID();
      const rawDeviceName = String(body.deviceName || url.searchParams.get('deviceName') || '').trim().slice(0, 64);

      const manifestJson = JSON.stringify({
        skillsVersion: SKILLS_VERSION,
        skillCount: skillCatalog.length,
        skillsHash,
        updatedAt: new Date().toISOString(),
      }, null, 2);
      const skillsJson = JSON.stringify(skillCatalog, null, 2);
      const deviceJson = JSON.stringify({ id: validDeviceId });
      const profileData = activeOAuth?.user
        ? {
            customerId: activeOAuth.user.id,
            name: activeOAuth.user.globalName || activeOAuth.user.username,
            username: activeOAuth.user.username,
            avatarUrl: activeOAuth.user.avatarUrl || '',
            deviceName: rawDeviceName || 'Web Browser',
          }
        : {
            customerId: null,
            name: 'Tamu',
            username: 'guest',
            avatarUrl: '',
            deviceName: rawDeviceName || 'Web Browser',
          };
      const profileJson = JSON.stringify(profileData, null, 2);

      const safeSettings = body.settings && typeof body.settings === 'object' ? { ...body.settings } : {};
      delete safeSettings.key;
      delete safeSettings.apiKey;
      const settingsJson = JSON.stringify({
        appVersion: APP_VERSION,
        skillsVersion: SKILLS_VERSION,
        credentialStorage: 'Web session memory (desktop: Windows Credential Manager)',
        ...safeSettings,
      }, null, 2);

      const attachmentFiles = [];
      for (const sessionItem of userSessions) {
        const safeTid = String(sessionItem.id || 'thread').replace(/[^a-zA-Z0-9_-]/g, '');
        for (const msg of (Array.isArray(sessionItem.messages) ? sessionItem.messages : [])) {
          for (const att of (Array.isArray(msg.attachments) ? msg.attachments : [])) {
            const safeName = String(att?.name || 'lampiran.txt').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
            attachmentFiles.push({
              path: `attachments/${safeTid}/${safeName}`,
              type: 'text',
              content: String(att?.content || ''),
            });
          }
        }
      }

      const files = [
        { path: 'skills-update/manifest.json', type: 'json', content: manifestJson },
        { path: 'skills-update/skills.json', type: 'json', content: skillsJson },
        ...userSessions.map(item => ({
          path: `threads/${String(item.id || 'thread').replace(/[^a-zA-Z0-9_-]/g, '')}.json`,
          type: 'json',
          content: JSON.stringify(item, null, 2),
        })),
        ...attachmentFiles,
        { path: 'settings.json', type: 'json', content: settingsJson },
        { path: 'device.json', type: 'json', content: deviceJson },
        { path: 'profile.json', type: 'json', content: profileJson },
      ];

      if (pathname === '/api/data-bundle.zip') {
        const zipEntries = [
          ...(userSessions.length ? [] : [{ path: 'afes-studio-data/threads/.keep', content: '' }]),
          ...(attachmentFiles.length ? [] : [{ path: 'afes-studio-data/attachments/.keep', content: '' }]),
          ...files.map(file => ({ path: `afes-studio-data/${file.path}`, content: file.content })),
        ];
        const zipBuffer = buildZipArchive(zipEntries);
        res.writeHead(200, {
          'content-type': 'application/zip',
          'content-disposition': 'attachment; filename="afes-studio-data.zip"',
          'content-length': zipBuffer.length,
          'cache-control': 'no-store',
        });
        return res.end(zipBuffer);
      }

      return json(res, 200, {
        folderName: 'afes-studio-data',
        threadCount: userSessions.length,
        attachmentCount: attachmentFiles.length,
        files,
      });
    }

    if (req.method === 'GET' && pathname === '/api/pc-package.zip') {
      const rootFiles = ['package.json', 'server.mjs', 'main.js', 'Run-AFES-STUDIO.cmd', '.env.example', 'README.md'];
      const zipEntries = [];
      for (const rel of rootFiles) {
        try {
          const content = await fs.readFile(path.join(APP_DIR, rel));
          zipEntries.push({ path: `AFES-STUDIO/${rel}`, content });
        } catch {}
      }
      const guideText = [
        'AFES STUDIO - Panduan Pasang di PC Windows',
        '==========================================',
        '',
        '1. Pastikan Node.js versi 22.12 atau lebih baru sudah terpasang (https://nodejs.org/).',
        '2. Ekstrak seluruh isi folder AFES-STUDIO dari file ZIP ini ke PC Anda (misalnya D:\\AFES-STUDIO).',
        '3. Klik dua kali file: Run-AFES-STUDIO.cmd',
        '   - Saat pertama kali dijalankan, dependency akan terpasang otomatis (membutuhkan internet).',
        '   - Setelah siap, browser akan terbuka ke http://127.0.0.1:4317/.',
        '4. Opsional: Untuk menjadikannya aplikasi desktop mandiri di taskbar/Start Menu:',
        '   - Di Chrome/Edge pada halaman http://127.0.0.1:4317/, klik tombol "Pasang di PC" di kanan atas aplikasi.',
        '5. Karena berjalan lokal di PC Anda, koneksi ke 9Router (http://localhost:20128/v1) dan Roblox Studio MCP berjalan langsung tanpa tunnel.',
        '',
      ].join('\r\n');
      zipEntries.push({ path: 'AFES-STUDIO/CARA-PASANG-DI-PC.txt', content: guideText });

      async function collectPublicDir(dirPath, relPrefix) {
        const entries = await fs.readdir(dirPath, { withFileTypes: true });
        for (const entry of entries) {
          const nextRel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
          if (nextRel === 'assets/aistudio' || nextRel.startsWith('assets/aistudio/')) continue;
          const fullPath = path.join(dirPath, entry.name);
          if (entry.isDirectory()) {
            await collectPublicDir(fullPath, nextRel);
          } else if (entry.isFile()) {
            const content = await fs.readFile(fullPath);
            zipEntries.push({ path: `AFES-STUDIO/public/${nextRel}`, content });
          }
        }
      }
      await collectPublicDir(PUBLIC_DIR, '');

      const zipBuffer = buildZipArchive(zipEntries);
      res.writeHead(200, {
        'content-type': 'application/zip',
        'content-disposition': 'attachment; filename="AFES-STUDIO-PC.zip"',
        'content-length': zipBuffer.length,
        'cache-control': 'no-store',
      });
      return res.end(zipBuffer);
    }

    if (req.method === 'GET' && pathname === '/api/sessions') {
      return json(
        res,
        200,
        sessions
          .filter(item => (item.ownerId || 'guest') === ownerId)
          .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')),
      );
    }
    if (req.method === 'GET' && pathname === '/api/trash') {
      if (pruneTrash()) await persistTrash();
      return json(
        res,
        200,
        trashSessions
          .filter(item => (item.ownerId || 'guest') === ownerId)
          .sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || '')),
      );
    }
    if (req.method === 'DELETE' && pathname === '/api/trash') {
      if (!requireSameOriginIfAuthed()) return;
      trashSessions = trashSessions.filter(item => (item.ownerId || 'guest') !== ownerId);
      await persistTrash();
      return json(res, 200, { ok: true });
    }
    const restoreMatch = pathname.match(/^\/api\/trash\/([a-zA-Z0-9-]+)\/restore$/);
    if (restoreMatch && req.method === 'POST') {
      if (!requireSameOriginIfAuthed()) return;
      if (pruneTrash()) await persistTrash();
      const index = trashSessions.findIndex(item => item.id === restoreMatch[1] && (item.ownerId || 'guest') === ownerId);
      if (index < 0) return json(res, 404, { error: 'Percakapan tidak ada di Sampah atau sudah kedaluwarsa.' });
      const [item] = trashSessions.splice(index, 1);
      const { deletedAt, ...restored } = item;
      sessions.unshift({ ...restored, ownerId, updatedAt: new Date().toISOString() });
      await persistSessions(); await persistTrash();
      return json(res, 200, { ok: true });
    }
    const trashMatch = pathname.match(/^\/api\/trash\/([a-zA-Z0-9-]+)$/);
    if (trashMatch && req.method === 'DELETE') {
      if (!requireSameOriginIfAuthed()) return;
      trashSessions = trashSessions.filter(item => !(item.id === trashMatch[1] && (item.ownerId || 'guest') === ownerId));
      await persistTrash(); return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && pathname === '/api/sessions') {
      if (!requireSameOriginIfAuthed()) return;
      const body = await readBody(req);
      const session = {
        id: newId(),
        ownerId,
        title: String(body.title || 'Percakapan baru').slice(0, 100),
        messages: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      sessions.push(session); await persistSessions(); return json(res, 201, session);
    }
    if (req.method === 'POST' && pathname === '/api/sessions/import') {
      if (!requireSameOriginIfAuthed()) return;
      const body = await readBody(req);
      const incoming = Array.isArray(body.sessions) ? body.sessions : (body.session ? [body.session] : []);
      if (!incoming.length) return json(res, 400, { error: 'Tidak ada data percakapan yang dikirim.' });
      let importedCount = 0;
      for (const rawItem of incoming.slice(0, 50)) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const msgs = Array.isArray(rawItem.messages)
          ? rawItem.messages.slice(-200).map(m => ({
              role: m?.role === 'user' ? 'user' : 'assistant',
              content: String(m?.content || '').slice(0, 100_000),
              ...(Array.isArray(m?.events) ? { events: m.events.slice(0, 30) } : {}),
              ...(Array.isArray(m?.attachments) ? {
                attachments: m.attachments.slice(0, 5).map(a => ({
                  name: String(a?.name || 'lampiran.txt').slice(0, 120),
                  size: Number(a?.size) || 0,
                  content: String(a?.content || '').slice(0, 40_000),
                })),
              } : {}),
              ...(m?.error ? { error: String(m.error).slice(0, 500) } : {}),
              at: String(m?.at || new Date().toISOString()),
            }))
          : [];
        const rawId = String(rawItem.id || '').replace(/[^a-zA-Z0-9-]/g, '');
        const existingIndex = rawId ? sessions.findIndex(item => item.id === rawId && (item.ownerId || 'guest') === ownerId) : -1;
        const safeId = rawId && !sessions.some(item => item.id === rawId && (item.ownerId || 'guest') !== ownerId) ? rawId : newId();
        const normalized = {
          id: existingIndex >= 0 ? sessions[existingIndex].id : safeId,
          ownerId,
          title: String(rawItem.title || 'Percakapan impor').slice(0, 100),
          messages: msgs,
          createdAt: String(rawItem.createdAt || new Date().toISOString()),
          updatedAt: String(rawItem.updatedAt || new Date().toISOString()),
        };
        if (existingIndex >= 0) sessions[existingIndex] = normalized;
        else sessions.push(normalized);
        importedCount++;
      }
      if (importedCount) await persistSessions();
      return json(res, 200, { imported: importedCount });
    }
    const sessionMatch = pathname.match(/^\/api\/sessions\/([a-zA-Z0-9-]+)$/);
    if (sessionMatch && req.method === 'PUT') {
      if (!requireSameOriginIfAuthed()) return;
      const body = await readBody(req);
      const index = sessions.findIndex(item => item.id === sessionMatch[1] && (item.ownerId || 'guest') === ownerId);
      if (index < 0) return json(res, 404, { error: 'Percakapan tidak ditemukan.' });
      sessions[index] = { ...sessions[index], ownerId, title: String(body.title || sessions[index].title).slice(0, 100), messages: Array.isArray(body.messages) ? body.messages.slice(-200) : sessions[index].messages, updatedAt: new Date().toISOString() };
      await persistSessions(); return json(res, 200, sessions[index]);
    }
    if (sessionMatch && req.method === 'DELETE') {
      if (!requireSameOriginIfAuthed()) return;
      const index = sessions.findIndex(item => item.id === sessionMatch[1] && (item.ownerId || 'guest') === ownerId);
      if (index < 0) return json(res, 404, { error: 'Percakapan tidak ditemukan.' });
      const [removed] = sessions.splice(index, 1);
      trashSessions = [{ ...removed, ownerId, deletedAt: new Date().toISOString() }, ...trashSessions.filter(item => item.id !== removed.id)];
      await persistSessions(); await persistTrash(); return json(res, 200, { ok: true });
    }
    if (req.method === 'GET' && pathname === '/api/mcp/status') return json(res, 200, publicMcpStatus());
    if (req.method === 'GET' && pathname === '/api/mcp/studios') {
      if (!mcpClient) return json(res, 200, { studios: [] });
      const listTool = mcpTools.find(tool => tool.name === 'list_roblox_studios');
      if (!listTool) return json(res, 200, { studios: [], available: false });
      const result = await invokeMcp(listTool.name, {});
      const decoded = decodedMcpResult(result);
      const studios = Array.isArray(decoded) ? decoded : (Array.isArray(decoded.studios) ? decoded.studios : []);
      return json(res, 200, { studios, available: true });
    }
    if (req.method === 'POST' && pathname === '/api/mcp/connect') return json(res, 200, await connectRobloxMcp());
    if (req.method === 'POST' && pathname === '/api/mcp/disconnect') return json(res, 200, await disconnectRobloxMcp());
    if (req.method === 'POST' && pathname === '/api/mcp/tool') {
      const body = await readBody(req);
      const result = await invokeMcp(String(body.name || ''), body.arguments || {});
      return json(res, 200, result);
    }
    if (req.method === 'POST' && pathname === '/api/provider/models') {
      const body = await readBody(req);
      return json(res, 200, await fetchProviderModels({
        provider: String(body.provider || '9router'),
        baseUrl: String(body.baseUrl || ''),
        key: String(body.key || '').trim(),
      }));
    }
    if (req.method === 'POST' && pathname === '/api/chat') {
      const body = await readBody(req);
      return json(res, 200, await handleChat(body));
    }
    if (pathname.startsWith('/api/')) return json(res, 404, { error: 'API tidak ditemukan.' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Metode tidak didukung.' });
    return staticFile(req, res, pathname);
  } catch (err) {
    const status = err.status || 400;
    return json(res, status, { error: errorText(err) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`AFES STUDIO berjalan di http://${HOST}:${PORT}`);
  console.log('Kunci API AI hanya dipakai per permintaan dan tidak disimpan ke disk.');
});

async function shutdown() {
  try { await disconnectRobloxMcp(); } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

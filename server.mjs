import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(APP_DIR, 'public');
const DATA_DIR = process.env.AFES_DATA_DIR ? path.resolve(process.env.AFES_DATA_DIR) : path.join(APP_DIR, 'data');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const TRASH_FILE = path.join(DATA_DIR, 'trash.json');
const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 4317);
const MAX_BODY = 2_000_000;

const PROVIDERS = {
  openai: { label: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', needsKey: true },
  anthropic: { label: 'Anthropic', kind: 'anthropic', baseUrl: 'https://api.anthropic.com', needsKey: true },
  gemini: { label: 'Google Gemini', kind: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', needsKey: true },
  deepseek: { label: 'DeepSeek', kind: 'openai', baseUrl: 'https://api.deepseek.com/v1', needsKey: true },
  openrouter: { label: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', needsKey: true },
  groq: { label: 'Groq', kind: 'openai', baseUrl: 'https://api.groq.com/openai/v1', needsKey: true },
  together: { label: 'Together AI', kind: 'openai', baseUrl: 'https://api.together.xyz/v1', needsKey: true },
  ollama: { label: 'Ollama lokal', kind: 'openai', baseUrl: 'http://127.0.0.1:11434/v1', needsKey: false },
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
  const host = String(req.headers.host || '').toLowerCase();
  return host === `${HOST}:${PORT}` || host === `localhost:${PORT}` || host === `${HOST}` || host === `localhost`;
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

let skillCatalog = [];
try { skillCatalog = JSON.parse(await fs.readFile(path.join(PUBLIC_DIR, 'skills.json'), 'utf8')); }
catch { skillCatalog = []; }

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

async function getOllamaStatus() {
  try {
    const response = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(2500) });
    if (!response.ok) return { checked: true, available: false, models: [], error: `Ollama membalas HTTP ${response.status}.` };
    const data = await response.json();
    return {
      checked: true,
      available: true,
      models: Array.isArray(data.models) ? data.models.map(item => ({ name: String(item.name || ''), size: Number(item.size || 0) })).filter(item => item.name) : [],
    };
  } catch {
    return { checked: true, available: false, models: [], error: 'Ollama tidak merespons di 127.0.0.1:11434.' };
  }
}

function ollamaHasModel(status, model) {
  const requested = String(model || '').trim();
  return Boolean(requested && status.models.some(item => item.name === requested || (!requested.includes(':') && item.name === `${requested}:latest`)));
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

async function getJson(url, headers = {}) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  const raw = await response.text();
  let data;
  try { data = JSON.parse(raw); } catch { data = { raw }; }
  if (!response.ok) {
    const message = data?.error?.message || data?.message || data?.raw || `HTTP ${response.status}`;
    throw new Error(String(message).slice(0, 1200));
  }
  return data;
}

function sortedUniqueIds(items) {
  return [...new Set(items.map(item => String(item || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function openAiModelIds(data) {
  const list = Array.isArray(data?.data) ? data.data : (Array.isArray(data?.models) ? data.models : []);
  return sortedUniqueIds(list.map(item => (typeof item === 'string' ? item : item?.id)));
}

async function listProviderModels({ provider, key, baseUrl }) {
  const config = PROVIDERS[provider];
  if (!config) throw new Error('Penyedia model tidak dikenal.');
  const trimmedKey = String(key || '').trim();
  if (provider === 'ollama') {
    const status = await getOllamaStatus();
    if (!status.available) throw new Error('Ollama belum berjalan. Buka Ollama dari menu Start, lalu coba lagi.');
    if (!status.models.length) throw new Error('Belum ada model terunduh di Ollama. Jalankan: ollama pull qwen3:4b');
    return { models: status.models.map(item => item.name) };
  }
  if (config.kind === 'anthropic') {
    if (!trimmedKey) throw new Error(`Masukkan API key ${config.label} untuk memuat daftar model.`);
    const data = await getJson('https://api.anthropic.com/v1/models?limit=100', {
      'x-api-key': trimmedKey, 'anthropic-version': '2023-06-01',
    });
    return { models: sortedUniqueIds((Array.isArray(data.data) ? data.data : []).map(item => item?.id)) };
  }
  if (config.kind === 'gemini') {
    if (!trimmedKey) throw new Error(`Masukkan API key ${config.label} untuk memuat daftar model.`);
    const data = await getJson(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${encodeURIComponent(trimmedKey)}`);
    const models = (Array.isArray(data.models) ? data.models : [])
      .filter(item => !item.supportedGenerationMethods || item.supportedGenerationMethods.includes('generateContent'))
      .map(item => String(item.name || '').replace(/^models\//, ''));
    return { models: sortedUniqueIds(models) };
  }
  const base = cleanBaseUrl(baseUrl, config.baseUrl);
  const headers = {};
  if (trimmedKey) headers.authorization = `Bearer ${trimmedKey}`;
  const data = await getJson(`${base}/models`, headers);
  return { models: openAiModelIds(data) };
}

async function verifyGoogleCredential(credential, clientId) {
  if (!credential || credential.length > 20_000) throw new Error('Credential Google tidak valid.');
  if (!clientId || !clientId.endsWith('.apps.googleusercontent.com')) throw new Error('Google OAuth Client ID belum benar.');
  const url = new URL('https://oauth2.googleapis.com/tokeninfo');
  url.searchParams.set('id_token', credential);
  const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error('Google tidak dapat memverifikasi sesi login ini. Coba masuk kembali.');
  const claims = await response.json();
  const expiresAt = Number(claims.exp || 0);
  const issuerOk = claims.iss === 'accounts.google.com' || claims.iss === 'https://accounts.google.com';
  const audienceOk = claims.aud === clientId;
  const emailVerified = claims.email_verified === true || claims.email_verified === 'true';
  if (!issuerOk || !audienceOk || expiresAt <= Math.floor(Date.now() / 1000) || !claims.sub || !claims.email || !emailVerified) {
    throw new Error('Credential Google tidak cocok dengan Client ID atau sudah kedaluwarsa.');
  }
  return {
    id: String(claims.sub),
    email: String(claims.email),
    name: String(claims.name || claims.given_name || claims.email).slice(0, 120),
    picture: String(claims.picture || '').slice(0, 2000),
  };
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

async function chatOpenAi({ provider, model, key, baseUrl, system, history, prompt, tools, events, toolCallLimit }) {
  const config = PROVIDERS[provider];
  const base = cleanBaseUrl(baseUrl, config.baseUrl);
  const messages = [
    { role: 'system', content: system },
    ...(Array.isArray(history) ? history.filter(item => ['user', 'assistant'].includes(item.role)).slice(-30) : []),
    { role: 'user', content: prompt },
  ];
  const defs = openAiToolDefs(tools);
  for (let turn = 0; turn <= toolCallLimit; turn++) {
    const headers = { 'content-type': 'application/json' };
    if (key) headers.authorization = `Bearer ${key}`;
    const data = await postJson(`${base}/chat/completions`, headers, {
      model,
      messages,
      ...(defs.length ? { tools: defs, tool_choice: 'auto' } : {}),
    });
    const message = data.choices?.[0]?.message;
    if (!message) throw new Error('Penyedia AI tidak mengembalikan jawaban.');
    if (!message.tool_calls?.length) {
      const rawContent = message.content;
      const text = Array.isArray(rawContent)
        ? rawContent.map(part => (typeof part === 'string' ? part : part?.text || '')).join('')
        : String(rawContent || '');
      return { answer: text || String(message.reasoning_content || ''), events, usage: data.usage || null };
    }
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

const OPENCODE_DIR = process.env.AFES_OPENCODE_DIR || process.cwd();
const OPENCODE_HOST = '127.0.0.1';
const OPENCODE_PORT = Number(process.env.OPENCODE_SERVE_PORT || 4331);
const OPENCODE_HEALTH_TIMEOUT_MS = 1500;

async function opencodeReady() {
  try {
    const response = await fetch(`http://${OPENCODE_HOST}:${OPENCODE_PORT}/api/sessions`, { signal: AbortSignal.timeout(OPENCODE_HEALTH_TIMEOUT_MS) });
    return response.ok;
  } catch {
    return false;
  }
}

async function startOpencodeServer() {
  const healthUrl = `http://${OPENCODE_HOST}:${OPENCODE_PORT}/api/sessions`;
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (await opencodeReady()) return true;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  return false;
}

async function opencodeChat({ prompt, directory, events }) {
  if (!await startOpencodeServer()) throw new Error('Server opencode tidak dapat dijalankan. Pastikan opencode terpasang dan struktur opencode.json sudah ada.');
  const workingDirectory = directory || OPENCODE_DIR;
  const created = await postJson(`http://${OPENCODE_HOST}:${OPENCODE_PORT}/session`, {}, { title: 'AFES STUDIO', directory: workingDirectory });
  const response = await fetch(`http://${OPENCODE_HOST}:${OPENCODE_PORT}/session/${created.id}/message`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ parts: [{ type: 'text', text: prompt }] }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) {
    const raw = await response.text();
    throw new Error(`opencode membalas HTTP ${response.status}: ${String(raw || '').slice(0, 800)}`);
  }
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let answer = '';
  let latestSessionId = created.id;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() || '';
    for (const frame of frames) {
      let payload;
      try { payload = JSON.parse(frame); } catch { continue; }
      if (payload?.info?.sessionID) latestSessionId = payload.info.sessionID;
      if (payload?.type === 'text' && payload.part?.sessionID === latestSessionId) {
        if (payload.part.text) answer += payload.part.text;
        events.push({ name: 'opencode-text', ok: true, summary: 'Mensurasi jawaban opencode…', summaryLength: answer.length });
      }
    }
  }
  if (answer.trim()) return answer;
  const messages = await fetch(`http://${OPENCODE_HOST}:${OPENCODE_PORT}/session/${latestSessionId}/message`).then(response => response.json());
  for (const message of [...messages].reverse()) {
    if (message?.info?.role !== 'assistant') continue;
    const text = (message.info.parts || []).filter(part => part.type === 'text').map(part => part.text).join('');
    if (text.trim()) return text;
  }
  throw new Error('opencode tidak mengembalikan jawaban.');
}

async function handleChat(payload) {
  const provider = String(payload.provider || 'openai');
  const config = PROVIDERS[provider] || PROVIDERS.custom;
  if (String(provider) === 'opencode') {
    const prompt = String(payload.prompt || '').trim();
    if (!prompt) throw new Error('Tulis instruksi terlebih dahulu.');
    if (prompt.length > 100_000) throw new Error('Pesan terlalu panjang.');
    return opencodeChat({ prompt, directory: payload.directory, events: [] });
  }
  if (!config) throw new Error('Penyedia model tidak dikenal.');
  const model = String(payload.model || '').trim();
  const prompt = String(payload.prompt || '').trim();
  const key = String(payload.key || '').trim();
  if (!model) throw new Error('Pilih atau tulis ID model.');
  if (!prompt) throw new Error('Tulis instruksi terlebih dahulu.');
  if (config.needsKey && !key) throw new Error(`Masukkan API key ${config.label}.`);
  if (provider === 'ollama') {
    const status = await getOllamaStatus();
    if (!status.available) throw new Error('Ollama belum berjalan. Buka Ollama dari menu Start, lalu coba kirim pesan lagi.');
    if (!ollamaHasModel(status, model)) throw new Error(`Model ${model} belum diunduh di Ollama. Jalankan perintah: ollama pull ${model}`);
  }
  if (prompt.length > 100_000) throw new Error('Pesan terlalu panjang.');
  const permissionMode = ['ask', 'plan', 'auto'].includes(payload.permissionMode) ? payload.permissionMode : 'ask';
  const useMcp = Boolean(permissionMode !== 'plan' && payload.useMcp && mcpClient);
  const tools = useMcp ? toolDefinitions() : [];
  const toolCallLimit = Math.max(1, Math.min(24, Number(payload.toolCallLimit) || 18));
  const common = {
    provider, model, key, baseUrl: payload.baseUrl, system: systemPrompt(payload.skillIds, useMcp, payload.memory, permissionMode),
    history: payload.history, prompt, tools, events: [],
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
    const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml' };
    res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream', 'cache-control': 'no-cache', 'referrer-policy': 'no-referrer-when-downgrade' });
    res.end(contents);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('File tidak ditemukan.');
  }
}

const server = http.createServer(async (req, res) => {
  if (!safeHost(req)) return json(res, 403, { error: 'Host tidak diizinkan.' });
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  const pathname = decodeURIComponent(url.pathname);
  try {
    if (req.method === 'GET' && pathname === '/api/status') return json(res, 200, { mcp: publicMcpStatus(), providers: PROVIDERS });
    if (req.method === 'GET' && pathname === '/api/ollama/status') return json(res, 200, await getOllamaStatus());
    if (req.method === 'GET' && pathname === '/api/skills') return json(res, 200, skillCatalog);
    if (req.method === 'GET' && pathname === '/api/sessions') return json(res, 200, [...sessions].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')));
    if (req.method === 'GET' && pathname === '/api/trash') {
      if (pruneTrash()) await persistTrash();
      return json(res, 200, [...trashSessions].sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || '')));
    }
    if (req.method === 'DELETE' && pathname === '/api/trash') {
      trashSessions = []; await persistTrash(); return json(res, 200, { ok: true });
    }
    const restoreMatch = pathname.match(/^\/api\/trash\/([a-zA-Z0-9-]+)\/restore$/);
    if (restoreMatch && req.method === 'POST') {
      if (pruneTrash()) await persistTrash();
      const index = trashSessions.findIndex(item => item.id === restoreMatch[1]);
      if (index < 0) return json(res, 404, { error: 'Percakapan tidak ada di Sampah atau sudah kedaluwarsa.' });
      const [item] = trashSessions.splice(index, 1);
      const { deletedAt, ...restored } = item;
      sessions.unshift({ ...restored, updatedAt: new Date().toISOString() });
      await persistSessions(); await persistTrash();
      return json(res, 200, { ok: true });
    }
    const trashMatch = pathname.match(/^\/api\/trash\/([a-zA-Z0-9-]+)$/);
    if (trashMatch && req.method === 'DELETE') {
      trashSessions = trashSessions.filter(item => item.id !== trashMatch[1]);
      await persistTrash(); return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && pathname === '/api/sessions') {
      const body = await readBody(req);
      const session = { id: newId(), title: String(body.title || 'Percakapan baru').slice(0, 100), messages: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      sessions.push(session); await persistSessions(); return json(res, 201, session);
    }
    const sessionMatch = pathname.match(/^\/api\/sessions\/([a-zA-Z0-9-]+)$/);
    if (sessionMatch && req.method === 'PUT') {
      const body = await readBody(req);
      const index = sessions.findIndex(item => item.id === sessionMatch[1]);
      if (index < 0) return json(res, 404, { error: 'Percakapan tidak ditemukan.' });
      sessions[index] = { ...sessions[index], title: String(body.title || sessions[index].title).slice(0, 100), messages: Array.isArray(body.messages) ? body.messages.slice(-200) : sessions[index].messages, updatedAt: new Date().toISOString() };
      await persistSessions(); return json(res, 200, sessions[index]);
    }
    if (sessionMatch && req.method === 'DELETE') {
      const index = sessions.findIndex(item => item.id === sessionMatch[1]);
      if (index < 0) return json(res, 404, { error: 'Percakapan tidak ditemukan.' });
      const [removed] = sessions.splice(index, 1);
      trashSessions = [{ ...removed, deletedAt: new Date().toISOString() }, ...trashSessions.filter(item => item.id !== removed.id)];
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
    if (req.method === 'POST' && pathname === '/api/auth/google') {
      const body = await readBody(req);
      const user = await verifyGoogleCredential(String(body.credential || ''), String(body.clientId || '').trim());
      return json(res, 200, { user });
    }
    if (req.method === 'POST' && pathname === '/api/models') {
      const body = await readBody(req);
      return json(res, 200, await listProviderModels(body));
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
  console.log('Kunci API AI dipakai per permintaan; aplikasi desktop menyimpannya terenkripsi di perangkat.');
});

async function shutdown() {
  try { await disconnectRobloxMcp(); } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

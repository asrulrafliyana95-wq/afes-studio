const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
const cloudConfig = globalThis.AFES_CLOUD_CONFIG || {};
const cloudApiBase = (() => {
  const value = String(cloudConfig.apiBase || '').trim();
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return '';
    return url.toString().replace(/\/+$/, '');
  } catch { return ''; }
})();
const configuredGoogleClientId = String(cloudConfig.googleClientId || '').trim();

const PROVIDER_INFO = {
  openai: { label: 'OpenAI', base: 'https://api.openai.com/v1', key: true, models: ['gpt-4.1', 'gpt-4.1-mini', 'o3-mini'], hint: 'Gunakan API key dari platform OpenAI. ID model dapat berbeda menurut akses akun.' },
  anthropic: { label: 'Anthropic', base: 'https://api.anthropic.com', key: true, models: ['claude-sonnet-4-20250514', 'claude-opus-4-20250514', 'claude-3-7-sonnet-latest'], hint: 'Key Anthropic digunakan di server lokal untuk panggilan Messages API.' },
  gemini: { label: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta', key: true, models: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'], hint: 'Gunakan Gemini API key dan nama model yang tersedia di project Google Anda.' },
  deepseek: { label: 'DeepSeek', base: 'https://api.deepseek.com/v1', key: true, models: ['deepseek-chat', 'deepseek-reasoner'], hint: 'Endpoint DeepSeek memakai format API yang kompatibel dengan OpenAI.' },
  openrouter: { label: 'OpenRouter', base: 'https://openrouter.ai/api/v1', key: true, models: ['openrouter/auto', 'openai/gpt-4.1', 'anthropic/claude-sonnet-4'], hint: 'Pilih model dari katalog OpenRouter atau isi model ID sendiri.' },
  groq: { label: 'Groq', base: 'https://api.groq.com/openai/v1', key: true, models: ['llama-3.3-70b-versatile', 'qwen/qwen3-32b', 'openai/gpt-oss-120b'], hint: 'Model dan ketersediaan dapat berubah di katalog Groq.' },
  together: { label: 'Together AI', base: 'https://api.together.xyz/v1', key: true, models: ['meta-llama/Llama-3.3-70B-Instruct-Turbo', 'Qwen/Qwen3-235B-A22B-fp8-tput'], hint: 'Masukkan ID model yang diaktifkan untuk akun Together AI Anda.' },
  ollama: { label: 'Ollama lokal', base: 'http://127.0.0.1:11434/v1', key: false, models: ['qwen3:4b', 'qwen3:1.7b', 'qwen3:8b'], hint: 'Tidak perlu API key. Jalankan Ollama, lalu pilih model yang sudah tersedia di komputer ini. Qwen3 4B berukuran sekitar 2,5 GB dan dapat memakai MCP.' },
  custom: { label: 'OpenAI compatible', base: '', key: false, models: ['your-model-id'], hint: 'Masukkan Base URL dan model ID untuk endpoint OpenAI-compatible Anda.' },
};

const DEFAULT_SKILLS = ['luau-scripting', 'server-client', 'game-security'];
const RECOMMENDED_SKILLS = ['game-design', 'luau-scripting', 'server-client', 'game-security', 'performance-optimization'];
let skillCatalog = [];
let skillSelection = [...DEFAULT_SKILLS];
let draftSkillSelection = [...DEFAULT_SKILLS];
let categorySelection = 'Semua';
let sessions = [];
let activeSessionId = null;
let mcpStatus = { connected: false, connecting: false, tools: [], toolCount: 0 };
let studioSessions = [];
let studioTab = 'explorer';
let consoleFilter = 'all';
let googleClientId = '';
let googleUser = null;
let googleScriptPromise = null;
let googleInitializedClientId = '';
let walletBalance = null;
let walletPacks = [];
let walletPurchasesEnabled = false;
let ollamaStatus = { checked: false, available: false, models: [] };
let modelCache = {};
let appTheme = 'dark';
let appearancePrefs = { accent: 'silver', textSize: 'normal', density: 'comfortable', animations: true, securityMode: 'ask', toolCallLimit: 18 };
let memoryEnabled = true;
let memoryNotes = { global: '', byGame: {} };
let trashSessions = [];
let chatBusy = false;
let toastTimer = 0;

const providerSelect = $('#provider-select');
const modelInput = $('#model-input');
const baseUrlInput = $('#base-url');
const apiKeyInput = $('#api-key');
const desktopBridge = globalThis.afesDesktop || null;
const KEY_STORE_PREFIX = 'afes-api-key:';

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...(options.body ? { 'content-type': 'application/json' } : {}), ...(options.headers || {}) },
  });
  let data;
  try { data = await response.json(); } catch { data = {}; }
  if (!response.ok) throw new Error(data.error || `Permintaan gagal (${response.status}).`);
  return data;
}

async function cloudApi(path, options = {}) {
  if (!cloudApiBase) throw new Error('AFES Cloud belum dikonfigurasi pada aplikasi ini.');
  const { auth = true, ...requestOptions } = options;
  const token = localStorage.getItem('afes-cloud-access-token') || '';
  const headers = { ...(requestOptions.body ? { 'content-type': 'application/json' } : {}), ...(requestOptions.headers || {}) };
  if (token && auth) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${cloudApiBase}${path}`, { ...requestOptions, headers });
  let data;
  try { data = await response.json(); } catch { data = {}; }
  if (!response.ok) throw new Error(data.error || `Permintaan cloud gagal (${response.status}).`);
  return data;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

function formatAssistantText(value) {
  const input = String(value || '');
  const chunks = [];
  const codeRegex = /```([^\n`]*)\n([\s\S]*?)```/g;
  let last = 0;
  let match;
  while ((match = codeRegex.exec(input))) {
    if (match.index > last) chunks.push(formatPlain(input.slice(last, match.index)));
    const lang = escapeHtml(match[1].trim());
    const code = escapeHtml(match[2].replace(/\n$/, ''));
    chunks.push(`<pre><code${lang ? ` data-language="${lang}"` : ''}>${code}</code><button class="copy-code" type="button">Salin</button></pre>`);
    last = codeRegex.lastIndex;
  }
  if (last < input.length || !chunks.length) chunks.push(formatPlain(input.slice(last)));
  return chunks.join('');
}

function formatPlain(value) {
  let html = escapeHtml(value);
  html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  return html.split(/\n{2,}/).map(part => `<p>${part.replace(/\n/g, '<br>')}</p>`).join('');
}

function showToast(message) {
  $('#toast-text').textContent = message;
  $('#toast').classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.add('hidden'), 2400);
}

function applyTheme(theme, persist = true) {
  appTheme = theme === 'light' ? 'light' : 'dark';
  document.body.dataset.theme = appTheme;
  const light = appTheme === 'light';
  const logo = $('.app-logo');
  if (logo) logo.src = light ? '/afes-logo-light.svg' : '/afes-logo.svg';
  $('#theme-toggle-icon').textContent = light ? '☾' : '☼';
  $('#theme-toggle').title = light ? 'Ganti ke tema gelap' : 'Ganti ke tema putih';
  $('#theme-toggle').setAttribute('aria-label', light ? 'Ganti ke tema gelap' : 'Ganti ke tema putih');
  $('meta[name="theme-color"]').content = light ? '#f2f4f6' : '#090a0d';
  if (persist) localStorage.setItem('afes-theme', appTheme);
  if (!$('#settings-modal')?.classList.contains('hidden')) renderSettingsState();
}

function applyAppearancePreferences(persist = true) {
  const allowedAccents = ['silver', 'amber', 'blue', 'violet'];
  const allowedSizes = ['normal', 'large', 'xlarge'];
  const allowedDensities = ['comfortable', 'compact'];
  if (!allowedAccents.includes(appearancePrefs.accent)) appearancePrefs.accent = 'silver';
  if (!allowedSizes.includes(appearancePrefs.textSize)) appearancePrefs.textSize = 'normal';
  if (!allowedDensities.includes(appearancePrefs.density)) appearancePrefs.density = 'comfortable';
  document.body.dataset.accent = appearancePrefs.accent;
  document.body.dataset.textSize = appearancePrefs.textSize;
  document.body.dataset.density = appearancePrefs.density;
  document.body.dataset.motion = appearancePrefs.animations ? 'on' : 'off';
  $$('[data-accent-choice]').forEach(button => button.classList.toggle('is-selected', button.dataset.accentChoice === appearancePrefs.accent));
  $$('[data-text-size]').forEach(button => button.classList.toggle('is-selected', button.dataset.textSize === appearancePrefs.textSize));
  $$('[data-density-choice]').forEach(button => button.classList.toggle('is-selected', button.dataset.densityChoice === appearancePrefs.density));
  const animationButton = $('#setting-animations');
  if (animationButton) {
    animationButton.setAttribute('aria-pressed', String(appearancePrefs.animations));
    animationButton.classList.toggle('is-on', appearancePrefs.animations);
    animationButton.textContent = appearancePrefs.animations ? 'Aktif' : 'Nonaktif';
  }
  if (persist) savePreferences();
}

function syncSecurityModeUi() {
  $$('[data-security-mode]').forEach(button => {
    const selected = button.dataset.securityMode === appearancePrefs.securityMode;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  const checkbox = $('#use-mcp');
  if (!checkbox) return;
  const online = Boolean(mcpStatus.connected);
  if (!online || appearancePrefs.securityMode === 'plan') checkbox.checked = false;
  else if (appearancePrefs.securityMode === 'auto') checkbox.checked = true;
  checkbox.disabled = !online || appearancePrefs.securityMode !== 'ask';
  const label = $('#mcp-toggle-text');
  if (label) label.textContent = appearancePrefs.securityMode === 'plan' ? 'Rencana saja' : appearancePrefs.securityMode === 'auto' ? 'MCP otomatis' : 'Tanya Studio';
}

function loadTheme() {
  applyTheme(localStorage.getItem('afes-theme') || 'dark', false);
}

function renderSettingsState() {
  const selectedProvider = providerSelect.value;
  const selectedModel = modelInput.value.trim();
  const hasOllamaModel = ollamaStatus.models.some(item => item.name === selectedModel || (!selectedModel.includes(':') && item.name === `${selectedModel}:latest`));
  const modelReady = selectedProvider === 'ollama' ? Boolean(ollamaStatus.available && hasOllamaModel) : Boolean(apiKeyInput.value.trim());
  let modelDetail = `${PROVIDER_INFO[selectedProvider]?.label || 'Provider'} · ${selectedModel || 'Model belum dipilih'}`;
  if (selectedProvider === 'ollama') {
    modelDetail = !ollamaStatus.checked
      ? 'Memeriksa layanan Ollama lokal…'
      : !ollamaStatus.available
        ? 'Ollama belum aktif di komputer ini. Buka Ollama lalu cek kembali.'
        : hasOllamaModel
          ? `Ollama aktif · ${selectedModel} siap dipakai tanpa API key.`
          : `Ollama aktif, tetapi ${selectedModel || 'model ini'} belum diunduh. Jalankan ollama pull ${selectedModel || 'qwen3:4b'}.`;
  } else if (!modelReady) {
    modelDetail += ' · API key belum diisi';
  }
  const hasSavedWork = sessions.some(session => Array.isArray(session.messages) && session.messages.length > 0);
  const steps = [
    { icon: '◎', title: 'Masuk dengan Google', detail: googleUser?.email || 'Gunakan akun Google untuk menghubungkan profil AFES.', ready: Boolean(googleUser?.email), action: 'google', actionLabel: 'Masuk' },
    { icon: '✦', title: 'Pilih model AI', detail: modelDetail, ready: modelReady, action: 'agent', actionLabel: 'Atur' },
    { icon: '◈', title: 'Sambungkan Roblox Studio', detail: mcpStatus.connected ? `${mcpStatus.toolCount} tool tersedia melalui MCP.` : 'Aktifkan “Enable Studio as MCP server” di Roblox Studio.', ready: Boolean(mcpStatus.connected), action: 'studio', actionLabel: 'Atur' },
    { icon: '✧', title: 'Pilih skill Roblox', detail: `${skillSelection.length} skill aktif untuk pesan berikutnya.`, ready: skillSelection.length > 0, action: 'skills', actionLabel: 'Pilih' },
    { icon: '▤', title: 'Simpan pekerjaan', detail: hasSavedWork ? `${sessions.length} percakapan tersimpan otomatis di perangkat ini.` : 'Mulai percakapan; riwayat tersimpan lokal otomatis.', ready: hasSavedWork, action: 'chat', actionLabel: 'Buka chat' },
  ];
  const readyCount = steps.filter(step => step.ready).length;
  $('#settings-ready-count').textContent = String(readyCount);
  $('#settings-progress-label').textContent = readyCount === steps.length ? 'Workspace siap digunakan' : 'Selesaikan langkah yang Anda perlukan';
  $('#settings-progress-bar').style.width = `${readyCount / steps.length * 100}%`;
  $('#settings-setup-list').innerHTML = steps.map(step => `<article class="settings-setup-row ${step.ready ? 'is-ready' : ''}"><span class="settings-step-icon">${step.icon}</span><div class="settings-step-copy"><strong>${escapeHtml(step.title)}</strong><small>${escapeHtml(step.detail)}</small></div><button class="settings-step-action ${step.ready ? 'is-ready' : ''}" data-settings-action="${step.action}">${step.ready ? 'Siap' : step.actionLabel}</button></article>`).join('');
  $('#settings-memory-count').textContent = String(sessions.length);
  $('#settings-skill-count').textContent = String(skillSelection.length);
  $('#settings-account-name').textContent = googleUser?.name || googleUser?.email || 'Belum masuk';
  $('#settings-account-detail').textContent = googleUser?.email || (cloudApiBase ? 'Masuk dengan Google untuk menghubungkan akun AFES.' : 'Profil Google lokal tersedia; sinkronisasi cloud belum dikonfigurasi.');
  $('#settings-account-login').textContent = googleUser ? 'Kelola akun Google' : 'Masuk dengan Google';
  $$('[data-theme-choice]').forEach(button => button.classList.toggle('is-selected', button.dataset.themeChoice === appTheme));
  $$('[data-tool-limit]').forEach(button => button.classList.toggle('is-selected', Number(button.dataset.toolLimit) === appearancePrefs.toolCallLimit));
  applyAppearancePreferences(false);
  syncSecurityModeUi();
  if ($('#settings-page-memory').classList.contains('active')) renderMemoryEditors();
  if ($('#settings-page-trash').classList.contains('active')) renderTrash();
}

function setSettingsPage(page) {
  const valid = ['prep', 'appearance', 'agent', 'security', 'shortcuts', 'memory', 'skills', 'studio', 'account', 'trash', 'about'];
  const selected = valid.includes(page) ? page : 'prep';
  const labels = { prep: 'Persiapan', appearance: 'Tampilan', agent: 'Agent', security: 'Keamanan & review', shortcuts: 'Pintasan', memory: 'Memori', skills: 'Skill', studio: 'Roblox Studio', account: 'Akun', trash: 'Sampah', about: 'Tentang' };
  $$('.settings-nav-item').forEach(button => button.classList.toggle('active', button.dataset.settingsPage === selected));
  $$('.settings-page').forEach(section => section.classList.toggle('active', section.id === `settings-page-${selected}`));
  $('#settings-subtitle').textContent = labels[selected];
  $('#settings-content').scrollTop = 0;
  if (selected === 'trash') loadTrash();
  if (selected === 'memory') renderMemoryEditors();
  renderSettingsState();
}

function openSettings(page = 'prep') {
  openModal('settings-modal');
  setSettingsPage(page);
}

function savePreferences() {
  const settings = {
    provider: providerSelect.value,
    model: modelInput.value.trim(),
    baseUrl: baseUrlInput.value.trim(),
    accent: appearancePrefs.accent,
    textSize: appearancePrefs.textSize,
    density: appearancePrefs.density,
    animations: appearancePrefs.animations,
    securityMode: appearancePrefs.securityMode,
    toolCallLimit: appearancePrefs.toolCallLimit,
    memoryEnabled,
  };
  localStorage.setItem('roblox-ai-studio-settings', JSON.stringify(settings));
  localStorage.setItem('roblox-ai-studio-skills', JSON.stringify(skillSelection));
  syncTopModel();
}

function loadPreferences() {
  try {
    const settings = JSON.parse(localStorage.getItem('roblox-ai-studio-settings') || '{}');
    if (PROVIDER_INFO[settings.provider]) providerSelect.value = settings.provider;
    modelInput.value = providerSelect.value === 'ollama' && settings.model === 'qwen2.5-coder:14b'
      ? 'qwen3:4b'
      : settings.model || PROVIDER_INFO[providerSelect.value].models[0];
    baseUrlInput.value = settings.baseUrl || PROVIDER_INFO[providerSelect.value].base;
    appearancePrefs = {
      accent: settings.accent || 'silver', textSize: settings.textSize || 'normal', density: settings.density || 'comfortable',
      animations: settings.animations !== false, securityMode: ['ask', 'plan', 'auto'].includes(settings.securityMode) ? settings.securityMode : 'ask',
      toolCallLimit: Math.max(1, Math.min(24, Number(settings.toolCallLimit) || 18)),
    };
    memoryEnabled = settings.memoryEnabled !== false;
  } catch {
    modelInput.value = PROVIDER_INFO.openai.models[0];
  }
  try {
    const saved = JSON.parse(localStorage.getItem('roblox-ai-studio-skills') || 'null');
    if (Array.isArray(saved)) skillSelection = saved;
  } catch {}
  void loadStoredApiKey();
  applyProviderUi(false);
  updateSkillCount();
  syncTopModel();
  applyAppearancePreferences(false);
  syncSecurityModeUi();
}

function currentMemoryKey() {
  const studio = studioSessions[0];
  return studio?.placeId ? `place:${studio.placeId}` : `game:${studio?.name || 'Roblox Studio'}`;
}

function loadMemoryNotes() {
  try {
    const saved = JSON.parse(localStorage.getItem('afes-memory-notes') || '{}');
    memoryNotes = { global: String(saved.global || ''), byGame: saved.byGame && typeof saved.byGame === 'object' ? saved.byGame : {} };
  } catch { memoryNotes = { global: '', byGame: {} }; }
  renderMemoryEditors();
}

function renderMemoryEditors() {
  const globalInput = $('#memory-global-note');
  const gameInput = $('#memory-game-note');
  if (!globalInput || !gameInput) return;
  const key = currentMemoryKey();
  const studio = studioSessions[0];
  $('#memory-current-game').textContent = studio?.name || 'Belum ada place terhubung';
  $('#memory-current-detail').textContent = studio?.placeId ? `Catatan tersimpan untuk place ${studio.placeId}.` : 'Simpan catatan proyek saat Studio tersambung; sementara ini catatan mengikuti nama sesi.';
  if (document.activeElement !== globalInput) globalInput.value = memoryNotes.global || '';
  if (document.activeElement !== gameInput) gameInput.value = String(memoryNotes.byGame[key] || '');
  $('#memory-enabled').checked = memoryEnabled;
}

function saveMemoryNotes() {
  memoryEnabled = $('#memory-enabled').checked;
  memoryNotes.global = $('#memory-global-note').value.trim().slice(0, 6000);
  memoryNotes.byGame[currentMemoryKey()] = $('#memory-game-note').value.trim().slice(0, 6000);
  localStorage.setItem('afes-memory-notes', JSON.stringify(memoryNotes));
  savePreferences();
  showToast('Memori AFES tersimpan di perangkat ini.');
  renderSettingsState();
}

function memoryContextForChat() {
  if (!memoryEnabled) return '';
  const projectNote = memoryNotes.byGame[currentMemoryKey()] || '';
  return [memoryNotes.global && `CATATAN GLOBAL\n${memoryNotes.global}`, projectNote && `CATATAN PLACE\n${projectNote}`].filter(Boolean).join('\n\n').slice(0, 12000);
}

function setSecurityMode(mode) {
  if (!['ask', 'plan', 'auto'].includes(mode)) return;
  appearancePrefs.securityMode = mode;
  $('#use-mcp').checked = mode === 'auto' && mcpStatus.connected;
  syncSecurityModeUi();
  savePreferences();
}

function setToolCallLimit(value) {
  const limit = Number(value);
  if (![6, 12, 18, 24].includes(limit)) return;
  appearancePrefs.toolCallLimit = limit;
  $$('[data-tool-limit]').forEach(button => button.classList.toggle('is-selected', Number(button.dataset.toolLimit) === limit));
  savePreferences();
}

function webKeyStorageGet(provider) {
  try { return localStorage.getItem(KEY_STORE_PREFIX + provider) || ''; } catch { return ''; }
}

function webKeyStorageSet(provider, key) {
  try {
    if (key) localStorage.setItem(KEY_STORE_PREFIX + provider, key);
    else localStorage.removeItem(KEY_STORE_PREFIX + provider);
  } catch {}
}

async function loadStoredApiKey() {
  const provider = providerSelect.value;
  if (!PROVIDER_INFO[provider]?.key || isOpencodeProvider(provider)) { apiKeyInput.value = ''; syncKeyHint(); return; }
  if (desktopBridge) {
    try {
      const credential = await desktopBridge.getProviderCredential(provider);
      apiKeyInput.value = credential?.key || '';
    } catch {
      apiKeyInput.value = '';
    }
  } else {
    apiKeyInput.value = webKeyStorageGet(provider);
  }
  syncKeyHint();
}

async function persistApiKey(showResult = false) {
  const provider = providerSelect.value;
  const needsKey = Boolean(PROVIDER_INFO[provider]?.key) && !isOpencodeProvider(provider);
  const key = isOpencodeProvider(provider) ? '' : apiKeyInput.value.trim();
  if (desktopBridge) {
    if (!needsKey) return;
    try {
      await desktopBridge.saveProviderCredential(provider, key);
      if (showResult) showToast(key ? 'API key tersimpan terenkripsi di perangkat ini.' : 'API key tersimpan dihapus.');
    } catch (error) {
      if (showResult) showToast(`API key tidak tersimpan: ${error.message}`);
    }
  } else {
    if (!needsKey) { webKeyStorageSet(provider, ''); return; }
    webKeyStorageSet(provider, key);
    if (showResult) showToast(key ? 'API key tersimpan di browser ini.' : 'API key tersimpan dihapus.');
  }
  syncKeyHint();
}

function syncKeyHint() {
  const hint = $('#key-storage-hint');
  if (!hint) return;
  const provider = providerSelect.value;
  if (!PROVIDER_INFO[provider]?.key) { hint.textContent = ''; return; }
  hint.textContent = apiKeyInput.value.trim()
    ? (desktopBridge ? 'Tersimpan terenkripsi di perangkat ini.' : 'Tersimpan di browser ini.')
    : '';
}

function renderModelOptions(provider) {
  const info = PROVIDER_INFO[provider];
  const fetched = modelCache[provider] || [];
  const merged = [...new Set([...fetched, ...(info?.models || [])])];
  $('#model-options').innerHTML = merged.map(model => `<option value="${escapeHtml(model)}"></option>`).join('');
}

async function loadModels(showResult = false) {
  const provider = providerSelect.value;
  const info = PROVIDER_INFO[provider];
  if (!info) return;
  const key = apiKeyInput.value.trim();
  if (info.key && !key) {
    showToast(`Masukkan API key ${info.label} untuk memuat daftar model.`);
    return;
  }
  const button = $('#model-refresh');
  button.disabled = true;
  button.textContent = 'Memuat…';
  try {
    const data = await api('/api/models', { method: 'POST', body: JSON.stringify({ provider, key, baseUrl: baseUrlInput.value.trim() }) });
    const list = Array.isArray(data.models) ? data.models.map(item => String(item).trim()).filter(Boolean) : [];
    if (!list.length) throw new Error('Provider tidak mengembalikan daftar model.');
    modelCache[provider] = list;
    renderModelOptions(provider);
    const current = modelInput.value.trim();
    if (!current || (info.models.includes(current) && !list.includes(current))) {
      modelInput.value = list[0];
      syncTopModel();
      savePreferences();
    }
    if (showResult) showToast(`${list.length} model ${info.label} dimuat.`);
    $('#provider-hint').textContent = list.length
      ? `${info.hint} Daftar asli (${list.length} model) sudah dimuat.`
      : info.hint;
  } catch (error) {
    if (showResult) showToast(`Gagal memuat daftar model: ${error.message}`);
  } finally {
    button.disabled = false;
    button.textContent = 'Muat daftar model';
  }
}

const OPENCODE_INFO = { label: 'opencode + 9router', base: 'http://127.0.0.1:4331', key: false, models: ['AFES-STUDIO'], hint: 'opencode serve dan 9router dipakai secara lokal. Prompt dikirim ke opencode server (http://127.0.0.1:4331), lalu ke model AFES-STUDIO di 9router. Tidak perlu API key.' };

const OPENCODE_PROVIDER_ID = 'opencode';

function isOpencodeProvider(provider) {
  return String(provider) === OPENCODE_PROVIDER_ID;
}

function applyProviderUi(resetModel = true) {
  const provider = providerSelect.value;
  const info = PROVIDER_INFO[provider] || OPENCODE_INFO;
  if (isOpencodeProvider(provider)) {
    if (resetModel || !modelInput.value.trim()) modelInput.value = info.models[0];
    $('#model-options').innerHTML = '';
    apiKeyInput.value = '';
    $('#base-url-wrap').classList.add('hidden');
    $('#ollama-check').classList.add('hidden');
    $('#model-refresh').classList.add('hidden');
    apiKeyInput.closest('.key-input-wrap').classList.add('hidden');
    (apiKeyInput.closest('.key-input-wrap').previousElementSibling)?.classList.add('hidden');
    $('#key-storage-hint').textContent = '';
    $('#provider-hint').textContent = info.hint;
    apiKeyInput.autocomplete = 'off';
    syncTopModel();
    return;
  }
  if (resetModel || !modelInput.value.trim()) modelInput.value = info.models[0];
  $('#base-url-wrap').classList.toggle('hidden', provider !== 'custom');
  if (provider !== 'custom') baseUrlInput.value = info.base;
  renderModelOptions(provider);
  apiKeyInput.placeholder = info.key ? `API key ${info.label}` : (provider === 'ollama' ? 'Kosongkan untuk Ollama lokal' : 'Opsional');
  const keyWrap = apiKeyInput.closest('.key-input-wrap');
  const keyLabel = keyWrap?.previousElementSibling;
  const localOllama = provider === 'ollama';
  keyWrap?.classList.toggle('hidden', localOllama);
  keyLabel?.classList.toggle('hidden', localOllama);
  $('#key-storage-hint').textContent = '';
  $('#provider-hint').textContent = info.hint;
  $('#ollama-check').classList.toggle('hidden', provider !== 'ollama');
  $('#model-refresh').classList.toggle('hidden', provider === 'ollama');
  apiKeyInput.autocomplete = 'off';
  syncTopModel();
  if (provider === 'ollama') void refreshOllamaStatus();
}

function ollamaModelIsAvailable(model) {
  const requested = String(model || '').trim();
  if (!requested) return false;
  return ollamaStatus.models.some(item => item.name === requested || (!requested.includes(':') && item.name === `${requested}:latest`));
}

async function refreshOllamaStatus(showResult = false) {
  if (providerSelect.value !== 'ollama') return;
  const checkButton = $('#ollama-check');
  checkButton.disabled = true;
  checkButton.textContent = 'Memeriksa…';
  try {
    ollamaStatus = await api('/api/ollama/status');
    if (showResult) {
      const ready = ollamaStatus.available && ollamaModelIsAvailable(modelInput.value);
      showToast(ready
        ? `Ollama siap: ${modelInput.value.trim()}.`
        : ollamaStatus.available
          ? `Ollama aktif. Model belum ada; jalankan ollama pull ${modelInput.value.trim() || 'qwen3:4b'}.`
          : 'Ollama belum berjalan. Buka aplikasi Ollama lalu periksa kembali.');
    }
  } catch (error) {
    ollamaStatus = { checked: true, available: false, models: [], error: error.message };
    if (showResult) showToast(`Pemeriksaan Ollama gagal: ${error.message}`);
  } finally {
    checkButton.disabled = false;
    checkButton.textContent = 'Cek Ollama';
    if (!$('#settings-modal').classList.contains('hidden')) renderSettingsState();
    if (providerSelect.value === 'ollama') {
      $('#provider-hint').textContent = ollamaStatus.available
        ? ollamaModelIsAvailable(modelInput.value)
          ? `Ollama aktif di komputer ini. Model ${modelInput.value.trim()} siap dipakai tanpa API key.`
          : `Ollama aktif, tetapi model belum tersedia. Jalankan: ollama pull ${modelInput.value.trim() || 'qwen3:4b'}`
        : 'Ollama belum merespons di 127.0.0.1:11434. Buka Ollama lalu tekan Cek Ollama.';
    }
  }
}

function syncTopModel() {
  const provider = PROVIDER_INFO[providerSelect.value] || PROVIDER_INFO.openai;
  const name = `${provider.label} · ${modelInput.value.trim() || provider.models[0]}`;
  $('#top-model-text').textContent = name;
  $('#composer-model-text').textContent = name;
}

function setMcpUi() {
  const online = mcpStatus.connected;
  const connecting = mcpStatus.connecting;
  const state = online ? 'online' : (connecting ? 'connecting' : 'offline');
  for (const id of ['mcp-orb', 'top-orb', 'studio-orb', 'settings-orb', 'panel-status-orb', 'nav-dot']) {
    const el = $(`#${id}`);
    if (el) el.className = `status-orb ${state}`;
  }
  $('#mcp-mini-title').textContent = online ? 'Roblox Studio terhubung' : (connecting ? 'Menghubungkan…' : 'Studio belum terhubung');
  $('#mcp-mini-sub').textContent = online ? `${mcpStatus.toolCount} tool MCP tersedia` : 'Koneksi MCP lokal';
  $('#top-connect-text').textContent = online ? 'Studio tersambung' : (connecting ? 'Menghubungkan…' : 'Belum terhubung');
  $('#studio-connection-title').textContent = online ? 'Terhubung ke Roblox Studio' : (connecting ? 'Sedang menghubungkan…' : 'Belum terhubung');
  $('#studio-status-badge').innerHTML = `<i class="status-orb ${state}"></i> ${online ? 'Terhubung' : connecting ? 'Menghubungkan' : 'Terputus'}`;
  $('#settings-connection-title').textContent = online ? 'Roblox Studio terhubung' : (connecting ? 'Sedang menghubungkan…' : 'Terputus');
  $('#settings-connection-detail').textContent = online ? `${mcpStatus.toolCount} tool dimuat dari Studio.` : 'Belum ada tool Roblox yang dimuat.';
  $('#studio-connect').innerHTML = online ? '<span>↗</span> Putuskan Roblox Studio' : (connecting ? '<span>◌</span> Menghubungkan…' : '<span>↗</span> Hubungkan Roblox Studio');
  $('#studio-connect').disabled = connecting;
  $('#settings-connect').textContent = online ? 'Putuskan' : (connecting ? 'Memuat…' : 'Hubungkan');
  $('#settings-connect').disabled = connecting;
  syncSecurityModeUi();
  $('#panel-status-text').textContent = online ? 'Studio tersambung' : (connecting ? 'Menghubungkan…' : 'Studio terputus');
  $('#panel-tool-count').textContent = `${mcpStatus.toolCount || 0} tool`;
  $('#welcome-status').textContent = online ? `Agent AFES tersambung ke ${studioSessions[0]?.name || 'Roblox Studio'} dan siap membantu game Anda.` : 'Agent AFES siap bantu membangun game Roblox Anda.';
  renderTools();
  renderStudioSidePanel();
  if (!$('#settings-modal').classList.contains('hidden')) renderSettingsState();
}

function renderTools() {
  $('#tool-total').textContent = `${mcpStatus.toolCount || 0} tool`;
  const grid = $('#mcp-tools-grid');
  const list = $('#settings-tool-list');
  if (!mcpStatus.connected || !mcpStatus.tools?.length) {
    grid.innerHTML = '<div class="tools-empty"><span>◈</span><strong>Tool akan muncul setelah Studio terhubung</strong><small>Setiap koneksi memuat tool terbaru yang disediakan Roblox Studio.</small></div>';
    list.innerHTML = '<div class="no-tools">Daftar tool muncul sesudah terhubung.</div>';
    return;
  }
  grid.innerHTML = mcpStatus.tools.map(tool => `<article class="mcp-tool-card"><strong>${escapeHtml(tool.name)}</strong><p>${escapeHtml(tool.description || 'Tool Roblox Studio MCP')}</p></article>`).join('');
  list.innerHTML = mcpStatus.tools.map(tool => `<div class="settings-tool-row"><strong>${escapeHtml(tool.name)}</strong><small>${escapeHtml(tool.description || 'Tool Roblox Studio MCP')}</small></div>`).join('');
}

function renderStudioSidePanel() {
  const online = Boolean(mcpStatus.connected);
  $$('.studio-status-strip [data-console-filter]').forEach(button => {
    const selected = button.dataset.consoleFilter === consoleFilter;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-selected', String(selected));
  });
  $('#studio-place-name').textContent = online ? (studioSessions[0]?.name || 'Roblox Studio tersambung') : 'Studio belum terhubung';
  $('#studio-place-meta').textContent = online ? `${studioSessions.length || 1} sesi aktif · ${mcpStatus.toolCount || 0} tool` : 'Aktifkan koneksi MCP';
  const content = $('#studio-tree');
  if (!online) {
    content.innerHTML = '<div class="tree-empty"><span>◈</span><strong>Belum terhubung</strong><p>Hubungkan Roblox Studio untuk memuat Explorer, Console, dan status game di sini.</p><button id="side-connect">Hubungkan Studio <span>↗</span></button></div>';
    $('#console-error-count').textContent = '0';
    $('#console-warning-count').textContent = '0';
    $('#console-output-count').textContent = '0';
    return;
  }
  if (studioTab === 'explorer') {
    const sessionsHtml = studioSessions.length
      ? studioSessions.map((studio, index) => `<div class="studio-session-row"><span class="tree-caret">${index === 0 ? '▾' : '›'}</span><span class="tree-studio-icon">▣</span><div><strong>${escapeHtml(studio.name || `Studio ${index + 1}`)}</strong><small>${escapeHtml(studio.mode || 'Edit')}${studio.placeId ? ` · Place ${escapeHtml(studio.placeId)}` : ''}</small></div><span class="tree-live-dot"></span></div>`).join('')
      : '<div class="studio-session-row"><span class="tree-caret">▾</span><span class="tree-studio-icon">▣</span><div><strong>Roblox Studio</strong><small>MCP aktif · menunggu sesi</small></div><span class="tree-live-dot"></span></div>';
    content.innerHTML = `<div class="tree-section-label">SESI TERHUBUNG <span>${studioSessions.length}</span></div>${sessionsHtml}<div class="tree-context-note"><span>✧</span><p>Minta AFES membaca struktur game atau Explorer. Perubahan Studio muncul melalui tool MCP.</p></div><button class="tree-action" data-view="studio">Lihat semua tool MCP <span>↗</span></button>`;
    $('#console-error-count').textContent = '0';
    $('#console-warning-count').textContent = '0';
    $('#console-output-count').textContent = String(studioSessions.length);
  } else if (studioTab === 'console') {
    const events = (selectedSession()?.messages || []).flatMap(message => message.events || []).slice(-12).reverse();
    const failures = events.filter(event => !event.ok).length;
    const warnings = events.filter(event => event.warning).length;
    $('#console-error-count').textContent = String(failures);
    $('#console-warning-count').textContent = String(warnings);
    $('#console-output-count').textContent = String(events.length);
    const filteredEvents = events.filter(event => consoleFilter === 'all' || (consoleFilter === 'error' ? !event.ok : Boolean(event.warning)));
    content.innerHTML = filteredEvents.length ? filteredEvents.map(event => `<div class="console-row ${event.ok ? (event.warning ? 'console-warning' : '') : 'console-error'}"><span class="console-time">${event.warning ? 'WARNING' : event.ok ? 'INFO' : 'ERROR'}</span><span class="console-message"><strong>${escapeHtml(event.name)}</strong><small>${escapeHtml(event.summary || 'Tool selesai')}</small></span></div>`).join('') : '<div class="console-empty"><span>▤</span><strong>' + (events.length ? 'Tidak ada hasil pada filter ini' : 'Belum ada aktivitas tool') + '</strong><p>' + (events.length ? 'Pilih filter lain untuk melihat aktivitas MCP.' : 'Output panggilan MCP AFES muncul setelah AI menggunakan tool.') + '</p></div>';
  } else {
    const uiTools = (mcpStatus.tools || []).filter(tool => /ui|input|device|screen|gui/i.test(`${tool.name} ${tool.description || ''}`));
    $('#console-error-count').textContent = '0';
    $('#console-warning-count').textContent = '0';
    $('#console-output-count').textContent = String(uiTools.length);
    content.innerHTML = `<div class="ui-style-head"><span class="ui-style-glyph">✧</span><div><strong>Gaya UI AFES</strong><small>Silver · Black · Sparkle</small></div></div><div class="ui-style-swatches"><i></i><i></i><i></i><i></i></div><div class="tree-section-label">TOOL TERKAIT UI <span>${uiTools.length}</span></div>${uiTools.length ? uiTools.map(tool => `<div class="side-tool-row"><span>▣</span><strong>${escapeHtml(tool.name)}</strong></div>`).join('') : '<div class="console-empty small-empty"><p>Belum ada tool UI khusus yang diumumkan server MCP.</p></div>'}<div class="tree-context-note"><span>✧</span><p>AFES memakai 51 skill Roblox untuk membantu merancang UI responsif dan mudah dibaca.</p></div>`;
  }
}

async function refreshMcpStatus() {
  try { mcpStatus = await api('/api/mcp/status'); }
  catch { mcpStatus = { connected: false, connecting: false, tools: [], toolCount: 0 }; }
  await refreshStudioSnapshot();
  setMcpUi();
}

async function refreshStudioSnapshot() {
  if (!mcpStatus.connected) {
    studioSessions = [];
    return;
  }
  try {
    const snapshot = await api('/api/mcp/studios');
    studioSessions = Array.isArray(snapshot.studios) ? snapshot.studios : [];
  } catch {
    studioSessions = [];
  }
}

async function toggleMcp() {
  if (mcpStatus.connecting) return;
  const wasConnected = mcpStatus.connected;
  mcpStatus.connecting = !wasConnected;
  setMcpUi();
  try {
    mcpStatus = wasConnected ? await api('/api/mcp/disconnect', { method: 'POST', body: '{}' }) : await api('/api/mcp/connect', { method: 'POST', body: '{}' });
    showToast(wasConnected ? 'Koneksi Studio diputus.' : `${mcpStatus.toolCount} tool Roblox siap dipakai.`);
  } catch (error) {
    mcpStatus = { connected: false, connecting: false, tools: [], toolCount: 0 };
    studioSessions = [];
    showToast(error.message || 'Tidak dapat menghubungkan Roblox Studio.');
  }
  await refreshStudioSnapshot();
  setMcpUi();
}

function goToView(name) {
  $$('.view').forEach(view => view.classList.remove('active'));
  $(`#${name}-view`).classList.add('active');
  $$('[data-view]').forEach(item => item.classList.toggle('active', item.dataset.view === name));
  $('#app-shell').classList.toggle('panel-collapsed', name !== 'chat');
  $('#topbar-title').textContent = name === 'chat' ? (selectedSession()?.title || 'Percakapan baru') : name === 'skills' ? '51 Skill Roblox' : 'Koneksi Studio';
  $('#sidebar').classList.remove('open');
  if (name === 'chat') setTimeout(() => $('#prompt-input').focus(), 80);
}

function selectedSession() { return sessions.find(item => item.id === activeSessionId); }

async function loadSessions() {
  try { sessions = await api('/api/sessions'); }
  catch { sessions = []; showToast('Riwayat lokal belum dapat dibaca.'); }
  renderSessionList();
  if (activeSessionId && !sessions.some(item => item.id === activeSessionId)) activeSessionId = null;
  const selected = selectedSession();
  renderMessages(selected?.messages || []);
}

async function loadTrash() {
  try { trashSessions = await api('/api/trash'); }
  catch (error) { trashSessions = []; showToast(`Sampah belum dapat dibaca: ${error.message}`); }
  renderTrash();
}

function renderTrash() {
  const list = $('#settings-trash-list');
  if (!list) return;
  $('#settings-trash-count').textContent = String(trashSessions.length);
  if (!trashSessions.length) {
    list.innerHTML = '<div class="trash-empty"><span>♲</span><strong>Sampah kosong</strong><p>Percakapan yang dihapus akan tersedia di sini selama 30 hari.</p></div>';
    $('#trash-empty-button').disabled = true;
    return;
  }
  $('#trash-empty-button').disabled = false;
  list.innerHTML = trashSessions.map(session => {
    const deletedAt = Date.parse(session.deletedAt || '');
    const remaining = Number.isFinite(deletedAt) ? Math.max(0, 30 - Math.floor((Date.now() - deletedAt) / 86400000)) : 30;
    const count = Array.isArray(session.messages) ? session.messages.length : 0;
    return `<article class="trash-row"><div class="trash-row-icon">▤</div><div class="trash-row-copy"><strong>${escapeHtml(session.title || 'Percakapan tanpa judul')}</strong><small>${count} pesan · ${remaining} hari tersisa</small></div><button class="outline-button trash-restore" data-trash-restore="${escapeHtml(session.id)}">Pulihkan</button><button class="trash-purge" data-trash-purge="${escapeHtml(session.id)}" title="Hapus permanen" aria-label="Hapus permanen">×</button></article>`;
  }).join('');
}

async function restoreSession(id) {
  try {
    await api(`/api/trash/${id}/restore`, { method: 'POST', body: '{}' });
    await Promise.all([loadSessions(), loadTrash()]);
    showToast('Percakapan dipulihkan ke riwayat.');
  } catch (error) { showToast(error.message); }
}

async function purgeSession(id) {
  const session = trashSessions.find(item => item.id === id);
  if (!session || !window.confirm(`Hapus permanen “${session.title || 'Percakapan'}”?`)) return;
  try {
    await api(`/api/trash/${id}`, { method: 'DELETE' });
    trashSessions = trashSessions.filter(item => item.id !== id);
    renderTrash();
    showToast('Percakapan dihapus permanen.');
  } catch (error) { showToast(error.message); }
}

async function emptyTrash() {
  if (!trashSessions.length || !window.confirm(`Hapus permanen ${trashSessions.length} percakapan dari Sampah?`)) return;
  try {
    await api('/api/trash', { method: 'DELETE' });
    trashSessions = [];
    renderTrash();
    showToast('Sampah dikosongkan.');
  } catch (error) { showToast(error.message); }
}

function renderSessionList() {
  const list = $('#session-list');
  $('#memory-count').textContent = `${sessions.length} percakapan`;
  if (!sessions.length) {
    list.innerHTML = '<div class="session-empty">Percakapan Anda akan<br>tersimpan di perangkat ini.</div>';
    return;
  }
  const query = ($('#conversation-search')?.value || '').trim().toLowerCase();
  const filtered = sessions.filter(session => String(session.title || '').toLowerCase().includes(query));
  list.innerHTML = filtered.length ? filtered.map(session => `<div class="session-entry ${session.id === activeSessionId ? 'selected' : ''}" data-session="${escapeHtml(session.id)}"><span class="entry-icon">✧</span><span class="entry-title">${escapeHtml(session.title || 'Percakapan baru')}</span><button class="session-delete" data-delete-session="${escapeHtml(session.id)}" title="Hapus percakapan" aria-label="Hapus percakapan">×</button></div>`).join('') : '<div class="session-empty">Percakapan tidak ditemukan.</div>';
  if ($('#chat-view').classList.contains('active')) $('#topbar-title').textContent = selectedSession()?.title || 'Percakapan baru';
}

async function createSession() {
  try {
    const session = await api('/api/sessions', { method: 'POST', body: JSON.stringify({ title: 'Percakapan baru' }) });
    sessions.unshift(session);
    activeSessionId = session.id;
    renderSessionList();
    renderMessages([]);
    goToView('chat');
    $('#prompt-input').value = '';
    $('#prompt-input').focus();
  } catch (error) { showToast(error.message); }
}

async function persistActiveSession() {
  const session = selectedSession();
  if (!session) return;
  const payload = { title: session.title, messages: session.messages };
  try {
    const updated = await api(`/api/sessions/${session.id}`, { method: 'PUT', body: JSON.stringify(payload) });
    Object.assign(session, updated);
    renderSessionList();
  } catch (error) { showToast(`Riwayat belum tersimpan: ${error.message}`); }
}

function renderMessages(messages = []) {
  const list = $('#message-list');
  list.innerHTML = '';
  const hasMessages = messages.length > 0;
  $('#welcome-wrap').classList.toggle('hidden', hasMessages);
  for (const message of messages) list.appendChild(createMessageElement(message));
  bindCodeCopy();
  renderStudioSidePanel();
  scrollChatToBottom();
}

function createMessageElement(message) {
  const role = message.role === 'user' ? 'user' : 'assistant';
  const row = document.createElement('article');
  row.className = `message-item ${role}`;
  const avatar = role === 'assistant' ? '✦' : 'A';
  const roleName = role === 'assistant' ? 'ROBLOX AI' : 'ANDA';
  const body = role === 'user' ? escapeHtml(message.content || '').replace(/\n/g, '<br>') : formatAssistantText(message.content || '');
  row.innerHTML = `<div class="message-avatar">${avatar}</div><div class="message-body"><div class="message-role">${roleName}</div><div class="message-content">${body}</div>${message.error ? `<div class="message-error">${escapeHtml(message.error)}</div>` : ''}${message.events?.length ? `<div class="tool-events">${message.events.map(event => `<span class="tool-event ${event.ok ? '' : 'fail'}" title="${escapeHtml(event.summary || '')}">◈ <span>${escapeHtml(event.name)}</span>${event.ok ? '✓' : '!'}</span>`).join('')}</div>` : ''}</div>`;
  return row;
}

function bindCodeCopy() {
  $$('.copy-code', $('#message-list')).forEach(button => {
    button.onclick = async () => {
      const code = $('code', button.parentElement)?.textContent || '';
      try { await navigator.clipboard.writeText(code); button.textContent = 'Tersalin'; setTimeout(() => { button.textContent = 'Salin'; }, 1200); }
      catch { showToast('Clipboard tidak tersedia di browser ini.'); }
    };
  });
}

function scrollChatToBottom() {
  const scroller = $('#chat-scroll');
  requestAnimationFrame(() => { scroller.scrollTop = scroller.scrollHeight; });
}

function setBusy(value, label = 'AI sedang berpikir') {
  chatBusy = value;
  $('#send-button').disabled = value;
  $('#prompt-input').disabled = value;
  $('#typing-text').textContent = label;
  $('#typing-row').classList.toggle('hidden', !value);
  if (value) scrollChatToBottom();
}

function currentHistory(messages) {
  return messages.filter(item => ['user', 'assistant'].includes(item.role) && item.content && !item.error).map(item => ({ role: item.role, content: item.content }));
}

function makeTitle(prompt) {
  const firstLine = prompt.trim().split(/\n/)[0].replace(/\s+/g, ' ');
  return firstLine.length > 46 ? `${firstLine.slice(0, 43)}…` : (firstLine || 'Percakapan baru');
}

async function sendMessage() {
  if (chatBusy) return;
  const prompt = $('#prompt-input').value.trim();
  if (!prompt) return;
  if (!modelInput.value.trim()) { openSettings('agent'); showToast('Pilih ID model terlebih dahulu.'); return; }
  const provider = providerSelect.value;
  const settings = { provider, model: modelInput.value.trim(), key: apiKeyInput.value, baseUrl: baseUrlInput.value.trim() };
  savePreferences();
  if (!selectedSession()) {
    try {
      const session = await api('/api/sessions', { method: 'POST', body: JSON.stringify({ title: makeTitle(prompt) }) });
      sessions.unshift(session); activeSessionId = session.id;
    } catch (error) { showToast(error.message); return; }
  }
  const session = selectedSession();
  const oldHistory = currentHistory(session.messages || []);
  const allowMcp = Boolean(mcpStatus.connected && (appearancePrefs.securityMode === 'auto' || (appearancePrefs.securityMode === 'ask' && $('#use-mcp').checked)));
  if (isOpencodeProvider(provider)) {
    session.messages.push({ role: 'user', content: prompt, at: new Date().toISOString() });
    renderMessages(session.messages);
    setBusy(true, 'opencode sedang bekerja…');
    await persistActiveSession();
    try {
      const result = await api('/api/chat', {
        method: 'POST',
        body: JSON.stringify({ ...settings, prompt, history: oldHistory, memory: memoryContextForChat(), toolCallLimit: 6, directory: studioSessions[0]?.directory || process.cwd?.() }),
      });
      session.messages.push({ role: 'assistant', content: result.answer || '(opencode mengembalikan jawaban kosong.)', events: result.events || [], at: new Date().toISOString() });
    } catch (error) {
      session.messages.push({ role: 'assistant', content: '', error: error.message || 'Terjadi kesalahan saat memanggil opencode.', at: new Date().toISOString() });
    }
    setBusy(false);
    renderMessages(session.messages);
    await persistActiveSession();
    return;
  }
  const userMessage = { role: 'user', content: prompt, at: new Date().toISOString() };
  session.messages = [...(session.messages || []), userMessage];
  if (session.messages.filter(item => item.role === 'user').length === 1) session.title = makeTitle(prompt);
  $('#prompt-input').value = '';
  resizePrompt();
  renderMessages(session.messages);
  renderSessionList();
  setBusy(true, allowMcp ? 'AI bekerja dengan Roblox Studio' : appearancePrefs.securityMode === 'plan' ? 'AI menyusun rencana' : 'AI sedang berpikir');
  await persistActiveSession();
  try {
    const result = await api('/api/chat', {
      method: 'POST',
      body: JSON.stringify({
        ...settings,
        prompt,
        history: oldHistory,
        skillIds: skillSelection,
        useMcp: allowMcp,
        permissionMode: appearancePrefs.securityMode,
        toolCallLimit: appearancePrefs.toolCallLimit,
        memory: memoryContextForChat(),
      }),
    });
    session.messages.push({ role: 'assistant', content: result.answer || '(Model mengembalikan jawaban kosong.)', events: result.events || [], at: new Date().toISOString() });
  } catch (error) {
    session.messages.push({ role: 'assistant', content: '', error: error.message || 'Terjadi kesalahan saat menghubungi model.', at: new Date().toISOString() });
  }
  setBusy(false);
  if (appearancePrefs.securityMode === 'ask') $('#use-mcp').checked = false;
  renderMessages(session.messages);
  await persistActiveSession();
}

function resizePrompt() {
  const input = $('#prompt-input');
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 170)}px`;
}

function renderSkillFilters() {
  const categories = ['Semua', ...new Set(skillCatalog.map(skill => skill.category))];
  $('#category-filter').innerHTML = categories.map(category => `<button class="filter-chip ${category === categorySelection ? 'active' : ''}" data-category="${escapeHtml(category)}">${escapeHtml(category)}</button>`).join('');
}

function renderSkillsGrid() {
  const query = ($('#skill-search').value || '').trim().toLowerCase();
  const filtered = skillCatalog.filter(skill => (categorySelection === 'Semua' || skill.category === categorySelection) && `${skill.name} ${skill.description} ${skill.category}`.toLowerCase().includes(query));
  const grid = $('#skills-grid');
  if (!filtered.length) { grid.innerHTML = '<div class="skill-result-empty">Tidak ada skill yang cocok dengan pencarian ini.</div>'; return; }
  grid.innerHTML = filtered.map(skill => `<article class="skill-card ${skillSelection.includes(skill.id) ? 'selected' : ''}" data-skill="${escapeHtml(skill.id)}"><div class="skill-category">${escapeHtml(skill.category)}</div><strong>${escapeHtml(skill.name)}</strong><p>${escapeHtml(skill.description)}</p></article>`).join('');
}

function renderSkillModal() {
  const query = ($('#modal-skill-search').value || '').trim().toLowerCase();
  const filtered = skillCatalog.filter(skill => `${skill.name} ${skill.description} ${skill.category}`.toLowerCase().includes(query));
  $('#modal-skills-list').innerHTML = filtered.map(skill => `<label class="skill-check-row"><input type="checkbox" value="${escapeHtml(skill.id)}" ${draftSkillSelection.includes(skill.id) ? 'checked' : ''}><span><strong>${escapeHtml(skill.name)}</strong><small>${escapeHtml(skill.description)}</small></span><em>${escapeHtml(skill.category)}</em></label>`).join('');
  $('#skill-modal-count').textContent = `${draftSkillSelection.length} aktif`;
}

function updateSkillCount() {
  $('#selected-skill-label').textContent = `${skillSelection.length} skill aktif`;
  $('#skill-modal-count').textContent = `${draftSkillSelection.length} aktif`;
}

function loadGoogleState() {
  googleClientId = configuredGoogleClientId || localStorage.getItem('afes-google-client-id') || '';
  $('#google-client-id').value = googleClientId;
  $('#google-client-id').disabled = Boolean(configuredGoogleClientId);
  $('#google-client-save').classList.toggle('hidden', Boolean(configuredGoogleClientId));
  $('#google-setup-text').classList.toggle('hidden', Boolean(configuredGoogleClientId));
  $('#google-console-link').classList.toggle('hidden', Boolean(configuredGoogleClientId));
  $('#google-intro').textContent = cloudApiBase
    ? 'Masuk ke akun AFES menggunakan Google. Profil, sesi, dan saldo akun disimpan di layanan cloud AFES.'
    : 'Gunakan Google untuk menampilkan profil di aplikasi lokal ini. Login lokal belum menyinkronkan akun atau riwayat ke cloud.';
  $('#google-session-copy').textContent = cloudApiBase
    ? 'Akun AFES dan sesi tersimpan di cloud. Riwayat percakapan aplikasi masih tersimpan lokal di perangkat ini.'
    : 'Profil Google tersimpan lokal di perangkat ini. Sesi cloud belum dikonfigurasi.';
  try { googleUser = JSON.parse(localStorage.getItem('afes-google-user') || 'null'); }
  catch { googleUser = null; }
  if (cloudApiBase && !localStorage.getItem('afes-cloud-access-token')) googleUser = null;
  updateGoogleUi();
  updateWalletUi();
}

function updateGoogleUi() {
  const signedIn = Boolean(googleUser?.email);
  $('#google-login-label').textContent = signedIn ? (googleUser.name || googleUser.email) : 'Masuk Google';
  $('#google-login-open').classList.toggle('signed-in', signedIn);
  $('#google-signed-out').classList.toggle('hidden', signedIn);
  $('#google-signed-in').classList.toggle('hidden', !signedIn);
  if (signedIn) {
    $('#google-user-name').textContent = googleUser.name || 'Akun Google';
    $('#google-user-email').textContent = googleUser.email;
    $('#google-user-avatar').textContent = String(googleUser.name || googleUser.email).trim().charAt(0).toUpperCase() || 'G';
  }
  $('#wallet-label').textContent = walletBalance === null ? 'Saldo AFES' : `${Number(walletBalance).toLocaleString('id-ID')} kredit`;
  if (!$('#settings-modal').classList.contains('hidden')) renderSettingsState();
}

function renderWallet() {
  $('#wallet-balance').textContent = walletBalance === null ? '—' : `${Number(walletBalance).toLocaleString('id-ID')} kredit`;
  const packsHost = $('#wallet-packs');
  packsHost.innerHTML = '';
  if (walletPurchasesEnabled && googleUser && walletPacks.length) {
    packsHost.innerHTML = walletPacks.map(pack => `<button class="wallet-pack" data-wallet-price="${escapeHtml(pack.priceId)}"><span><strong>${escapeHtml(pack.name)}</strong><small>${Number(pack.credits).toLocaleString('id-ID')} kredit</small></span><b>Beli ↗</b></button>`).join('');
  }
  const status = $('#wallet-status');
  if (!cloudApiBase) status.textContent = 'Layanan cloud belum ditautkan pada build ini. Saldo dan pembayaran belum tersedia.';
  else if (!googleUser) status.textContent = 'Masuk dengan Google untuk membuka saldo AFES Anda.';
  else if (!walletPurchasesEnabled) status.textContent = 'Akun cloud tersambung. Top up dibuka setelah layanan AI AFES, harga pemakaian, dan pembayaran siap.';
  else if (!walletPacks.length) status.textContent = 'Pembayaran terhubung, tetapi belum ada paket kredit yang dipublikasikan.';
  else status.textContent = 'Pilih paket kredit. Pembayaran diproses melalui halaman aman Paddle.';
  const ledger = $('#wallet-ledger');
  if (!googleUser || !cloudApiBase || !Array.isArray(walletEntries) || !walletEntries.length) {
    ledger.innerHTML = '';
    return;
  }
  ledger.innerHTML = `<strong>Aktivitas saldo terbaru</strong>${walletEntries.slice(0, 5).map(entry => `<div class="wallet-ledger-row"><span>${escapeHtml(entry.description || entry.entry_type || 'Aktivitas')}</span><b>${Number(entry.delta_credits) > 0 ? '+' : ''}${Number(entry.delta_credits).toLocaleString('id-ID')}</b></div>`).join('')}`;
}

let walletEntries = [];

function updateWalletUi() {
  if ($('#wallet-balance')) renderWallet();
}

async function refreshCloudAccount() {
  if (!cloudApiBase || !localStorage.getItem('afes-cloud-access-token')) return;
  try {
    const [account, wallet, billing] = await Promise.all([
      cloudApi('/v1/me'), cloudApi('/v1/wallet'), cloudApi('/v1/billing/config', { auth: false }),
    ]);
    googleUser = account.user;
    localStorage.setItem('afes-google-user', JSON.stringify(googleUser));
    walletBalance = wallet.creditUnits;
    walletEntries = wallet.entries || [];
    walletPacks = billing.packs || [];
    walletPurchasesEnabled = billing.purchasesEnabled === true;
    updateGoogleUi();
  } catch {
    localStorage.removeItem('afes-cloud-access-token');
    localStorage.removeItem('afes-google-user');
    googleUser = null;
    walletBalance = null;
    walletEntries = [];
    walletPacks = [];
    walletPurchasesEnabled = false;
    updateGoogleUi();
  }
  updateWalletUi();
}

async function openWallet() {
  renderWallet();
  openModal('wallet-modal');
  if (!cloudApiBase || !googleUser) return;
  try {
    const [wallet, billing] = await Promise.all([
      cloudApi('/v1/wallet'), cloudApi('/v1/billing/config', { auth: false }),
    ]);
    walletBalance = wallet.creditUnits;
    walletEntries = wallet.entries || [];
    walletPacks = billing.packs || [];
    walletPurchasesEnabled = billing.purchasesEnabled === true;
  } catch (error) {
    $('#wallet-status').textContent = error.message;
  }
  updateWalletUi();
}

async function buyWalletPack(priceId) {
  try {
    const checkout = await cloudApi('/v1/billing/checkout', { method: 'POST', body: JSON.stringify({ priceId }) });
    window.location.assign(checkout.checkoutUrl);
  } catch (error) { showToast(error.message); }
}

function setGoogleAuthMessage(message, kind = '') {
  const status = $('#google-auth-message');
  status.textContent = message;
  status.className = `google-auth-message ${kind}`.trim();
}

function loadGoogleIdentityLibrary() {
  if (globalThis.google?.accounts?.id) return Promise.resolve();
  if (googleScriptPromise) return googleScriptPromise;
  googleScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => globalThis.google?.accounts?.id ? resolve() : reject(new Error('Google Identity Services tidak tersedia.'));
    script.onerror = () => reject(new Error('Library Google tidak dapat dimuat. Periksa koneksi internet.'));
    document.head.appendChild(script);
  });
  return googleScriptPromise;
}

async function renderGoogleSignInButton() {
  if (!googleClientId) {
    setGoogleAuthMessage('Simpan Client ID untuk memuat tombol resmi Google.');
    return;
  }
  setGoogleAuthMessage('Memuat tombol Google…');
  try {
    await loadGoogleIdentityLibrary();
    if (googleInitializedClientId && googleInitializedClientId !== googleClientId) {
      setGoogleAuthMessage('Client ID berubah. Muat ulang halaman untuk menerapkan konfigurasi baru.', 'error');
      return;
    }
    if (!googleInitializedClientId) {
      globalThis.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: handleGoogleCredentialResponse,
        auto_select: false,
        cancel_on_tap_outside: true,
      });
      googleInitializedClientId = googleClientId;
    }
    const buttonHost = $('#google-signin-button');
    buttonHost.innerHTML = '';
    globalThis.google.accounts.id.renderButton(buttonHost, {
      type: 'standard', theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill',
      logo_alignment: 'left', width: 240, locale: 'id',
    });
    setGoogleAuthMessage('Tombol login resmi Google siap.');
  } catch (error) {
    setGoogleAuthMessage(error.message || 'Tidak dapat memuat login Google.', 'error');
  }
}

function openGoogleAuth() {
  $('#google-client-id').value = googleClientId;
  updateGoogleUi();
  openModal('google-auth-modal');
  if (!googleUser && googleClientId) renderGoogleSignInButton();
}

function saveGoogleClientId() {
  if (configuredGoogleClientId) return;
  const value = $('#google-client-id').value.trim();
  if (!/^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(value)) {
    setGoogleAuthMessage('Client ID harus berformat ...apps.googleusercontent.com.', 'error');
    return;
  }
  if (googleInitializedClientId && googleInitializedClientId !== value) {
    googleClientId = value;
    localStorage.setItem('afes-google-client-id', value);
    setGoogleAuthMessage('Client ID tersimpan. Muat ulang halaman untuk menerapkan perubahan.', 'error');
    return;
  }
  googleClientId = value;
  localStorage.setItem('afes-google-client-id', value);
  setGoogleAuthMessage('Client ID tersimpan. Memuat login Google…', 'success');
  renderGoogleSignInButton();
}

async function handleGoogleCredentialResponse(response) {
  if (!response?.credential) {
    setGoogleAuthMessage('Google tidak mengirim credential login.', 'error');
    return;
  }
  setGoogleAuthMessage('Memverifikasi akun Google…');
  try {
    const result = cloudApiBase
      ? await cloudApi('/v1/auth/google', { method: 'POST', auth: false, body: JSON.stringify({ credential: response.credential }) })
      : await api('/api/auth/google', { method: 'POST', body: JSON.stringify({ credential: response.credential, clientId: googleClientId }) });
    const account = result.user;
    googleUser = { id: account.id, email: account.email, name: account.name || account.display_name || account.email, picture: account.picture || account.picture_url || '' };
    if (result.accessToken) localStorage.setItem('afes-cloud-access-token', result.accessToken);
    localStorage.setItem('afes-google-user', JSON.stringify(googleUser));
    updateGoogleUi();
    closeModal('google-auth-modal');
    showToast(`Masuk sebagai ${googleUser.name || googleUser.email}`);
    if (cloudApiBase) await refreshCloudAccount();
  } catch (error) {
    setGoogleAuthMessage(error.message || 'Login Google gagal diverifikasi.', 'error');
  }
}

function logoutGoogle() {
  if (globalThis.google?.accounts?.id) globalThis.google.accounts.id.disableAutoSelect();
  if (cloudApiBase && localStorage.getItem('afes-cloud-access-token')) {
    cloudApi('/v1/auth/logout', { method: 'POST' }).catch(() => {});
  }
  localStorage.removeItem('afes-cloud-access-token');
  googleUser = null;
  walletBalance = null;
  walletEntries = [];
  walletPacks = [];
  walletPurchasesEnabled = false;
  localStorage.removeItem('afes-google-user');
  updateGoogleUi();
  updateWalletUi();
  showToast('Anda keluar dari akun Google di AFES STUDIO.');
}

function openModal(id) {
  $(`#${id}`).classList.remove('hidden');
  if (id === 'settings-modal') setSettingsPage('prep');
}
function closeModal(id) { $(`#${id}`).classList.add('hidden'); }

function exportSession() {
  const session = selectedSession();
  if (!session) { showToast('Pilih percakapan yang ingin disimpan terlebih dahulu.'); return; }
  const blob = new Blob([JSON.stringify(session, null, 2)], { type: 'application/json' });
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = `${(session.title || 'roblox-session').replace(/[^a-z0-9-_]+/gi, '-').slice(0, 60)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
  showToast('Salinan JSON percakapan diunduh.');
}

async function deleteSession(id) {
  const removed = sessions.find(session => session.id === id);
  if (!removed) return;
  try {
    await api(`/api/sessions/${id}`, { method: 'DELETE' });
    trashSessions = [{ ...removed, deletedAt: new Date().toISOString() }, ...trashSessions.filter(item => item.id !== id)];
    sessions = sessions.filter(session => session.id !== id);
    if (activeSessionId === id) {
      activeSessionId = sessions[0]?.id || null;
      renderMessages(selectedSession()?.messages || []);
    }
    renderSessionList();
    renderTrash();
    showToast('Percakapan dipindahkan ke Sampah selama 30 hari.');
  } catch (error) { showToast(error.message); }
}

async function clearStudioOutput() {
  const session = selectedSession();
  if (!session) { showToast('Belum ada output MCP untuk dihapus.'); return; }
  let removed = 0;
  session.messages = (session.messages || []).map(message => {
    const count = Array.isArray(message.events) ? message.events.length : 0;
    if (!count) return message;
    removed += count;
    const { events, ...conversationMessage } = message;
    return conversationMessage;
  });
  if (!removed) { showToast('Output MCP percakapan ini sudah kosong.'); return; }
  await persistActiveSession();
  renderStudioSidePanel();
  showToast(`${removed} catatan output MCP dihapus dari percakapan ini.`);
}

function setupEvents() {
  $('#new-chat').addEventListener('click', createSession);
  $('#history-refresh').addEventListener('click', loadSessions);
  $('#session-list').addEventListener('click', event => {
    const removeButton = event.target.closest('[data-delete-session]');
    if (removeButton) { event.stopPropagation(); deleteSession(removeButton.dataset.deleteSession); return; }
    const entry = event.target.closest('[data-session]');
    if (!entry) return;
    activeSessionId = entry.dataset.session;
    renderSessionList();
    renderMessages(selectedSession()?.messages || []);
    goToView('chat');
  });
  $$('[data-view]').forEach(button => button.addEventListener('click', () => goToView(button.dataset.view)));
  $('#sidebar-open').addEventListener('click', () => $('#sidebar').classList.add('open'));
  $('#sidebar-close').addEventListener('click', () => $('#sidebar').classList.remove('open'));
  $('#top-connect').addEventListener('click', () => goToView('studio'));
  $('#mini-connect').addEventListener('click', () => goToView('studio'));
  $('#side-connect').addEventListener('click', toggleMcp);
  $('#studio-connect').addEventListener('click', toggleMcp);
  $('#settings-connect').addEventListener('click', toggleMcp);
  $('#settings-open').addEventListener('click', () => openSettings('prep'));
  $('#google-login-open').addEventListener('click', openGoogleAuth);
  $('#theme-toggle').addEventListener('click', () => applyTheme(appTheme === 'dark' ? 'light' : 'dark'));
  $('#wallet-open').addEventListener('click', openWallet);
  $('#wallet-packs').addEventListener('click', event => {
    const button = event.target.closest('[data-wallet-price]');
    if (button) buyWalletPack(button.dataset.walletPrice);
  });
  $('#google-client-save').addEventListener('click', saveGoogleClientId);
  $('#google-logout').addEventListener('click', logoutGoogle);
  $('#top-model').addEventListener('click', () => openSettings('agent'));
  $('#composer-model').addEventListener('click', () => openSettings('agent'));
  $('#studio-side-settings').addEventListener('click', () => openSettings('studio'));
  $('#settings-modal').addEventListener('click', event => {
    const nav = event.target.closest('[data-settings-page]');
    if (nav) { setSettingsPage(nav.dataset.settingsPage); return; }
    const themeChoice = event.target.closest('[data-theme-choice]');
    if (themeChoice) { applyTheme(themeChoice.dataset.themeChoice); renderSettingsState(); return; }
    const accentChoice = event.target.closest('[data-accent-choice]');
    if (accentChoice) { appearancePrefs.accent = accentChoice.dataset.accentChoice; applyAppearancePreferences(); return; }
    const textSizeChoice = event.target.closest('[data-text-size]');
    if (textSizeChoice) { appearancePrefs.textSize = textSizeChoice.dataset.textSize; applyAppearancePreferences(); return; }
    const densityChoice = event.target.closest('[data-density-choice]');
    if (densityChoice) { appearancePrefs.density = densityChoice.dataset.densityChoice; applyAppearancePreferences(); return; }
    const permissionChoice = event.target.closest('[data-security-mode]');
    if (permissionChoice) { setSecurityMode(permissionChoice.dataset.securityMode); return; }
    const toolLimitChoice = event.target.closest('[data-tool-limit]');
    if (toolLimitChoice) { setToolCallLimit(toolLimitChoice.dataset.toolLimit); return; }
    const action = event.target.closest('[data-settings-action]');
    if (!action) return;
    if (action.dataset.settingsAction === 'google') { openGoogleAuth(); return; }
    if (action.dataset.settingsAction === 'agent') { setSettingsPage('agent'); return; }
    if (action.dataset.settingsAction === 'studio') { closeModal('settings-modal'); goToView('studio'); return; }
    if (action.dataset.settingsAction === 'skills') { closeModal('settings-modal'); $('#skills-open').click(); return; }
    if (action.dataset.settingsAction === 'chat') { closeModal('settings-modal'); goToView('chat'); }
  });
  $('#settings-account-login').addEventListener('click', openGoogleAuth);
  $('#ollama-check').addEventListener('click', () => refreshOllamaStatus(true));
  $('#model-refresh').addEventListener('click', () => loadModels(true));
  $('#setting-animations').addEventListener('click', () => { appearancePrefs.animations = !appearancePrefs.animations; applyAppearancePreferences(); });
  $('#memory-save').addEventListener('click', saveMemoryNotes);
  $('#memory-enabled').addEventListener('change', () => { memoryEnabled = $('#memory-enabled').checked; savePreferences(); });
  $('#trash-empty-button').addEventListener('click', emptyTrash);
  $('#settings-trash-list').addEventListener('click', event => {
    const restore = event.target.closest('[data-trash-restore]');
    if (restore) { restoreSession(restore.dataset.trashRestore); return; }
    const purge = event.target.closest('[data-trash-purge]');
    if (purge) purgeSession(purge.dataset.trashPurge);
  });
  $('#studio-side-refresh').addEventListener('click', async () => { await refreshMcpStatus(); showToast('Panel Studio diperbarui.'); });
  $('#studio-side-clear').addEventListener('click', clearStudioOutput);
  $('.studio-status-strip').addEventListener('click', event => {
    const filter = event.target.closest('[data-console-filter]');
    if (!filter) return;
    consoleFilter = filter.dataset.consoleFilter;
    renderStudioSidePanel();
  });
  $('#studio-panel-open').addEventListener('click', () => $('#app-shell').classList.add('mobile-panel-open'));
  $('#studio-panel-close').addEventListener('click', () => $('#app-shell').classList.remove('mobile-panel-open'));
  $('#studio-place-select').addEventListener('click', () => goToView('studio'));
  $('.studio-tabs').addEventListener('click', event => {
    const tab = event.target.closest('[data-studio-tab]');
    if (!tab) return;
    studioTab = tab.dataset.studioTab;
    $$('.studio-tab').forEach(item => item.classList.toggle('active', item === tab));
    renderStudioSidePanel();
  });
  $('#studio-tree').addEventListener('click', event => {
    if (event.target.closest('#side-connect')) { toggleMcp(); return; }
    const viewButton = event.target.closest('[data-view]');
    if (viewButton) goToView(viewButton.dataset.view);
  });
  $('#memory-open').addEventListener('click', () => openSettings('memory'));
  $('#conversation-search').addEventListener('input', renderSessionList);
  $('#settings-done').addEventListener('click', () => { savePreferences(); void persistApiKey(true); closeModal('settings-modal'); });
  $('#share-chat').addEventListener('click', exportSession);
  $('#send-button').addEventListener('click', sendMessage);
  $('#prompt-input').addEventListener('input', resizePrompt);
  $('#prompt-input').addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendMessage(); }
  });
  $$('.quick-card').forEach(card => card.addEventListener('click', () => {
    $('#prompt-input').value = card.dataset.prompt;
    resizePrompt();
    $('#prompt-input').focus();
  }));
  providerSelect.addEventListener('change', () => { apiKeyInput.value = ''; applyProviderUi(true); savePreferences(); void loadStoredApiKey(); });
  modelInput.addEventListener('input', () => { syncTopModel(); savePreferences(); });
  $('#api-key').addEventListener('input', () => { apiKeyInput.value = apiKeyInput.value.trim(); savePreferences(); syncKeyHint(); });
  $('#api-key').addEventListener('keydown', event => { if (event.key === 'Enter') { savePreferences(); void persistApiKey(true); } });
  baseUrlInput.addEventListener('input', savePreferences);
  $('#show-key').addEventListener('click', () => {
    apiKeyInput.type = apiKeyInput.type === 'password' ? 'text' : 'password';
    $('#show-key').textContent = apiKeyInput.type === 'password' ? 'Lihat' : 'Sembunyikan';
  });
  $('#skills-open').addEventListener('click', () => { draftSkillSelection = [...skillSelection]; $('#modal-skill-search').value = ''; renderSkillModal(); openModal('skills-modal'); });
  $('#skills-done').addEventListener('click', () => {
    skillSelection = [...draftSkillSelection]; savePreferences(); updateSkillCount(); renderSkillsGrid(); closeModal('skills-modal');
    showToast(`${skillSelection.length} skill aktif untuk percakapan berikutnya.`);
  });
  $('#skills-clear').addEventListener('click', () => { draftSkillSelection = []; renderSkillModal(); });
  $('#modal-skill-search').addEventListener('input', renderSkillModal);
  $('#modal-skills-list').addEventListener('change', event => {
    if (event.target.type !== 'checkbox') return;
    const id = event.target.value;
    draftSkillSelection = event.target.checked ? [...new Set([...draftSkillSelection, id])] : draftSkillSelection.filter(item => item !== id);
    updateSkillCount();
  });
  $('#skill-search').addEventListener('input', renderSkillsGrid);
  $('#category-filter').addEventListener('click', event => {
    const chip = event.target.closest('[data-category]');
    if (!chip) return;
    categorySelection = chip.dataset.category;
    renderSkillFilters(); renderSkillsGrid();
  });
  $('#skills-grid').addEventListener('click', event => {
    const card = event.target.closest('[data-skill]');
    if (!card) return;
    const id = card.dataset.skill;
    skillSelection = skillSelection.includes(id) ? skillSelection.filter(item => item !== id) : [...skillSelection, id];
    savePreferences(); updateSkillCount(); renderSkillsGrid();
  });
  $('#skills-select-all').addEventListener('click', () => { skillSelection = [...RECOMMENDED_SKILLS]; savePreferences(); updateSkillCount(); renderSkillsGrid(); showToast('Skill rekomendasi sudah dipilih.'); });
  $$('[data-close]').forEach(button => button.addEventListener('click', () => closeModal(button.dataset.close)));
  $$('.overlay').forEach(overlay => overlay.addEventListener('click', event => { if (event.target === overlay) closeModal(overlay.id); }));
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') { event.preventDefault(); createSession(); }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); $('#conversation-search').focus(); }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b') { event.preventDefault(); $('#sidebar').classList.toggle('open'); }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'j') { event.preventDefault(); $('#app-shell').classList.toggle('mobile-panel-open'); }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') { event.preventDefault(); $('#prompt-input').focus(); }
    if (event.key === 'Escape') { $$('.overlay').forEach(overlay => overlay.classList.add('hidden')); $('#sidebar').classList.remove('open'); }
  });
}

async function initialize() {
  setupEvents();
  loadTheme();
  loadPreferences();
  loadMemoryNotes();
  loadGoogleState();
  await refreshCloudAccount();
  try { skillCatalog = await api('/api/skills'); }
  catch (error) { showToast(`Daftar skill belum dimuat: ${error.message}`); }
  renderSkillFilters();
  renderSkillsGrid();
  await Promise.all([loadSessions(), refreshMcpStatus()]);
  updateSkillCount();
  setMcpUi();
}

initialize();

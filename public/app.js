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
  'afes-free': { label: 'AFES Gratis', base: '', key: false, models: ['gemini-helium', 'gemini-3.5-flash-lite'], hint: 'Model AI gratis bawaan AFES STUDIO. Langsung jalan online tanpa perlu mengisi API key.' },
  openai: { label: 'OpenAI', base: 'https://api.openai.com/v1', key: true, models: ['gpt-4.1', 'gpt-4.1-mini', 'o3-mini'], hint: 'Gunakan API key dari platform OpenAI. ID model dapat berbeda menurut akses akun.' },
  anthropic: { label: 'Anthropic', base: 'https://api.anthropic.com', key: true, models: ['claude-sonnet-4-20250514', 'claude-opus-4-20250514', 'claude-3-7-sonnet-latest'], hint: 'Key Anthropic digunakan di server untuk panggilan Messages API.' },
  gemini: { label: 'Google Gemini (Key sendiri)', base: 'https://generativelanguage.googleapis.com/v1beta', key: true, models: ['gemini-helium', 'gemini-3.5-flash-lite'], hint: 'Opsional bila ingin memakai API key Gemini Anda sendiri.' },
  deepseek: { label: 'DeepSeek', base: 'https://api.deepseek.com/v1', key: true, models: ['deepseek-chat', 'deepseek-reasoner'], hint: 'Endpoint DeepSeek memakai format API yang kompatibel dengan OpenAI.' },
  openrouter: { label: 'OpenRouter', base: 'https://openrouter.ai/api/v1', key: true, models: ['openrouter/auto', 'openai/gpt-4.1', 'anthropic/claude-sonnet-4'], hint: 'Pilih model dari katalog OpenRouter atau isi model ID sendiri.' },
  '9router': { label: '9Router', base: 'http://localhost:20128/v1', key: false, models: ['cc/claude-sonnet-4-5', 'cx/gpt-5', 'gc/gemini-2.5-pro', 'if/deepseek-v3', 'auto'], hint: 'Terhubung ke 9Router (default http://localhost:20128/v1). Klik "Muat model" untuk mengambil model & combo aktif dari dashboard 9Router. Jika AFES dibuka online, pakai tunnel HTTPS (Cloudflare Tunnel / ngrok) atau izinkan CORS.' },
  groq: { label: 'Groq', base: 'https://api.groq.com/openai/v1', key: true, models: ['llama-3.3-70b-versatile', 'qwen/qwen3-32b', 'openai/gpt-oss-120b'], hint: 'Model dan ketersediaan dapat berubah di katalog Groq.' },
  together: { label: 'Together AI', base: 'https://api.together.xyz/v1', key: true, models: ['meta-llama/Llama-3.3-70B-Instruct-Turbo', 'Qwen/Qwen3-235B-A22B-fp8-tput'], hint: 'Masukkan ID model yang diaktifkan untuk akun Together AI Anda.' },
  ollama: { label: 'Ollama lokal', base: 'http://127.0.0.1:11434/v1', key: false, models: ['qwen2.5-coder:14b', 'llama3.3', 'deepseek-r1:14b'], hint: 'Pastikan Ollama berjalan dan model sudah tersedia lokal. Tool call bergantung dukungan model.' },
  custom: { label: 'OpenAI compatible', base: '', key: false, models: ['your-model-id'], hint: 'Masukkan Base URL dan model ID untuk endpoint OpenAI-compatible Anda.' },
};

const DISCORD_SVG_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg>';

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
let discordUser = null;
let discordConfigured = false;
let discordRedirectUri = `${window.location.origin}/auth/callback`;
let discordPopup = null;
let discordPollTimer = null;
let discordConnecting = false;
let freeAiReady = false;
let appTheme = 'dark';
let appearancePrefs = { accent: 'silver', textSize: 'normal', density: 'comfortable', animations: true, securityMode: 'ask', toolCallLimit: 18 };
let memoryEnabled = true;
let memoryNotes = { global: '', byGame: {} };
let trashSessions = [];
let chatBusy = false;
let toastTimer = 0;
let discoveredModels = [];
let modelsLoading = false;
let deferredInstallPrompt = null;
let appInstalledState = false;

const providerSelect = $('#provider-select');
const modelInput = $('#model-input');
const baseUrlInput = $('#base-url');
const apiKeyInput = $('#api-key');

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'include',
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

function msIcon(name, extraClass = '') {
  return `<span class="material-symbols-outlined ms-icon${extraClass ? ` ${escapeHtml(extraClass)}` : ''}" aria-hidden="true">${escapeHtml(name)}</span>`;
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
  $('#theme-toggle-icon').textContent = light ? 'dark_mode' : 'light_mode';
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
  const isFree = providerSelect.value === 'afes-free';
  const modelReady = (isFree && freeAiReady) || providerSelect.value === 'ollama' || Boolean(apiKeyInput.value.trim());
  const hasSavedWork = sessions.some(session => Array.isArray(session.messages) && session.messages.length > 0);
  const steps = [
    { icon: msIcon('account_circle'), title: 'Masuk dengan Discord', detail: discordUser ? `Masuk sebagai @${discordUser.username || discordUser.globalName}.` : 'Hubungkan akun Discord untuk memisahkan riwayat chat online Anda.', ready: Boolean(discordUser), action: 'discord', actionLabel: 'Masuk' },
    { icon: msIcon('smart_toy'), title: 'Model AI siap dipakai', detail: `${PROVIDER_INFO[providerSelect.value]?.label || 'Provider'} · ${modelInput.value.trim() || 'Model belum dipilih'}`, ready: modelReady, action: 'agent', actionLabel: 'Atur' },
    { icon: msIcon('deployed_code'), title: 'Sambungkan Roblox Studio', detail: mcpStatus.connected ? `${mcpStatus.toolCount} tool tersedia melalui MCP.` : 'Tersedia di aplikasi desktop Windows/macOS.', ready: Boolean(mcpStatus.connected), action: 'studio', actionLabel: 'Atur' },
    { icon: msIcon('auto_awesome'), title: 'Pilih skill Roblox', detail: `${skillSelection.length} skill aktif untuk pesan berikutnya.`, ready: skillSelection.length > 0, action: 'skills', actionLabel: 'Pilih' },
    { icon: msIcon('forum'), title: 'Simpan pekerjaan', detail: hasSavedWork ? `${sessions.length} percakapan tersimpan otomatis di server.` : 'Mulai percakapan; riwayat tersimpan otomatis.', ready: hasSavedWork, action: 'chat', actionLabel: 'Buka chat' },
  ];
  const readyCount = steps.filter(step => step.ready).length;
  $('#settings-ready-count').textContent = String(readyCount);
  $('#settings-progress-label').textContent = readyCount === steps.length ? 'Workspace siap digunakan' : 'Selesaikan langkah yang Anda perlukan';
  $('#settings-progress-bar').style.width = `${readyCount / steps.length * 100}%`;
  $('#settings-setup-list').innerHTML = steps.map(step => `<article class="settings-setup-row ${step.ready ? 'is-ready' : ''}"><span class="settings-step-icon">${step.icon}</span><div class="settings-step-copy"><strong>${escapeHtml(step.title)}</strong><small>${escapeHtml(step.detail)}</small></div><button class="settings-step-action ${step.ready ? 'is-ready' : ''}" data-settings-action="${step.action}">${step.ready ? 'Siap' : step.actionLabel}</button></article>`).join('');
  $('#settings-memory-count').textContent = String(sessions.length);
  $('#settings-skill-count').textContent = String(skillSelection.length);
  const signedIn = Boolean(discordUser?.id);
  const accountAvatar = $('#settings-account-avatar');
  if (accountAvatar) {
    const avatarUrl = signedIn ? safeAvatarUrl(discordUser.avatarUrl) : '';
    accountAvatar.innerHTML = avatarUrl ? `<img src="${escapeHtml(avatarUrl)}" alt="">` : DISCORD_SVG_ICON;
    accountAvatar.classList.toggle('is-connected', signedIn);
  }
  $('#settings-account-name').textContent = signedIn ? (discordUser.globalName || discordUser.username) : 'Belum masuk';
  $('#settings-account-detail').textContent = signedIn
    ? `@${discordUser.username || 'discord'}`
    : 'Masuk dengan Discord untuk memisahkan riwayat percakapan akun Anda.';
  const accountLoginBtn = $('#settings-account-login');
  const accountLogoutBtn = $('#settings-account-logout');
  if (accountLoginBtn) accountLoginBtn.classList.toggle('hidden', signedIn);
  if (accountLogoutBtn) accountLogoutBtn.classList.toggle('hidden', !signedIn);
  const accountNote = $('#settings-account-note');
  if (accountNote) {
    accountNote.textContent = signedIn
      ? 'Keluar akan mencabut token sesi Discord Anda di browser ini. Riwayat akun tersembunyi sampai Anda masuk kembali.'
      : 'Login berlangsung langsung melalui browser Anda menggunakan Discord OAuth 2.0 (hanya 1 izin identitas dasar).';
  }
  const accountSessions = $('#settings-account-sessions');
  if (accountSessions) {
    accountSessions.textContent = signedIn
      ? `${sessions.length} percakapan tersimpan untuk akun Discord ini.`
      : `${sessions.length} percakapan aktif pada sesi tamu saat ini.`;
  }
  const aboutVersionDetail = $('#about-version-detail');
  if (aboutVersionDetail) {
    const ver = latestUpdateInfo?.appVersion || '1.0.0';
    const skillsVer = latestUpdateInfo?.skillsVersion || 3;
    const skillTotal = latestUpdateInfo?.skillCount || skillCatalog.length || 51;
    aboutVersionDetail.textContent = latestUpdateInfo?.updateAvailable
      ? `Aplikasi ${ver} → tersedia versi ${latestUpdateInfo.latestVersion} · skill bawaan versi ${skillsVer} (${skillTotal} skill). Skill baru langsung dipakai tanpa install ulang.`
      : `Aplikasi ${ver} · skill bawaan versi ${skillsVer} (${skillTotal} skill). Update dicek otomatis saat aplikasi dibuka; skill baru langsung dipakai tanpa install ulang.`;
  }
  const aboutStorageCount = $('#about-storage-count');
  if (aboutStorageCount) {
    const scopeLabel = signedIn ? `@${discordUser.username || 'discord'}` : 'tamu';
    aboutStorageCount.textContent = `${sessions.length} percakapan (${scopeLabel})`;
  }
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
  if (selected === 'agent' && providerSelect.value === '9router' && !discoveredModels.length) {
    fetchProviderModels(true);
  }
  renderSettingsState();
}

const THIRD_PARTY_LICENSES = {
  'roblox-brain': {
    title: 'roblox-brain',
    meta: '23 skill bawaan · oleh TabooHarmony · Lisensi MIT',
    body: `MIT License

Copyright (c) TabooHarmony

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`,
  },
  'blender-skills': {
    title: 'Blender Agent Skills',
    meta: '28 skill bawaan · oleh EL4CTEO · Lisensi MIT',
    body: `MIT License

Copyright (c) EL4CTEO

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`,
  },
};

function openLicenseModal(key) {
  const entry = THIRD_PARTY_LICENSES[key];
  if (!entry) return;
  $('#license-modal-title').textContent = entry.title;
  $('#license-modal-meta').textContent = entry.meta;
  $('#license-modal-body').textContent = entry.body;
  openModal('license-modal');
}

let latestUpdateInfo = null;
let currentFolderBundle = null;
let pendingAttachments = [];

function getDeviceId() {
  let id = localStorage.getItem('afes-device-id') || '';
  if (!/^[a-zA-Z0-9-]{8,64}$/.test(id)) {
    id = (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`);
    localStorage.setItem('afes-device-id', id);
  }
  return id;
}

function getDeviceName() {
  return String(localStorage.getItem('afes-device-name') || 'Web Browser').trim() || 'Web Browser';
}

function collectExportSettings() {
  return {
    theme: appTheme,
    accent: appearancePrefs.accent,
    textSize: appearancePrefs.textSize,
    density: appearancePrefs.density,
    animations: appearancePrefs.animations,
    securityMode: appearancePrefs.securityMode,
    toolCallLimit: appearancePrefs.toolCallLimit,
    provider: providerSelect.value,
    model: modelInput.value.trim(),
    skills: [...skillSelection],
    memoryEnabled,
    memoryNotes,
  };
}

function buildBundleRequestPayload() {
  return {
    deviceId: getDeviceId(),
    deviceName: getDeviceName(),
    settings: collectExportSettings(),
  };
}

async function checkAppUpdateFromAbout(silent = false) {
  const btn = $('#about-check-update');
  if (btn && !silent) btn.disabled = true;
  try {
    const info = await api('/api/update-check');
    latestUpdateInfo = info;
    const latestSkills = await api('/api/skills');
    if (Array.isArray(latestSkills) && latestSkills.length) {
      const changed = latestSkills.length !== skillCatalog.length;
      skillCatalog = latestSkills;
      renderSkillFilters();
      renderSkillsGrid();
      if (silent && changed) showToast(`Skill baru aktif langsung (${latestSkills.length} skill).`);
    }
    renderSettingsState();
    if (info.updateAvailable) {
      showToast(`Pembaruan tersedia: AFES STUDIO v${info.latestVersion}`);
    } else if (!silent) {
      showToast(`Aplikasi v${info.appVersion} & skill versi ${info.skillsVersion} sudah terbaru (${info.skillCount} skill).`);
    }
  } catch (error) {
    if (!silent) showToast(error.message || 'Gagal memeriksa pembaruan dari server.');
  } finally {
    if (btn && !silent) btn.disabled = false;
  }
}

function renderFolderBundleTree(bundle, preferSection = 'profile') {
  const listEl = $('#folder-tree-list');
  const previewEl = $('#folder-file-preview');
  if (!listEl || !previewEl) return;
  const files = Array.isArray(bundle?.files) ? bundle.files : [];
  const skillsFiles = files.filter(f => f.path.startsWith('skills-update/'));
  const threadFiles = files.filter(f => f.path.startsWith('threads/'));
  const attachmentFiles = files.filter(f => f.path.startsWith('attachments/'));
  const rootFiles = files.filter(f => !f.path.includes('/'));

  const renderFileItem = (file, indent = false) => {
    const label = file.path.startsWith('attachments/') ? file.path.replace(/^attachments\//, '') : file.path.split('/').pop();
    const sizeBytes = new Blob([file.content || '']).size;
    return `<button class="folder-item-row ${indent ? 'is-nested' : ''}" data-folder-file="${escapeHtml(file.path)}" type="button">${msIcon('description')}<strong>${escapeHtml(label)}</strong><small>${sizeBytes} B</small></button>`;
  };

  const parts = [];
  parts.push(`<div class="folder-group-head">${msIcon('folder')}<strong>skills-update</strong><small>${skillsFiles.length} file</small></div>`);
  skillsFiles.forEach(f => parts.push(renderFileItem(f, true)));

  parts.push(`<div class="folder-group-head">${msIcon('folder')}<strong>threads</strong><small>${threadFiles.length} percakapan</small></div>`);
  if (threadFiles.length) {
    threadFiles.forEach(f => parts.push(renderFileItem(f, true)));
  } else {
    parts.push('<div class="folder-empty-sub">Belum ada percakapan tersimpan.</div>');
  }

  parts.push(`<div class="folder-group-head">${msIcon('folder')}<strong>attachments</strong><small>${attachmentFiles.length} lampiran</small></div>`);
  if (attachmentFiles.length) {
    attachmentFiles.forEach(f => parts.push(renderFileItem(f, true)));
  } else {
    parts.push('<div class="folder-empty-sub">Belum ada lampiran chat.</div>');
  }

  rootFiles.forEach(f => parts.push(renderFileItem(f, false)));
  listEl.innerHTML = parts.join('');

  const defaultFile = (preferSection === 'threads' && threadFiles[0])
    || files.find(f => f.path === 'profile.json')
    || files[0];
  if (defaultFile) {
    const activeBtn = listEl.querySelector(`[data-folder-file="${CSS.escape(defaultFile.path)}"]`);
    if (activeBtn) activeBtn.classList.add('active');
    previewEl.textContent = defaultFile.content || '';
  } else {
    previewEl.textContent = 'Folder data kosong.';
  }
}

async function openDataFolderModal(preferSection = 'profile') {
  const noteEl = $('#folder-status-note');
  if (noteEl) {
    noteEl.classList.add('hidden');
    noteEl.textContent = '';
  }
  openModal('data-folder-modal');
  const previewEl = $('#folder-file-preview');
  if (previewEl) previewEl.textContent = 'Memuat struktur folder data…';
  try {
    currentFolderBundle = await api('/api/data-bundle', {
      method: 'POST',
      body: JSON.stringify(buildBundleRequestPayload()),
    });
    renderFolderBundleTree(currentFolderBundle, preferSection);
  } catch (error) {
    if (previewEl) previewEl.textContent = error.message || 'Gagal memuat isi folder data.';
  }
}

async function downloadDataFolderZip() {
  const btn = $('#folder-download-zip');
  if (btn) btn.disabled = true;
  try {
    const response = await fetch('/api/data-bundle.zip', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(buildBundleRequestPayload()),
    });
    if (!response.ok) throw new Error(`Gagal membuat ZIP (${response.status}).`);
    const blob = await response.blob();
    const href = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = href;
    link.download = 'afes-studio-data.zip';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 2000);
    showToast('Mengunduh folder data (afes-studio-data.zip)…');
  } catch (error) {
    showToast(error.message || 'Gagal mengunduh folder data.');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function importDataFolderFiles(fileList) {
  const picked = [...(fileList || [])];
  if (!picked.length) return;
  const importedThreads = [];
  let updatedDevice = false;
  let updatedProfile = false;
  let updatedSettings = false;

  for (const file of picked) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const name = String(file.name || '').toLowerCase();
      if (name === 'device.json' || (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && typeof parsed.id === 'string' && Object.keys(parsed).length === 1)) {
        if (/^[a-zA-Z0-9-]{8,64}$/.test(parsed.id)) {
          localStorage.setItem('afes-device-id', parsed.id);
          updatedDevice = true;
        }
      } else if (name === 'profile.json' || (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && 'deviceName' in parsed && 'username' in parsed)) {
        if (parsed.deviceName) {
          localStorage.setItem('afes-device-name', String(parsed.deviceName).slice(0, 64));
          updatedProfile = true;
        }
      } else if (name === 'settings.json' || (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && ('securityMode' in parsed || 'memoryNotes' in parsed))) {
        if (parsed.theme) applyTheme(parsed.theme);
        if (parsed.accent) appearancePrefs.accent = parsed.accent;
        if (parsed.textSize) appearancePrefs.textSize = parsed.textSize;
        if (parsed.density) appearancePrefs.density = parsed.density;
        if (typeof parsed.animations === 'boolean') appearancePrefs.animations = parsed.animations;
        if (['ask', 'plan', 'auto'].includes(parsed.securityMode)) appearancePrefs.securityMode = parsed.securityMode;
        if (Number(parsed.toolCallLimit)) appearancePrefs.toolCallLimit = Math.max(1, Math.min(24, Number(parsed.toolCallLimit)));
        if (Array.isArray(parsed.skills)) skillSelection = parsed.skills;
        if (typeof parsed.memoryEnabled === 'boolean') memoryEnabled = parsed.memoryEnabled;
        if (parsed.memoryNotes && typeof parsed.memoryNotes === 'object') {
          memoryNotes = { global: String(parsed.memoryNotes.global || ''), byGame: parsed.memoryNotes.byGame && typeof parsed.memoryNotes.byGame === 'object' ? parsed.memoryNotes.byGame : {} };
          localStorage.setItem('afes-memory-notes', JSON.stringify(memoryNotes));
        }
        savePreferences();
        applyAppearancePreferences(true);
        updateSkillCount();
        renderSkillsGrid();
        renderMemoryEditors();
        updatedSettings = true;
      } else if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === 'object' && Array.isArray(item.messages)) importedThreads.push(item);
        }
      } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.messages)) {
        importedThreads.push(parsed);
      }
    } catch {}
  }

  let importedThreadCount = 0;
  if (importedThreads.length) {
    try {
      const res = await api('/api/sessions/import', {
        method: 'POST',
        body: JSON.stringify({ sessions: importedThreads }),
      });
      importedThreadCount = Number(res.imported || 0);
      await loadSessions();
    } catch (error) {
      showToast(error.message || 'Gagal mengimpor riwayat percakapan.');
    }
  }

  const summary = [];
  if (importedThreadCount) summary.push(`${importedThreadCount} riwayat chat`);
  if (updatedDevice) summary.push('device.json');
  if (updatedProfile) summary.push('profile.json');
  if (updatedSettings) summary.push('pengaturan');

  if (summary.length) {
    await openDataFolderModal(importedThreadCount ? 'threads' : 'profile');
    showToast(`Berhasil memuat: ${summary.join(', ')}.`);
  } else {
    showToast('Tidak ditemukan file thread/profile/device/settings JSON yang cocok.');
  }
}

async function saveDataFolderToPc() {
  const noteEl = $('#folder-status-note');
  const showNote = (text, includeFullTabLink = false) => {
    if (!noteEl) return;
    noteEl.classList.remove('hidden');
    if (includeFullTabLink) {
      noteEl.innerHTML = `${escapeHtml(text)} <a href="${escapeHtml(window.location.href)}" target="_blank" rel="noopener noreferrer">Buka AFES STUDIO di tab penuh ↗</a>`;
    } else {
      noteEl.textContent = text;
    }
  };
  if (typeof window.showDirectoryPicker !== 'function') {
    showNote('Browser ini belum mendukung penulisan folder langsung. Gunakan tombol "Unduh Folder (.zip)" di sebelah kanan.');
    return;
  }
  if (isInIframe()) {
    showNote('Akses folder PC langsung dibatasi di dalam preview. Gunakan "Unduh Folder (.zip)" atau buka aplikasi di tab penuh terlebih dahulu.', true);
    return;
  }
  try {
    const bundle = await api('/api/data-bundle', {
      method: 'POST',
      body: JSON.stringify(buildBundleRequestPayload()),
    });
    currentFolderBundle = bundle;
    const rootDir = await window.showDirectoryPicker({ mode: 'readwrite' });
    const appDir = await rootDir.getDirectoryHandle('afes-studio-data', { create: true });
    const skillsDir = await appDir.getDirectoryHandle('skills-update', { create: true });
    const threadsDir = await appDir.getDirectoryHandle('threads', { create: true });
    const attachmentsDir = await appDir.getDirectoryHandle('attachments', { create: true });

    for (const file of (bundle.files || [])) {
      const parts = String(file.path || '').split('/');
      let targetDir = appDir;
      let fileName = parts[0];
      if (parts.length >= 2) {
        if (parts[0] === 'skills-update') targetDir = skillsDir;
        else if (parts[0] === 'threads') targetDir = threadsDir;
        else if (parts[0] === 'attachments') {
          targetDir = parts.length === 3 ? await attachmentsDir.getDirectoryHandle(parts[1], { create: true }) : attachmentsDir;
        }
        fileName = parts[parts.length - 1];
      }
      if (!fileName) continue;
      const handle = await targetDir.getFileHandle(fileName, { create: true });
      const writable = await handle.createWritable();
      await writable.write(String(file.content || ''));
      await writable.close();
    }
    showNote(`Folder "afes-studio-data" berhasil ditulis ke "${rootDir.name}" (${bundle.files.length} file).`);
    showToast('Folder data berhasil disimpan ke PC Anda.');
  } catch (error) {
    if (error?.name === 'AbortError') return;
    showNote(error?.message || 'Tidak bisa menulis ke folder PC. Gunakan "Unduh Folder (.zip)".');
  }
}

function resetAppearanceToDefault() {
  appearancePrefs.accent = 'silver';
  appearancePrefs.textSize = 'normal';
  appearancePrefs.density = 'comfortable';
  appearancePrefs.animations = true;
  applyTheme('dark');
  applyAppearancePreferences(true);
  renderSettingsState();
  showToast('Tampilan dikembalikan ke pengaturan bawaan.');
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
    else providerSelect.value = 'afes-free';
    // Migrate legacy default without API key directly to the free online Gemini model.
    if (providerSelect.value === 'openai' && (!settings.model || settings.model === 'gpt-4.1')) {
      providerSelect.value = 'afes-free';
      settings.model = PROVIDER_INFO['afes-free'].models[0];
    }
    modelInput.value = settings.model || PROVIDER_INFO[providerSelect.value].models[0];
    baseUrlInput.value = normalizeProviderBaseUrl(providerSelect.value, settings.baseUrl || PROVIDER_INFO[providerSelect.value].base);
    appearancePrefs = {
      accent: settings.accent || 'silver', textSize: settings.textSize || 'normal', density: settings.density || 'comfortable',
      animations: settings.animations !== false, securityMode: ['ask', 'plan', 'auto'].includes(settings.securityMode) ? settings.securityMode : 'ask',
      toolCallLimit: Math.max(1, Math.min(24, Number(settings.toolCallLimit) || 18)),
    };
    memoryEnabled = settings.memoryEnabled !== false;
  } catch {
    providerSelect.value = 'afes-free';
    modelInput.value = PROVIDER_INFO['afes-free'].models[0];
  }
  try {
    const saved = JSON.parse(localStorage.getItem('roblox-ai-studio-skills') || 'null');
    if (Array.isArray(saved)) skillSelection = saved;
  } catch {}
  apiKeyInput.value = '';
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

function isLoopbackUrl(rawUrl) {
  try {
    const hostname = new URL(String(rawUrl || '').trim()).hostname.toLowerCase();
    return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(hostname);
  } catch {
    return false;
  }
}

function isPageLocalhost() {
  return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(window.location.hostname.toLowerCase());
}

function normalizeProviderBaseUrl(provider, rawUrl) {
  const fallback = PROVIDER_INFO[provider]?.base || '';
  const candidate = String(rawUrl || fallback || '').trim().replace(/\/+$/, '');
  if (!candidate) return '';
  if (provider === '9router') {
    try {
      const parsed = new URL(candidate);
      const cleanPath = parsed.pathname.replace(/\/+$/, '');
      if (!cleanPath || cleanPath === '/dashboard' || cleanPath.startsWith('/dashboard/')) {
        parsed.pathname = '/v1';
        parsed.search = '';
        parsed.hash = '';
        return parsed.toString().replace(/\/+$/, '');
      }
    } catch {}
  }
  return candidate;
}

function updateRouterDashboardLink() {
  const link = $('#router-dashboard-link');
  if (link) {
    const is9Router = providerSelect.value === '9router';
    link.classList.toggle('hidden', !is9Router);
    if (is9Router) {
      try {
        const origin = new URL(normalizeProviderBaseUrl('9router', baseUrlInput.value)).origin;
        link.href = `${origin}/dashboard/providers`;
      } catch {
        link.href = 'http://localhost:20128/dashboard/providers';
      }
    }
  }
  const callout = $('#router-local-callout');
  if (callout) {
    const targetUrl = baseUrlInput.value.trim() || PROVIDER_INFO[providerSelect.value]?.base || '';
    const showLocalCallout = !isPageLocalhost()
      && ['9router', 'ollama', 'custom'].includes(providerSelect.value)
      && isLoopbackUrl(targetUrl);
    callout.classList.toggle('hidden', !showLocalCallout);
    const fullTabLink = $('#open-full-tab-link');
    if (fullTabLink) fullTabLink.href = window.location.href;
  }
}

function setProviderModelsStatus(message = '', kind = '') {
  const el = $('#provider-models-status');
  if (!el) return;
  const text = String(message || '').trim();
  el.textContent = text;
  el.className = `field-help${kind ? ` is-${kind}` : ''}${text ? '' : ' hidden'}`;
}

function renderDiscoveredModels() {
  const wrap = $('#discovered-models-wrap');
  const list = $('#discovered-models-list');
  if (!wrap || !list) return;
  const current = modelInput.value.trim();
  const options = discoveredModels.length ? discoveredModels : (PROVIDER_INFO[providerSelect.value]?.models || []);
  $('#model-options').innerHTML = options.map(model => `<option value="${escapeHtml(model)}"></option>`).join('');
  if (!discoveredModels.length) {
    wrap.classList.add('hidden');
    list.innerHTML = '';
    return;
  }
  wrap.classList.remove('hidden');
  list.innerHTML = discoveredModels
    .slice(0, 48)
    .map(model => `<button class="discovered-model-chip ${model === current ? 'is-selected' : ''}" type="button" data-pick-model="${escapeHtml(model)}">${escapeHtml(model)}</button>`)
    .join('');
}

async function fetchProviderModels(quiet = false) {
  if (modelsLoading) return;
  const provider = providerSelect.value;
  if (!['9router', 'ollama', 'custom', 'openrouter', 'openai', 'deepseek', 'groq', 'together'].includes(provider)) return;
  const normalized = normalizeProviderBaseUrl(provider, baseUrlInput.value);
  if (normalized) baseUrlInput.value = normalized;
  updateRouterDashboardLink();
  if (!normalized) {
    if (!quiet) setProviderModelsStatus('Isi Base URL terlebih dahulu untuk memuat daftar model.', 'error');
    return;
  }
  modelsLoading = true;
  const btn = $('#fetch-models-button');
  if (btn) btn.disabled = true;
  setProviderModelsStatus('Memuat daftar model…');
  try {
    let models = [];
    const key = apiKeyInput.value.trim();
    if (!isPageLocalhost() && isLoopbackUrl(normalized)) {
      const headers = { accept: 'application/json' };
      if (key) headers.authorization = `Bearer ${key}`;
      const resp = await fetch(`${normalized}/models`, { headers, signal: AbortSignal.timeout(7000) });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data?.error?.message || data?.message || `HTTP ${resp.status}`);
      const rawList = Array.isArray(data?.data) ? data.data : (Array.isArray(data?.models) ? data.models : []);
      models = [...new Set(rawList.map(item => (typeof item === 'string' ? item : item?.id || item?.name || '')).map(s => String(s).trim()).filter(Boolean))];
    } else {
      const res = await api('/api/provider/models', {
        method: 'POST',
        body: JSON.stringify({ provider, baseUrl: normalized, key }),
      });
      if (res.baseUrl) baseUrlInput.value = res.baseUrl;
      models = Array.isArray(res.models) ? res.models : [];
    }
    discoveredModels = models;
    renderDiscoveredModels();
    if (models.length) {
      const defaults = PROVIDER_INFO[provider]?.models || [];
      if (!modelInput.value.trim() || (!models.includes(modelInput.value.trim()) && defaults.includes(modelInput.value.trim()))) {
        modelInput.value = models[0];
        syncTopModel();
        savePreferences();
        renderDiscoveredModels();
      }
      setProviderModelsStatus(`${models.length} model dimuat dari ${PROVIDER_INFO[provider]?.label || provider}.`, 'ok');
      if (!quiet) showToast(`${models.length} model berhasil dimuat.`);
    } else {
      setProviderModelsStatus('Endpoint merespons tetapi belum ada model yang aktif.', 'error');
    }
  } catch (err) {
    discoveredModels = [];
    renderDiscoveredModels();
    const rawMsg = err?.message || 'Gagal memuat model.';
    const friendly = (!isPageLocalhost() && isLoopbackUrl(normalized))
      ? (isInIframe()
          ? `Browser memblokir akses ke ${normalized} dari dalam iframe preview AI Studio. Gunakan URL tunnel HTTPS (lihat panduan di bawah Base URL) atau jalankan AFES secara lokal di PC Anda.`
          : `Tidak bisa terhubung ke ${normalized} dari browser (diblokir CORS / 9Router tidak aktif). Gunakan URL tunnel HTTPS (cloudflared / ngrok) di Base URL atau aktifkan CORS di 9Router.`)
      : rawMsg;
    setProviderModelsStatus(quiet ? '' : friendly, 'error');
    if (!quiet) showToast('Gagal memuat daftar model.');
  } finally {
    modelsLoading = false;
    if (btn) btn.disabled = false;
  }
}

function applyProviderUi(resetModel = true) {
  const provider = PROVIDER_INFO[providerSelect.value] ? providerSelect.value : 'afes-free';
  providerSelect.value = provider;
  const info = PROVIDER_INFO[provider];
  if (resetModel || !modelInput.value.trim()) modelInput.value = info.models[0];
  if (resetModel) {
    discoveredModels = [];
    setProviderModelsStatus('');
  }
  const isFree = provider === 'afes-free';
  const showsBaseUrl = ['custom', '9router', 'ollama'].includes(provider);
  const canFetchModels = ['9router', 'ollama', 'custom', 'openrouter', 'openai', 'deepseek', 'groq', 'together'].includes(provider);
  const apiKeyWrap = $('#api-key-wrap');
  if (apiKeyWrap) apiKeyWrap.classList.toggle('hidden', isFree || provider === 'ollama');
  const fetchBtn = $('#fetch-models-button');
  if (fetchBtn) fetchBtn.classList.toggle('hidden', !canFetchModels);
  const modelHelp = $('#model-help');
  if (modelHelp) {
    modelHelp.textContent = isFree
      ? 'Model gratis bawaan (gemini-helium atau gemini-3.5-flash-lite) langsung berjalan online tanpa API key.'
      : provider === '9router'
        ? 'Pilih model atau combo dari 9Router (contoh: cc/claude-sonnet-4-5, cx/gpt-5, atau nama combo Anda).'
        : 'Preset adalah contoh model umum. Pastikan ID tersedia di akun provider Anda.';
  }
  $('#base-url-wrap').classList.toggle('hidden', !showsBaseUrl);
  if (!showsBaseUrl) baseUrlInput.value = info.base;
  else if (resetModel || !baseUrlInput.value.trim()) baseUrlInput.value = info.base;
  else baseUrlInput.value = normalizeProviderBaseUrl(provider, baseUrlInput.value);
  updateRouterDashboardLink();
  renderDiscoveredModels();
  apiKeyInput.placeholder = info.key
    ? `API key ${info.label}`
    : (provider === 'ollama' ? 'Kosongkan untuk Ollama lokal' : provider === '9router' ? 'Opsional (API key 9Router bila diaktifkan)' : 'Opsional');
  const manualDetails = $('#manual-config-details');
  if (manualDetails && resetModel) {
    manualDetails.open = provider === '9router';
  }
  $('#provider-hint').textContent = info.hint;
  apiKeyInput.autocomplete = 'off';
  syncTopModel();
}

function setManualConfigStatus(message = '', kind = '') {
  const el = $('#manual-config-status');
  if (!el) return;
  const text = String(message || '').trim();
  el.textContent = text;
  el.className = `field-help${kind ? ` is-${kind}` : ''}${text ? '' : ' hidden'}`;
}

function cleanJsonInput(raw) {
  let text = String(raw || '').trim();
  text = text.replace(/^```(?:json|jsonc)?\s*/i, '').replace(/```\s*$/i, '').trim();
  // Strip trailing commas if pasted from hand-edited JSONC.
  text = text.replace(/,\s*([}\]])/g, '$1');
  return text;
}

function stripProviderPrefix(modelId, providerKey) {
  let clean = String(modelId || '').trim();
  if (!clean) return '';
  if (providerKey && clean.startsWith(`${providerKey}/`)) {
    clean = clean.slice(providerKey.length + 1).trim();
  }
  if (clean.startsWith('9router/')) {
    clean = clean.slice('9router/'.length).trim();
  }
  return clean;
}

async function applyManualConfigJson() {
  const input = $('#manual-config-input');
  const raw = cleanJsonInput(input?.value || '');
  if (!raw) {
    setManualConfigStatus('Tempel JSON Manual Config terlebih dahulu.', 'error');
    return;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    setManualConfigStatus(`Format JSON belum valid: ${err.message}`, 'error');
    return;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    setManualConfigStatus('Manual Config harus berupa objek JSON { ... }.', 'error');
    return;
  }

  if (Array.isArray(parsed.data)) {
    const listModels = [...new Set(parsed.data.map(item => (typeof item === 'string' ? item : item?.id || item?.name || '')).map(s => String(s).trim()).filter(Boolean))];
    if (!listModels.length) {
      setManualConfigStatus('Daftar model pada JSON kosong.', 'error');
      return;
    }
    discoveredModels = listModels;
    if (!modelInput.value.trim() || modelInput.value.trim() === 'provider/model-id') {
      modelInput.value = listModels[0];
    }
    if (!['9router', 'ollama', 'custom'].includes(providerSelect.value)) {
      providerSelect.value = '9router';
    }
    applyProviderUi(false);
    savePreferences();
    setManualConfigStatus(`${listModels.length} model dimuat dari JSON /v1/models.`, 'ok');
    showToast(`${listModels.length} model berhasil diterapkan.`);
    return;
  }

  let providerKey = '';
  let entry = null;
  if (parsed.provider && typeof parsed.provider === 'object' && !Array.isArray(parsed.provider)) {
    const entries = Object.entries(parsed.provider);
    const preferred = entries.find(([k]) => k.toLowerCase() === '9router') || entries[0];
    if (preferred) [providerKey, entry] = preferred;
  } else if (parsed.options || parsed.models || parsed.baseURL || parsed.baseUrl) {
    entry = parsed;
    providerKey = String(parsed.id || parsed.name || '').trim();
  }

  const rawBaseUrl = String(
    entry?.options?.baseURL
    || entry?.options?.baseUrl
    || entry?.baseURL
    || entry?.baseUrl
    || parsed.baseURL
    || parsed.baseUrl
    || '',
  ).trim();
  const rawApiKey = String(
    entry?.options?.apiKey
    || entry?.options?.api_key
    || entry?.apiKey
    || entry?.api_key
    || parsed.apiKey
    || parsed.api_key
    || '',
  ).trim();

  const looksLike9Router = providerKey.toLowerCase() === '9router'
    || /9router/i.test(String(parsed.model || ''))
    || /:20128\b/.test(rawBaseUrl);
  const targetProvider = looksLike9Router ? '9router' : 'custom';
  const normalizedBase = normalizeProviderBaseUrl(targetProvider, rawBaseUrl || PROVIDER_INFO[targetProvider].base);

  const collectedModels = [];
  if (entry?.models && typeof entry.models === 'object' && !Array.isArray(entry.models)) {
    for (const [key, val] of Object.entries(entry.models)) {
      collectedModels.push(stripProviderPrefix(key, providerKey));
      if (val && typeof val === 'object' && val.id) collectedModels.push(stripProviderPrefix(val.id, providerKey));
    }
  } else if (Array.isArray(entry?.models)) {
    for (const item of entry.models) {
      collectedModels.push(stripProviderPrefix(typeof item === 'string' ? item : item?.id || item?.name, providerKey));
    }
  }
  if (parsed.model) collectedModels.push(stripProviderPrefix(parsed.model, providerKey));
  if (parsed.defaultModel) collectedModels.push(stripProviderPrefix(parsed.defaultModel, providerKey));
  if (parsed.agent && typeof parsed.agent === 'object') {
    for (const agentCfg of Object.values(parsed.agent)) {
      if (agentCfg?.model) collectedModels.push(stripProviderPrefix(agentCfg.model, providerKey));
    }
  }

  const uniqueModels = [...new Set(collectedModels.filter(Boolean))];
  const realModels = uniqueModels.filter(id => id !== 'provider/model-id');
  const onlyPlaceholder = uniqueModels.length > 0 && realModels.length === 0;

  providerSelect.value = targetProvider;
  baseUrlInput.value = normalizedBase;
  if (rawApiKey) apiKeyInput.value = rawApiKey;
  discoveredModels = realModels;
  if (realModels.length) {
    const preferredTop = stripProviderPrefix(parsed.model || parsed.defaultModel || '', providerKey);
    modelInput.value = (preferredTop && preferredTop !== 'provider/model-id') ? preferredTop : realModels[0];
  } else if (onlyPlaceholder) {
    modelInput.value = 'provider/model-id';
  }
  applyProviderUi(false);
  savePreferences();

  const summaryParts = [];
  if (normalizedBase) summaryParts.push(`Base URL: ${normalizedBase}`);
  if (rawApiKey) summaryParts.push('API Key terpasang di sesi aktif');
  if (realModels.length) summaryParts.push(`Model: ${modelInput.value}`);
  else if (onlyPlaceholder) summaryParts.push('Mencoba memuat model asli dari /v1/models (karena JSON masih berisi placeholder "provider/model-id")');

  setManualConfigStatus(summaryParts.join(' · '), onlyPlaceholder ? '' : 'ok');
  showToast('Manual Config diterapkan.');
  await fetchProviderModels(true);
}

function syncTopModel() {
  const provider = PROVIDER_INFO[providerSelect.value] || PROVIDER_INFO['afes-free'];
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
  $('#studio-connect').innerHTML = online
    ? `${msIcon('link_off')} Putuskan Roblox Studio`
    : connecting
      ? `${msIcon('sync')} Menghubungkan…`
      : `${msIcon('link')} Hubungkan Roblox Studio`;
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
    grid.innerHTML = `<div class="tools-empty"><span>${msIcon('extension')}</span><strong>Tool akan muncul setelah Studio terhubung</strong><small>Setiap koneksi memuat tool terbaru yang disediakan Roblox Studio.</small></div>`;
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
    content.innerHTML = `<div class="tree-empty"><span>${msIcon('deployed_code')}</span><strong>Belum terhubung</strong><p>Hubungkan Roblox Studio untuk memuat Explorer, Console, dan status game di sini.</p><button id="side-connect">Hubungkan Studio <span>${msIcon('arrow_outward')}</span></button></div>`;
    $('#console-error-count').textContent = '0';
    $('#console-warning-count').textContent = '0';
    $('#console-output-count').textContent = '0';
    return;
  }
  if (studioTab === 'explorer') {
    const sessionsHtml = studioSessions.length
      ? studioSessions.map((studio, index) => `<div class="studio-session-row"><span class="tree-caret">${msIcon(index === 0 ? 'expand_more' : 'chevron_right')}</span><span class="tree-studio-icon">${msIcon('deployed_code')}</span><div><strong>${escapeHtml(studio.name || `Studio ${index + 1}`)}</strong><small>${escapeHtml(studio.mode || 'Edit')}${studio.placeId ? ` · Place ${escapeHtml(studio.placeId)}` : ''}</small></div><span class="tree-live-dot"></span></div>`).join('')
      : `<div class="studio-session-row"><span class="tree-caret">${msIcon('expand_more')}</span><span class="tree-studio-icon">${msIcon('deployed_code')}</span><div><strong>Roblox Studio</strong><small>MCP aktif · menunggu sesi</small></div><span class="tree-live-dot"></span></div>`;
    content.innerHTML = `<div class="tree-section-label">SESI TERHUBUNG <span>${studioSessions.length}</span></div>${sessionsHtml}<div class="tree-context-note"><span>${msIcon('auto_awesome')}</span><p>Minta AFES membaca struktur game atau Explorer. Perubahan Studio muncul melalui tool MCP.</p></div><button class="tree-action" data-view="studio">Lihat semua tool MCP <span>${msIcon('arrow_outward')}</span></button>`;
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
    content.innerHTML = filteredEvents.length ? filteredEvents.map(event => `<div class="console-row ${event.ok ? (event.warning ? 'console-warning' : '') : 'console-error'}"><span class="console-time">${event.warning ? 'WARNING' : event.ok ? 'INFO' : 'ERROR'}</span><span class="console-message"><strong>${escapeHtml(event.name)}</strong><small>${escapeHtml(event.summary || 'Tool selesai')}</small></span></div>`).join('') : `<div class="console-empty"><span>${msIcon('terminal')}</span><strong>` + (events.length ? 'Tidak ada hasil pada filter ini' : 'Belum ada aktivitas tool') + '</strong><p>' + (events.length ? 'Pilih filter lain untuk melihat aktivitas MCP.' : 'Output panggilan MCP AFES muncul setelah AI menggunakan tool.') + '</p></div>';
  } else {
    const uiTools = (mcpStatus.tools || []).filter(tool => /ui|input|device|screen|gui/i.test(`${tool.name} ${tool.description || ''}`));
    $('#console-error-count').textContent = '0';
    $('#console-warning-count').textContent = '0';
    $('#console-output-count').textContent = String(uiTools.length);
    content.innerHTML = `<div class="ui-style-head"><span class="ui-style-glyph">${msIcon('palette')}</span><div><strong>Gaya UI AFES</strong><small>Silver · Black · Sparkle</small></div></div><div class="ui-style-swatches"><i></i><i></i><i></i><i></i></div><div class="tree-section-label">TOOL TERKAIT UI <span>${uiTools.length}</span></div>${uiTools.length ? uiTools.map(tool => `<div class="side-tool-row"><span>${msIcon('build')}</span><strong>${escapeHtml(tool.name)}</strong></div>`).join('') : '<div class="console-empty small-empty"><p>Belum ada tool UI khusus yang diumumkan server MCP.</p></div>'}<div class="tree-context-note"><span>${msIcon('auto_awesome')}</span><p>AFES memakai 51 skill Roblox untuk membantu merancang UI responsif dan mudah dibaca.</p></div>`;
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
    list.innerHTML = `<div class="trash-empty"><span>${msIcon('delete_outline')}</span><strong>Sampah kosong</strong><p>Percakapan yang dihapus akan tersedia di sini selama 30 hari.</p></div>`;
    $('#trash-empty-button').disabled = true;
    return;
  }
  $('#trash-empty-button').disabled = false;
  list.innerHTML = trashSessions.map(session => {
    const deletedAt = Date.parse(session.deletedAt || '');
    const remaining = Number.isFinite(deletedAt) ? Math.max(0, 30 - Math.floor((Date.now() - deletedAt) / 86400000)) : 30;
    const count = Array.isArray(session.messages) ? session.messages.length : 0;
    return `<article class="trash-row"><div class="trash-row-icon">${msIcon('chat_bubble_outline')}</div><div class="trash-row-copy"><strong>${escapeHtml(session.title || 'Percakapan tanpa judul')}</strong><small>${count} pesan · ${remaining} hari tersisa</small></div><button class="outline-button trash-restore" data-trash-restore="${escapeHtml(session.id)}">Pulihkan</button><button class="trash-purge" data-trash-purge="${escapeHtml(session.id)}" title="Hapus permanen" aria-label="Hapus permanen">${msIcon('close')}</button></article>`;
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
    list.innerHTML = '<div class="session-empty">Belum ada percakapan.<br>Klik ikon folder di atas untuk impor atau mulai chat baru.</div>';
    return;
  }
  const query = ($('#conversation-search')?.value || '').trim().toLowerCase();
  const filtered = sessions.filter(session => String(session.title || '').toLowerCase().includes(query));
  list.innerHTML = filtered.length ? filtered.map(session => `<div class="session-entry ${session.id === activeSessionId ? 'selected' : ''}" data-session="${escapeHtml(session.id)}"><span class="entry-icon">${msIcon('chat_bubble_outline')}</span><span class="entry-title">${escapeHtml(session.title || 'Percakapan baru')}</span><button class="session-delete" data-delete-session="${escapeHtml(session.id)}" title="Hapus percakapan" aria-label="Hapus percakapan">${msIcon('close')}</button></div>`).join('') : '<div class="session-empty">Percakapan tidak ditemukan.</div>';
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

function renderComposerAttachments() {
  const host = $('#composer-attachments');
  if (!host) return;
  if (!pendingAttachments.length) {
    host.classList.add('hidden');
    host.innerHTML = '';
    return;
  }
  host.classList.remove('hidden');
  host.innerHTML = pendingAttachments.map(att => `<span class="attachment-chip">${msIcon('attach_file')}<strong>${escapeHtml(att.name)}</strong><small>${Math.max(1, Math.round(att.size / 1024))} KB</small><button type="button" data-remove-attachment="${escapeHtml(att.id)}" aria-label="Hapus lampiran">${msIcon('close')}</button></span>`).join('');
}

async function handleAttachmentFiles(fileList) {
  const picked = [...(fileList || [])];
  for (const file of picked) {
    if (pendingAttachments.length >= 5) {
      showToast('Maksimal 5 lampiran per pesan.');
      break;
    }
    if (file.size > 200_000) {
      showToast(`"${file.name}" melebihi 200 KB.`);
      continue;
    }
    const content = await file.text();
    pendingAttachments.push({
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      name: String(file.name || 'lampiran.txt').slice(0, 120),
      size: file.size,
      content: content.slice(0, 40_000),
    });
  }
  renderComposerAttachments();
}

function createMessageElement(message) {
  const role = message.role === 'user' ? 'user' : 'assistant';
  const row = document.createElement('article');
  row.className = `message-item ${role}`;
  const avatar = role === 'assistant' ? msIcon('auto_awesome') : 'A';
  const roleName = role === 'assistant' ? 'ROBLOX AI' : 'ANDA';
  const body = role === 'user' ? escapeHtml(message.content || '').replace(/\n/g, '<br>') : formatAssistantText(message.content || '');
  const attachmentsHtml = Array.isArray(message.attachments) && message.attachments.length
    ? `<div class="message-attachments">${message.attachments.map(att => `<span class="attachment-chip is-sent">${msIcon('attach_file')}<strong>${escapeHtml(att.name || 'lampiran')}</strong></span>`).join('')}</div>`
    : '';
  row.innerHTML = `<div class="message-avatar">${avatar}</div><div class="message-body"><div class="message-role">${roleName}</div>${attachmentsHtml}<div class="message-content">${body}</div>${message.error ? `<div class="message-error">${escapeHtml(message.error)}</div>` : ''}${message.events?.length ? `<div class="tool-events">${message.events.map(event => `<span class="tool-event ${event.ok ? '' : 'fail'}" title="${escapeHtml(event.summary || '')}">${msIcon('extension')} <span>${escapeHtml(event.name)}</span>${msIcon(event.ok ? 'check' : 'error_outline')}</span>`).join('')}</div>` : ''}</div>`;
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

function buildBrowserSystemPrompt(skillIds, memory, permissionMode) {
  const selectedIds = new Set(Array.isArray(skillIds) ? skillIds : []);
  const selectedSkills = skillCatalog.filter(skill => selectedIds.has(skill.id));
  const lines = [
    'Kamu adalah asisten AI khusus Roblox Studio. Jawab dalam bahasa Indonesia kecuali pengguna meminta bahasa lain.',
    'Buat saran dan kode Luau yang jelas, aman, siap disesuaikan, dan menyebutkan lokasi penempatan script (mis. ServerScriptService atau StarterPlayerScripts) bila relevan.',
    'Pisahkan logika server dan client dengan benar. Validasi input RemoteEvent/RemoteFunction di server, batasi data persisten, dan hindari pola deprecated.',
    permissionMode === 'plan'
      ? 'Mode rencana aktif. Berikan rencana langkah demi langkah.'
      : 'Tool Roblox MCP hanya aktif saat menjalankan AFES di komputer lokal bersama Roblox Studio. Berikan panduan/kode saja tanpa mengklaim telah mengubah Studio.',
  ];
  if (memory) lines.push(`\nMemori lokal pengguna:\n${String(memory).slice(0, 12000)}`);
  if (selectedSkills.length) {
    lines.push('\nSkill Roblox yang dipilih:');
    for (const skill of selectedSkills) lines.push(`\n## ${skill.name}\n${skill.prompt}`);
  }
  return lines.join('\n');
}

async function sendDirectLoopbackChat({ provider, baseUrl, model, key, prompt, attachments, history, skillIds, memory, permissionMode }) {
  const normalizedModel = provider === '9router' && String(model).startsWith('9router/')
    ? String(model).slice('9router/'.length).trim()
    : String(model).trim();
  if (provider === '9router' && normalizedModel === 'provider/model-id') {
    throw new Error('Model masih berisi contoh "provider/model-id". Buka Pengaturan → Agent lalu klik "Muat model" atau isi ID model asli dari 9Router (mis. cc/claude-sonnet-4-5).');
  }
  const effectivePrompt = attachments.length
    ? `${prompt}\n\n[LAMPIRAN PENGGUNA]\n${attachments.map(att => `--- ${att.name} ---\n${att.content}`).join('\n\n')}`
    : prompt;
  const messages = [
    { role: 'system', content: buildBrowserSystemPrompt(skillIds, memory, permissionMode) },
    ...(Array.isArray(history) ? history.filter(item => ['user', 'assistant'].includes(item.role)).slice(-30) : []),
    { role: 'user', content: effectivePrompt },
  ];
  const headers = { 'content-type': 'application/json' };
  if (key) headers.authorization = `Bearer ${key}`;
  let response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: normalizedModel, messages }),
    });
  } catch {
    throw new Error(`Tidak bisa terhubung ke ${baseUrl} dari browser. Pastikan 9Router aktif di PC Anda dan mengizinkan CORS, atau isi Base URL dengan URL tunnel HTTPS (Cloudflare Tunnel / ngrok).`);
  }
  const raw = await response.text();
  let data = {};
  try { data = JSON.parse(raw); } catch { data = { raw }; }
  if (!response.ok) {
    const msg = data?.error?.message || data?.message || data?.raw || `HTTP ${response.status}`;
    throw new Error(String(msg).slice(0, 600));
  }
  const answer = data?.choices?.[0]?.message?.content;
  if (answer == null) throw new Error('Provider tidak mengembalikan jawaban.');
  return { answer: String(answer), events: [] };
}

async function sendMessage() {
  if (chatBusy) return;
  const prompt = $('#prompt-input').value.trim();
  if (!prompt) return;
  if (!modelInput.value.trim()) { openSettings('agent'); showToast('Pilih ID model terlebih dahulu.'); return; }
  const normalizedBaseUrl = normalizeProviderBaseUrl(providerSelect.value, baseUrlInput.value);
  if (normalizedBaseUrl && baseUrlInput.value.trim() !== normalizedBaseUrl) {
    baseUrlInput.value = normalizedBaseUrl;
  }
  const settings = { provider: providerSelect.value, model: modelInput.value.trim(), key: apiKeyInput.value, baseUrl: normalizedBaseUrl };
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
  const messageAttachments = pendingAttachments.map(({ name, size, content }) => ({ name, size, content }));
  const userMessage = {
    role: 'user',
    content: prompt,
    ...(messageAttachments.length ? { attachments: messageAttachments } : {}),
    at: new Date().toISOString(),
  };
  session.messages = [...(session.messages || []), userMessage];
  if (session.messages.filter(item => item.role === 'user').length === 1) session.title = makeTitle(prompt);
  $('#prompt-input').value = '';
  pendingAttachments = [];
  renderComposerAttachments();
  resizePrompt();
  renderMessages(session.messages);
  renderSessionList();
  setBusy(true, allowMcp ? 'AI bekerja dengan Roblox Studio' : appearancePrefs.securityMode === 'plan' ? 'AI menyusun rencana' : 'AI sedang berpikir');
  await persistActiveSession();
  try {
    const useDirectLoopback = !isPageLocalhost()
      && ['9router', 'ollama', 'custom'].includes(settings.provider)
      && isLoopbackUrl(settings.baseUrl || PROVIDER_INFO[settings.provider]?.base);
    const result = useDirectLoopback
      ? await sendDirectLoopbackChat({
          provider: settings.provider,
          baseUrl: settings.baseUrl || PROVIDER_INFO[settings.provider].base,
          model: settings.model,
          key: settings.key.trim(),
          prompt,
          attachments: messageAttachments,
          history: oldHistory,
          skillIds: skillSelection,
          memory: memoryContextForChat(),
          permissionMode: appearancePrefs.securityMode,
        })
      : await api('/api/chat', {
          method: 'POST',
          body: JSON.stringify({
            ...settings,
            prompt,
            attachments: messageAttachments,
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

function safeAvatarUrl(url) {
  const value = String(url || '').trim();
  if (!value) return '';
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' && parsed.hostname === 'cdn.discordapp.com') return parsed.toString();
  } catch {}
  return '';
}

function setDiscordAuthMessage(message, kind = '') {
  const status = $('#discord-auth-message');
  if (!status) return;
  const text = String(message || '').trim();
  status.textContent = text;
  status.className = `google-auth-message ${kind}${text ? '' : ' hidden'}`.trim();
}

let discordAwaitingBrowserReturn = false;
let discordSetupToggledByConfig = null;
let discordShowFullTabFallback = false;

function isInIframe() {
  try { return window.self !== window.top; } catch { return true; }
}

function isValidDiscordAuthUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    return parsed.protocol === 'https:' && parsed.hostname === 'discord.com';
  } catch {
    return false;
  }
}

function hideDiscordDirectLink() {
  const link = $('#discord-direct-link');
  if (!link) return;
  link.classList.add('hidden');
  link.removeAttribute('href');
}

function stopDiscordPolling() {
  if (discordPollTimer !== null) {
    window.clearInterval(discordPollTimer);
    discordPollTimer = null;
  }
}

async function finishDiscordLoginIfConnected() {
  const connected = await refreshDiscordStatus();
  if (!connected) return false;
  stopDiscordPolling();
  discordPopup = null;
  discordConnecting = false;
  discordAwaitingBrowserReturn = false;
  hideDiscordDirectLink();
  closeModal('discord-auth-modal');
  await Promise.all([loadSessions(), loadTrash()]);
  showToast(`Masuk sebagai ${discordUser.globalName || discordUser.username}`);
  return true;
}

function updateDiscordUi() {
  const signedIn = Boolean(discordUser?.id);
  const inIframe = isInIframe();
  const loginPill = $('#discord-login-open');
  if (loginPill) {
    loginPill.classList.toggle('signed-in', signedIn);
    $('#discord-login-label').textContent = signedIn ? (discordUser.globalName || discordUser.username) : 'Masuk Discord';
    const badge = $('.discord-badge-icon', loginPill);
    if (badge) {
      const avatarUrl = signedIn ? safeAvatarUrl(discordUser.avatarUrl) : '';
      badge.innerHTML = avatarUrl ? `<img src="${escapeHtml(avatarUrl)}" alt="">` : DISCORD_SVG_ICON;
    }
  }
  const signedOutEl = $('#discord-signed-out');
  const signedInEl = $('#discord-signed-in');
  if (signedOutEl) signedOutEl.classList.toggle('hidden', signedIn);
  if (signedInEl) signedInEl.classList.toggle('hidden', !signedIn);
  const callbackInput = $('#discord-callback-url');
  if (callbackInput) callbackInput.value = `${window.location.origin}/auth/callback`;
  const statusBox = $('#discord-config-status');
  const activeAuthMsg = String($('#discord-auth-message')?.textContent || '').trim();
  if (statusBox) {
    const hideBox = discordConfigured || Boolean(activeAuthMsg);
    statusBox.className = `discord-status-box ${hideBox ? 'hidden ready' : 'missing'}`;
    statusBox.textContent = hideBox
      ? ''
      : 'DISCORD_CLIENT_ID & DISCORD_CLIENT_SECRET belum diisi di panel luar Google AI Studio → Settings (⚙) → Secrets.';
  }
  const setupDetails = $('#discord-setup-details');
  if (setupDetails) {
    setupDetails.classList.toggle('hidden', discordConfigured);
    if (discordSetupToggledByConfig !== discordConfigured) {
      setupDetails.open = !discordConfigured;
      discordSetupToggledByConfig = discordConfigured;
    }
  }
  const browserNote = $('#discord-browser-note');
  if (browserNote) {
    browserNote.textContent = inIframe
      ? 'Halaman izin Discord dibuka di tab browser baru, lalu otomatis kembali ke AFES STUDIO.'
      : 'Halaman izin Discord dibuka langsung di browser ini, lalu kembali otomatis setelah disetujui.';
  }
  const openAppTab = $('#discord-open-app-tab');
  if (openAppTab) {
    if (inIframe && discordShowFullTabFallback) {
      openAppTab.href = window.location.href;
      openAppTab.classList.remove('hidden');
    } else {
      openAppTab.classList.add('hidden');
    }
  }
  const signinButton = $('#discord-signin-button');
  if (signinButton) {
    signinButton.disabled = discordConnecting;
    const labelSpan = $('span', signinButton);
    if (labelSpan) labelSpan.textContent = discordConnecting ? 'Membuka browser…' : 'Masuk dengan Discord';
  }
  if (signedIn) {
    $('#discord-user-name').textContent = discordUser.globalName || discordUser.username || 'Akun Discord';
    $('#discord-user-handle').textContent = discordUser.username ? `@${discordUser.username}` : '';
    $('#discord-user-email').textContent = discordUser.email || '';
    const avatarHost = $('#discord-user-avatar');
    const avatarUrl = safeAvatarUrl(discordUser.avatarUrl);
    if (avatarHost) {
      if (avatarUrl) avatarHost.innerHTML = `<img src="${escapeHtml(avatarUrl)}" alt="">`;
      else avatarHost.textContent = String(discordUser.globalName || discordUser.username || 'D').trim().charAt(0).toUpperCase();
    }
  }
  if (!$('#settings-modal').classList.contains('hidden')) renderSettingsState();
}

async function refreshDiscordStatus() {
  try {
    const data = await api('/api/auth/status');
    discordConfigured = Boolean(data.configured);
    if (data.redirectUri) discordRedirectUri = data.redirectUri;
    discordUser = data.connected ? data.user : null;
  } catch {
    discordUser = null;
  }
  updateDiscordUi();
  return Boolean(discordUser);
}

function openDiscordAuth() {
  setDiscordAuthMessage('');
  hideDiscordDirectLink();
  discordShowFullTabFallback = false;
  discordSetupToggledByConfig = null;
  updateDiscordUi();
  openModal('discord-auth-modal');
  refreshDiscordStatus();
}

async function copyDiscordCallbackUrl() {
  const value = `${window.location.origin}/auth/callback`;
  try {
    await navigator.clipboard.writeText(value);
    showToast('Redirect URI berhasil disalin.');
  } catch {
    showToast('Salin Redirect URI secara manual dari kolom.');
  }
}

async function startDiscordLogin() {
  if (discordConnecting) return;
  setDiscordAuthMessage('');
  hideDiscordDirectLink();
  discordShowFullTabFallback = false;
  discordConnecting = true;
  updateDiscordUi();
  try {
    const response = await fetch('/api/auth/url', { credentials: 'include' });
    let data = {};
    try { data = await response.json(); } catch {}
    if (!response.ok || !data.url) {
      throw new Error(data.error || 'Gagal membuat tautan login Discord.');
    }
    if (!isValidDiscordAuthUrl(data.url)) {
      throw new Error('Tautan login Discord tidak valid.');
    }
    if (!isInIframe()) {
      window.location.assign(data.url);
      return;
    }
    // Open Discord in a full browser tab (without noopener so postMessage back to opener works).
    const tab = window.open(data.url, '_blank');
    if (!tab) {
      discordConnecting = false;
      discordAwaitingBrowserReturn = true;
      discordShowFullTabFallback = true;
      updateDiscordUi();
      const link = $('#discord-direct-link');
      if (link) {
        link.href = data.url;
        link.classList.remove('hidden');
      }
      setDiscordAuthMessage('Browser menahan pembukaan tab otomatis. Klik tombol "Buka Halaman Login Discord di Browser" di atas.', 'error');
      return;
    }
    discordPopup = tab;
    discordAwaitingBrowserReturn = true;
    stopDiscordPolling();
    discordPollTimer = window.setInterval(async () => {
      if (!tab.closed) return;
      stopDiscordPolling();
      discordPopup = null;
      discordConnecting = false;
      discordAwaitingBrowserReturn = false;
      const done = await finishDiscordLoginIfConnected();
      if (!done) updateDiscordUi();
    }, 500);
  } catch (error) {
    discordConnecting = false;
    discordAwaitingBrowserReturn = false;
    discordShowFullTabFallback = isInIframe();
    updateDiscordUi();
    setDiscordAuthMessage(error.message || 'Gagal memulai login Discord.', 'error');
  }
}

async function handleDiscordBrowserReturn() {
  if (!discordAwaitingBrowserReturn || discordUser?.id) return;
  const done = await finishDiscordLoginIfConnected();
  if (!done && discordConnecting && (!discordPopup || discordPopup.closed)) {
    discordConnecting = false;
    updateDiscordUi();
  } else if (!done) {
    discordConnecting = false;
    updateDiscordUi();
  }
}

function handleOAuthMessage(event) {
  if (event.origin !== window.location.origin) return;
  if (!discordPopup || event.source !== discordPopup) return;
  if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
    stopDiscordPolling();
    discordPopup = null;
    discordConnecting = false;
    discordAwaitingBrowserReturn = false;
    finishDiscordLoginIfConnected();
  } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
    stopDiscordPolling();
    discordPopup = null;
    discordConnecting = false;
    discordAwaitingBrowserReturn = false;
    updateDiscordUi();
    setDiscordAuthMessage(event.data.error || 'Login Discord dibatalkan atau gagal.', 'error');
  }
}

async function logoutDiscord() {
  try {
    await api('/api/auth/logout', { method: 'POST' });
    discordUser = null;
    activeSessionId = null;
    updateDiscordUi();
    await Promise.all([loadSessions(), loadTrash()]);
    showToast('Anda keluar dari akun Discord.');
  } catch (error) {
    showToast(error.message || 'Gagal keluar dari akun Discord.');
  }
}

function openModal(id) {
  $(`#${id}`).classList.remove('hidden');
  if (id === 'settings-modal') setSettingsPage('prep');
}
function closeModal(id) {
  $(`#${id}`).classList.add('hidden');
  if (id === 'discord-auth-modal') hideDiscordDirectLink();
}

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
  $('#history-folder-open').addEventListener('click', () => openDataFolderModal('threads'));
  $('#history-refresh').addEventListener('click', loadSessions);
  $('#attach-file-button').addEventListener('click', () => $('#attachment-input').click());
  $('#attachment-input').addEventListener('change', event => {
    handleAttachmentFiles(event.target.files);
    event.target.value = '';
  });
  $('#composer-attachments').addEventListener('click', event => {
    const remove = event.target.closest('[data-remove-attachment]');
    if (!remove) return;
    pendingAttachments = pendingAttachments.filter(item => item.id !== remove.dataset.removeAttachment);
    renderComposerAttachments();
  });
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
  $('#discord-login-open').addEventListener('click', openDiscordAuth);
  $('#theme-toggle').addEventListener('click', () => applyTheme(appTheme === 'dark' ? 'light' : 'dark'));
  $('#discord-copy-callback').addEventListener('click', copyDiscordCallbackUrl);
  $('#discord-signin-button').addEventListener('click', startDiscordLogin);
  $('#discord-logout').addEventListener('click', logoutDiscord);
  window.addEventListener('message', handleOAuthMessage);
  window.addEventListener('focus', handleDiscordBrowserReturn);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') handleDiscordBrowserReturn();
  });
  $('#discord-direct-link').addEventListener('click', () => {
    discordAwaitingBrowserReturn = true;
    setDiscordAuthMessage('Menyelesaikan login di tab browser Discord. Kembali ke tab ini setelah menyetujui.', '');
  });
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
    if (action.dataset.settingsAction === 'discord') { openDiscordAuth(); return; }
    if (action.dataset.settingsAction === 'agent') { setSettingsPage('agent'); return; }
    if (action.dataset.settingsAction === 'studio') { closeModal('settings-modal'); goToView('studio'); return; }
    if (action.dataset.settingsAction === 'skills') { closeModal('settings-modal'); $('#skills-open').click(); return; }
    if (action.dataset.settingsAction === 'chat') { closeModal('settings-modal'); goToView('chat'); }
  });
  $('#settings-account-login').addEventListener('click', openDiscordAuth);
  $('#settings-account-logout').addEventListener('click', logoutDiscord);
  $('#about-check-update').addEventListener('click', () => checkAppUpdateFromAbout(false));
  $('#about-open-folder').addEventListener('click', () => openDataFolderModal('profile'));
  $('#memory-open-folder').addEventListener('click', () => openDataFolderModal('threads'));
  $('#account-open-folder').addEventListener('click', () => openDataFolderModal('threads'));
  $('#folder-import-btn').addEventListener('click', () => $('#folder-import-input').click());
  $('#folder-import-input').addEventListener('change', event => {
    importDataFolderFiles(event.target.files);
    event.target.value = '';
  });
  $('#folder-download-zip').addEventListener('click', downloadDataFolderZip);
  $('#folder-save-local').addEventListener('click', saveDataFolderToPc);
  $('#folder-tree-list').addEventListener('click', event => {
    const item = event.target.closest('[data-folder-file]');
    if (!item || !currentFolderBundle) return;
    const match = (currentFolderBundle.files || []).find(f => f.path === item.dataset.folderFile);
    if (!match) return;
    $$('#folder-tree-list .folder-item-row').forEach(btn => btn.classList.toggle('active', btn === item));
    $('#folder-file-preview').textContent = match.content || '';
  });
  $('#about-reset-appearance').addEventListener('click', resetAppearanceToDefault);
  $$('[data-license]').forEach(btn => btn.addEventListener('click', () => openLicenseModal(btn.dataset.license)));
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
  $('#settings-done').addEventListener('click', () => { savePreferences(); closeModal('settings-modal'); });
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
  providerSelect.addEventListener('change', () => {
    apiKeyInput.value = '';
    applyProviderUi(true);
    savePreferences();
    if (providerSelect.value === '9router') fetchProviderModels(true);
  });
  modelInput.addEventListener('input', () => {
    syncTopModel();
    renderDiscoveredModels();
    savePreferences();
  });
  baseUrlInput.addEventListener('input', () => {
    updateRouterDashboardLink();
    savePreferences();
  });
  baseUrlInput.addEventListener('blur', () => {
    const normalized = normalizeProviderBaseUrl(providerSelect.value, baseUrlInput.value);
    if (normalized && baseUrlInput.value.trim() !== normalized) {
      baseUrlInput.value = normalized;
      updateRouterDashboardLink();
      savePreferences();
    }
  });
  $('#fetch-models-button')?.addEventListener('click', () => fetchProviderModels(false));
  $('#discovered-models-list')?.addEventListener('click', event => {
    const chip = event.target.closest('[data-pick-model]');
    if (!chip) return;
    modelInput.value = chip.dataset.pickModel;
    syncTopModel();
    renderDiscoveredModels();
    savePreferences();
    showToast(`Model dipilih: ${modelInput.value}`);
  });
  $('#apply-manual-config')?.addEventListener('click', applyManualConfigJson);
  $('#copy-cloudflared-cmd')?.addEventListener('click', async () => {
    const cmd = 'cloudflared tunnel --url http://localhost:20128';
    try {
      await navigator.clipboard.writeText(cmd);
      showToast('Perintah tunnel disalin.');
    } catch {
      showToast('Salin perintah: ' + cmd);
    }
  });
  $('#clear-manual-config')?.addEventListener('click', () => {
    const input = $('#manual-config-input');
    if (input) input.value = '';
    setManualConfigStatus('');
  });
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
  $('#about-install-pc')?.addEventListener('click', () => openInstallPcModal());
  $('#install-app-button')?.addEventListener('click', () => {
    if (deferredInstallPrompt) triggerPwaInstall();
    else openInstallPcModal();
  });
  $('#pwa-direct-install')?.addEventListener('click', triggerPwaInstall);
  $('#download-pc-package')?.addEventListener('click', () => {
    showToast('Mengunduh AFES-STUDIO-PC.zip…');
  });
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

function isStandaloneMode() {
  return appInstalledState
    || window.matchMedia?.('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
}

function isIOSDevice() {
  return /iphone|ipad|ipod/.test(navigator.userAgent.toLowerCase());
}

function updateOnlineIndicator() {
  const banner = $('#offline-indicator');
  if (!banner) return;
  banner.classList.toggle('hidden', navigator.onLine !== false);
}

function updateInstallUi() {
  const standalone = isStandaloneMode();
  const titlebarBtn = $('#install-app-button');
  const titlebarLabel = $('#install-app-label');
  if (titlebarBtn) {
    titlebarBtn.classList.toggle('hidden', standalone);
    titlebarBtn.classList.toggle('is-ready', Boolean(deferredInstallPrompt));
    if (titlebarLabel) titlebarLabel.textContent = deferredInstallPrompt ? 'Pasang Aplikasi' : 'Pasang di PC';
  }

  const directBtn = $('#pwa-direct-install');
  const openTabLink = $('#pwa-open-tab-link');
  const doneBadge = $('#pwa-already-installed');
  const tipEl = $('#pwa-browser-tip');

  if (directBtn) directBtn.classList.toggle('hidden', standalone || !deferredInstallPrompt);
  if (openTabLink) {
    openTabLink.href = window.location.href;
    openTabLink.classList.toggle('hidden', standalone || Boolean(deferredInstallPrompt) || !isInIframe());
  }
  if (doneBadge) doneBadge.classList.toggle('hidden', !standalone);

  if (tipEl) {
    if (standalone) {
      tipEl.textContent = 'AFES STUDIO sudah berjalan sebagai aplikasi desktop terpasang. Anda tetap bisa mengunduh paket lokal di bawah bila ingin menghubungkan 9Router atau Roblox Studio MCP.';
    } else if (isIOSDevice()) {
      tipEl.innerHTML = 'Di iPhone/iPad Safari: ketuk tombol <b>Bagikan (Share)</b> lalu pilih <b>Tambah ke Layar Utama (Add to Home Screen)</b>.';
    } else if (isInIframe()) {
      tipEl.innerHTML = 'Anda sedang membuka preview di dalam Google AI Studio. Klik <b>Buka Tab Penuh untuk Pasang</b> dulu agar tombol pasang Chrome/Edge aktif otomatis.';
    } else if (deferredInstallPrompt) {
      tipEl.textContent = 'Browser siap memasang AFES STUDIO ke Desktop / Start Menu Anda. Tekan tombol di atas.';
    } else {
      tipEl.innerHTML = 'Di Chrome atau Edge, klik ikon <b>Pasang (⊕)</b> di ujung kanan address bar, atau menu <b>⋮ → Simpan dan bagikan → Pasang halaman sebagai aplikasi</b>.';
    }
  }
}

function openInstallPcModal() {
  updateInstallUi();
  openModal('install-pc-modal');
}

async function triggerPwaInstall() {
  if (!deferredInstallPrompt) {
    openInstallPcModal();
    return false;
  }
  try {
    await deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    if (choice?.outcome === 'accepted') {
      appInstalledState = true;
      deferredInstallPrompt = null;
      updateInstallUi();
      closeModal('install-pc-modal');
      showToast('AFES STUDIO sedang dipasang ke PC Anda.');
      return true;
    }
  } catch {}
  updateInstallUi();
  return false;
}

function setupPwaInstall() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    updateInstallUi();
  });
  window.addEventListener('appinstalled', () => {
    appInstalledState = true;
    deferredInstallPrompt = null;
    updateInstallUi();
    showToast('AFES STUDIO berhasil dipasang di perangkat ini.');
  });
  window.addEventListener('online', updateOnlineIndicator);
  window.addEventListener('offline', updateOnlineIndicator);
  updateOnlineIndicator();
  updateInstallUi();
}

async function initialize() {
  setupEvents();
  setupPwaInstall();
  loadTheme();
  loadPreferences();
  loadMemoryNotes();
  try {
    const status = await api('/api/status');
    freeAiReady = Boolean(status.freeAiReady);
    discordConfigured = Boolean(status.discordConfigured);
    if (status.redirectUri) discordRedirectUri = status.redirectUri;
  } catch {}
  await refreshDiscordStatus();
  try { skillCatalog = await api('/api/skills'); }
  catch (error) { showToast(`Daftar skill belum dimuat: ${error.message}`); }
  renderSkillFilters();
  renderSkillsGrid();
  await Promise.all([loadSessions(), refreshMcpStatus()]);
  updateSkillCount();
  setMcpUi();
  checkAppUpdateFromAbout(true);
}

initialize();

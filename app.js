import { GoogleGenAI, Modality } from '@google/genai';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

marked.setOptions({ breaks: true, gfm: true });

const $ = (id) => document.getElementById(id);
const els = {
  main: $('main'),
  chatView: $('chatView'),
  sidebar: $('sidebar'),
  chatList: $('chatList'),
  homeBtn: $('homeBtn'),
  miniEdit: $('miniEdit'),
  sideNav: $('sideNav'),
  settingsBtn: $('settingsBtn'),
  avatarDot: $('avatarDot'),
  input: $('input'),
  composer: $('composer'),
  chips: $('chips'),
  plusBtn: $('plusBtn'),
  plusMenu: $('plusMenu'),
  uploadBtn: $('uploadBtn'),
  autoBtn: $('autoBtn'),
  autoLabel: $('autoLabel'),
  autoMenu: $('autoMenu'),
  micBtn: $('micBtn'),
  sendBtn: $('sendBtn'),
  fileInput: $('fileInput'),
  settingsModal: $('settingsModal'),
  closeSettings: $('closeSettings'),
  apiKeyInput: $('apiKeyInput'),
  toggleKeyVis: $('toggleKeyVis'),
  thinkingMenuGroup: $('thinkingMenuGroup'),
  thinkingSubWrap: $('thinkingSubWrap'),
  thinkingTrigger: $('thinkingTrigger'),
  systemPromptInput: $('systemPromptInput'),
  connectBtn: $('connectBtn'),
  settingsStatus: $('settingsStatus'),
  searchModal: $('searchModal'),
  searchInput: $('searchInput'),
  searchList: $('searchList'),
  toast: $('toast'),
  dropOverlay: $('dropOverlay'),
};

const LS = {
  settings: 'gl_settings',
  chats: 'gl_chats',
  active: 'gl_active_chat',
};

const MODEL_EXTENDED = 'gemini-3.8-live-extended-thinking';
const MODEL_LIVE = 'gemini-3.8-live';

const MODEL_LABELS = {
  [MODEL_EXTENDED]: 'Gemini 3.8 Live Extended Thinking',
  [MODEL_LIVE]: 'Gemini 3.8 Live',
};

const MODEL_SHORT = {
  [MODEL_EXTENDED]: 'Extended Thinking',
  [MODEL_LIVE]: 'Live',
};

const MAX_TEXT_CHARS = 300000;
const MAX_STORED_FILE_CHARS = 100000;
const MAX_RESEED_CHARS = 180000;
const MAX_CHATS = 30;

const SPARKLE_SVG = `<svg class="assistant-icon" viewBox="0 0 24 24"><defs><linearGradient id="mlg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1ba0e2"/><stop offset="45%" stop-color="#4285f4"/><stop offset="75%" stop-color="#9b72cb"/><stop offset="100%" stop-color="#d96570"/></linearGradient></defs><path fill="url(#mlg)" d="M12 1.5c.6 4.9 2.1 8.1 10.5 10.5-8.4 2.4-9.9 5.6-10.5 10.5C11.4 17.6 9.9 14.4 1.5 12 9.9 9.6 11.4 6.4 12 1.5Z"/></svg>`;
const COPY_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>`;

// ---------- state ----------
let settings = {
  apiKey: '',
  model: MODEL_EXTENDED,
  thinkingLevel: 'high',
  systemPrompt: '',
};
let chats = [];
let activeChatId = null;
let session = null;
let connected = false;
let connecting = false;
let intentionalClose = false;
let reconnectAttempts = 0;
let reconnectTimer = null;
let resumeHandle = null;
let needsReseed = false;
let attachments = [];

// streaming state
let curMsgEl = null;
let curMdEl = null;
let curBuf = '';
let curThinkDetails = null;
let curThinkBody = null;
let curThinkBuf = '';
let thinkingEl = null;
let bgWorkingEl = null;
let connectedAt = 0;
let sawInProgress = false;
let pendingFinalize = false;
let needsTurnSeparator = false;
let renderQueued = false;
let toastTimer = null;

// ---------- helpers ----------
function toast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 3800);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function formatBytes(n) {
  if (!Number.isFinite(n) || n < 1024) return `${n || 0} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function activeChat() {
  return chats.find((c) => c.id === activeChatId) || null;
}

function scrollChat() {
  els.chatView.scrollTop = els.chatView.scrollHeight;
}

function setLayout() {
  const chat = activeChat();
  const isChatting = !!chat && chat.messages.length > 0;
  els.main.classList.toggle('chatting', isChatting);
  document.body.classList.toggle('chatting-body', isChatting);
  setNeonActive(!isChatting);
}

function renderMarkdown(container, markdownText, enhanceCode = true) {
  container.innerHTML = DOMPurify.sanitize(marked.parse(markdownText || ''));
  if (!enhanceCode) {
    if (container.childNodes.length) {
      const caret = document.createElement('span');
      caret.className = 'stream-caret';
      caret.setAttribute('aria-hidden', 'true');
      let host = container;
      while (host.lastElementChild) {
        if (host.lastElementChild.tagName === 'TABLE' || host.lastElementChild.tagName === 'HR') break;
        host = host.lastElementChild;
      }
      host.appendChild(caret);
    }
    return;
  }

  container.querySelectorAll('pre').forEach((pre) => {
    if (pre.parentElement?.classList.contains('code-wrap')) return;
    const code = pre.querySelector('code');
    const langClass = code ? [...code.classList].find((c) => c.startsWith('language-')) : '';
    const lang = langClass ? langClass.replace('language-', '') : 'code';

    const wrap = document.createElement('div');
    wrap.className = 'code-wrap';

    const head = document.createElement('div');
    head.className = 'code-head';
    head.innerHTML = `<span>${escapeHtml(lang)}</span><button class="code-copy" type="button">Copy</button>`;

    head.querySelector('.code-copy').onclick = () => {
      const text = code ? code.textContent : pre.textContent;
      navigator.clipboard.writeText(text || '');
      const btn = head.querySelector('.code-copy');
      btn.textContent = 'Copied!';
      setTimeout(() => { btn.textContent = 'Copy'; }, 1500);
    };

    pre.replaceWith(wrap);
    wrap.appendChild(head);
    wrap.appendChild(pre);
  });
}

// ---------- settings ----------
function syncSelectorUI() {
  els.autoLabel.textContent = MODEL_SHORT[settings.model] || settings.model;
  document.querySelectorAll('#autoMenu button[data-model]').forEach((b) =>
    b.classList.toggle('sel', b.dataset.model === settings.model)
  );
  document.querySelectorAll('#thinkingSubmenu button[data-level]').forEach((b) =>
    b.classList.toggle('sel', b.dataset.level === settings.thinkingLevel)
  );
  if (els.thinkingMenuGroup) {
    els.thinkingMenuGroup.style.display = settings.model === MODEL_EXTENDED ? 'block' : 'none';
  }
}

function loadSettings() {
  try {
    const raw = localStorage.getItem(LS.settings);
    if (raw) settings = { ...settings, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  if (!MODEL_LABELS[settings.model]) settings.model = MODEL_EXTENDED;
  if (!['low', 'medium', 'high'].includes(settings.thinkingLevel)) settings.thinkingLevel = 'high';

  // Clear legacy auto-populated auditor preset if migrating from older settings
  if (typeof settings.systemPrompt === 'string' && settings.systemPrompt.startsWith('You are a senior low-level systems engineer')) {
    settings.systemPrompt = '';
    delete settings.preset;
    try { localStorage.setItem(LS.settings, JSON.stringify(settings)); } catch { /* ignore */ }
  }
  els.apiKeyInput.value = settings.apiKey || '';
  els.systemPromptInput.value = settings.systemPrompt || '';
  syncSelectorUI();
}

function saveSettings() {
  settings.apiKey = els.apiKeyInput.value.trim();
  settings.systemPrompt = els.systemPromptInput.value;
  try {
    localStorage.setItem(LS.settings, JSON.stringify(settings));
  } catch { /* ignore */ }
  syncSelectorUI();
}

// ---------- chats (localStorage) ----------
function loadChats() {
  try {
    chats = JSON.parse(localStorage.getItem(LS.chats) || '[]');
    activeChatId = localStorage.getItem(LS.active);
  } catch {
    chats = [];
    activeChatId = null;
  }
  if (!activeChat() && chats.length) activeChatId = chats[0].id;
}

function saveChats() {
  try {
    localStorage.setItem(LS.chats, JSON.stringify(chats.slice(0, MAX_CHATS)));
    if (activeChatId) localStorage.setItem(LS.active, activeChatId);
  } catch {
    if (chats.length > 1) {
      chats.pop();
      saveChats();
    }
  }
  renderChatList();
}

function renderChatList() {
  if (!els.chatList) return;
  els.chatList.innerHTML = '';

  const head = document.createElement('div');
  head.className = 'chat-list-head';
  head.textContent = 'Recent';
  els.chatList.appendChild(head);

  if (!chats.length) {
    const d = document.createElement('div');
    d.className = 'chat-empty';
    d.textContent = 'No chats yet';
    els.chatList.appendChild(d);
    return;
  }

  for (const c of chats) {
    const item = document.createElement('button');
    item.className = 'chat-item' + (c.id === activeChatId ? ' active' : '');
    item.type = 'button';
    item.innerHTML = `<span class="t">${escapeHtml(c.title)}</span><span class="x" title="Delete">×</span>`;
    item.onclick = () => {
      if (c.id !== activeChatId) openChat(c.id);
    };
    item.querySelector('.x').onclick = (e) => {
      e.stopPropagation();
      chats = chats.filter((x) => x.id !== c.id);
      if (activeChatId === c.id) {
        activeChatId = null;
        newChat();
        return;
      }
      saveChats();
    };
    els.chatList.appendChild(item);
  }
}

function toggleSidebar() {
  const open = els.sidebar.classList.toggle('expanded');
  document.body.classList.toggle('side-open', open);
}

function createChat() {
  const chat = { id: uid(), title: 'New chat', createdAt: Date.now(), messages: [] };
  chats.unshift(chat);
  activeChatId = chat.id;
  saveChats();
  return chat;
}

function renderSearchList() {
  const q = els.searchInput.value.trim().toLowerCase();
  els.searchList.innerHTML = '';
  const visible = chats.filter((c) => {
    if (!q) return true;
    if (c.title.toLowerCase().includes(q)) return true;
    return (c.messages || []).some((m) => (m.text || '').toLowerCase().includes(q));
  });

  if (!visible.length) {
    const d = document.createElement('div');
    d.style.cssText = 'padding:14px 16px;color:#8e918f;font-size:13px';
    d.textContent = chats.length ? 'No matches' : 'No chats yet';
    els.searchList.appendChild(d);
    return;
  }

  for (const c of visible) {
    const item = document.createElement('button');
    item.className = 'sitem';
    item.type = 'button';
    const when = new Date(c.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    item.innerHTML = `<span style="color:#8e918f">◷</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(c.title)}</span><small>${when}</small><span class="del" title="Delete">×</span>`;
    item.onclick = () => {
      closeSearch();
      if (c.id !== activeChatId) openChat(c.id);
    };
    item.querySelector('.del').onclick = (e) => {
      e.stopPropagation();
      chats = chats.filter((x) => x.id !== c.id);
      if (activeChatId === c.id) {
        activeChatId = null;
        newChat();
        return;
      }
      saveChats();
      renderSearchList();
    };
    els.searchList.appendChild(item);
  }
}

function openSearch() {
  renderSearchList();
  els.searchModal.classList.add('open');
  setTimeout(() => els.searchInput.focus(), 40);
}

function closeSearch() {
  els.searchModal.classList.remove('open');
}

// ---------- status ----------
function setStatus(state, label) {
  const colors = { off: '#8e918f', connecting: '#fdd663', on: '#81c995', error: '#f28b82' };
  els.avatarDot.style.background = colors[state] || colors.off;
  const text = label || {
    off: 'Not connected',
    connecting: 'Connecting…',
    on: 'Connected',
    error: 'Connection error',
  }[state];
  els.settingsStatus.textContent = text;
  els.settingsStatus.className = 'status-line' + (state === 'error' ? ' err' : state === 'on' ? ' ok' : '');
  els.connectBtn.textContent = connected ? 'Disconnect' : connecting ? 'Connecting…' : 'Connect';
  els.connectBtn.disabled = connecting;
}

// ---------- connection ----------
function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

async function connect() {
  saveSettings();
  clearReconnectTimer();

  if (!settings.apiKey) {
    setStatus('error', 'No API key — paste your Gemini API key above.');
    toast('Paste your Gemini API key in Settings first');
    openSettings();
    return;
  }
  if (connecting) return;

  // Close any previous socket cleanly before opening a new one
  if (session) {
    intentionalClose = true;
    try { session.close(); } catch { /* ignore */ }
    session = null;
    connected = false;
  }

  connecting = true;
  intentionalClose = false;
  let setupDone = false;
  let rejectConnect = null;
  setStatus('connecting', `Connecting to ${MODEL_LABELS[settings.model] || settings.model}…`);

  try {
    const ai = new GoogleGenAI({ apiKey: settings.apiKey });

    // Gemini 3.8 Live models are native-audio models: AUDIO modality + outputAudioTranscription
    // yields real-time streamed text. Incoming audio chunks are ignored so there is zero audio output.
    const config = {
      responseModalities: [Modality.AUDIO],
      outputAudioTranscription: {},
      contextWindowCompression: { slidingWindow: {} },
      sessionResumption: resumeHandle ? { handle: resumeHandle } : {},
    };

    if (settings.systemPrompt.trim()) {
      config.systemInstruction = { parts: [{ text: settings.systemPrompt.trim() }] };
    }

    if (settings.model === MODEL_EXTENDED) {
      config.thinkingConfig = {
        thinkingLevel: settings.thinkingLevel || 'high',
        includeThoughts: true,
      };
    }

    const connectAbortPromise = new Promise((_, reject) => {
      rejectConnect = reject;
    });

    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Connection timed out (15s)')), 15000);
    });

    const connectPromise = ai.live.connect({
      model: settings.model,
      config,
      callbacks: {
        onopen: () => {
          // WebSocket opened; waiting for setupComplete before marking connected.
        },
        onmessage: onMessage,
        onerror: (e) => {
          const msg = e?.message || 'WebSocket connection error';
          console.error('Live API error:', e);
          if (!setupDone && rejectConnect) {
            rejectConnect(new Error(msg));
          } else {
            setStatus('error', msg);
            toast(msg);
          }
        },
        onclose: (e) => {
          const code = e?.code ?? '';
          const reason = e?.reason || '';
          const wasPending = pendingFinalize || sawInProgress;
          const shortLived = connectedAt && (Date.now() - connectedAt < 5000);
          connected = false;
          session = null;
          finalizeStreaming();
          hideThinking();

          if (!setupDone) {
            const detail = reason ? `${reason} (code ${code})` : `Server closed connection (code ${code || 'unknown'})`;
            if (rejectConnect) rejectConnect(new Error(detail));
            return;
          }

          if (intentionalClose) {
            setStatus('off', 'Disconnected.');
            return;
          }

          if (code === 1008 || code === 1011 || shortLived || wasPending) {
            resumeHandle = null;
            needsReseed = true;
          }

          const why = reason || (code ? `code ${code}` : 'network');
          setStatus('error', `Disconnected (${why}) — reconnecting…`);
          addSystemNote(`Connection dropped (${why}) — reconnecting…`);
          scheduleReconnect();
        },
      },
    });

    session = await Promise.race([connectPromise, connectAbortPromise, timeoutPromise]);
    setupDone = true;
    connecting = false;
    connected = true;
    connectedAt = Date.now();
    reconnectAttempts = 0;
    setStatus('on', `Connected to ${MODEL_LABELS[settings.model] || settings.model}.`);
    addSystemNote('Connected to ' + (MODEL_LABELS[settings.model] || settings.model));

    if (needsReseed) {
      needsReseed = false;
      reseed();
    }
  } catch (e) {
    connecting = false;
    connected = false;
    session = null;
    const msg = e?.message || String(e);
    console.error('Failed to connect:', e);
    // Clear stale resume handle if server rejected setup with it
    if (resumeHandle) resumeHandle = null;
    setStatus('error', 'Failed to connect: ' + msg);
    toast('Failed to connect: ' + msg);
  }
}

function disconnect() {
  clearReconnectTimer();
  intentionalClose = true;
  connecting = false;
  if (session) {
    try { session.close(); } catch { /* ignore */ }
  }
  session = null;
  connected = false;
  resumeHandle = null;
  setStatus('off', 'Not connected.');
}

function scheduleReconnect() {
  clearReconnectTimer();
  reconnectAttempts++;
  const delay = Math.min(1000 * Math.pow(2, reconnectAttempts - 1), 15000);
  reconnectTimer = setTimeout(() => {
    if (!connected && !connecting && !intentionalClose) {
      if (!resumeHandle) needsReseed = true;
      connect();
    }
  }, delay);
}

function reseed() {
  const chat = activeChat();
  if (!chat || !chat.messages.length || !session) return;

  const turns = [];
  let charBudget = MAX_RESEED_CHARS;

  // Build turns from oldest to newest while respecting a character budget
  const selected = [];
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const m = chat.messages[i];
    const parts = [];
    let len = (m.text || '').length;

    for (const f of m.files || []) {
      if (f.kind === 'text') {
        const snippet = f.content.slice(0, Math.max(0, charBudget - len));
        if (snippet.length) {
          parts.push({ text: `--- Attached file: ${f.name} ---\n${snippet}\n--- End of file: ${f.name} ---` });
          len += snippet.length;
        }
      } else if (f.kind === 'image' && f.data) {
        parts.push({ inlineData: { mimeType: f.mimeType, data: f.data } });
      }
    }
    if (m.text) parts.push({ text: m.text });
    if (!parts.length) continue;

    if (charBudget - len < 0 && selected.length > 0) break;
    charBudget -= len;
    selected.unshift({ role: m.role === 'model' ? 'model' : 'user', parts });
  }

  turns.push(...selected);
  if (turns.length) {
    try {
      session.sendClientContent({ turns, turnComplete: false });
    } catch (e) {
      console.error('Reseed failed:', e);
    }
  }
}

// ---------- chat actions ----------
async function newChat() {
  disconnect();
  createChat();
  els.chatView.innerHTML = '';
  setLayout();
  if (!settings.apiKey) return;
  await new Promise((r) => setTimeout(r, 150));
  connect();
}

async function openChat(id) {
  disconnect();
  activeChatId = id;
  saveChats();
  els.chatView.innerHTML = '';
  renderStoredMessages();
  setLayout();
  if (!settings.apiKey) return;
  needsReseed = true;
  await new Promise((r) => setTimeout(r, 150));
  connect();
}

function renderStoredMessages() {
  const chat = activeChat();
  if (!chat) return;
  for (const m of chat.messages) {
    if (m.role === 'user') addUserBubble(m.text, (m.files || []).map((f) => f.name), false);
    else addModelBubble(m.text, m.thinking || '', false);
  }
  scrollChat();
}

// ---------- sending ----------
function send() {
  const rawText = els.input.value.trim();
  if (!rawText && !attachments.length) return;
  if (!connected || !session) {
    toast('Not connected — open Settings and click Connect');
    openSettings();
    return;
  }

  // Unconditionally interrupt any active response by finalizing locally and sending immediately
  finalizeStreaming();

  const text = rawText || 'Please analyze the attached file(s).';
  const textBlocks = [];
  const imageFiles = [];
  const storedFiles = [];

  for (const a of attachments) {
    if (a.kind === 'text') {
      textBlocks.push(`--- Attached file: ${a.name} ---\n${a.content}\n--- End of file: ${a.name} ---`);
      storedFiles.push({ name: a.name, kind: 'text', content: a.content.slice(0, MAX_STORED_FILE_CHARS) });
    } else if (a.kind === 'image') {
      imageFiles.push(a);
      storedFiles.push({ name: a.name, kind: 'image', mimeType: a.mimeType, data: a.data });
    }
  }
  textBlocks.push(text);
  const fullText = textBlocks.join('\n\n');

  addUserBubble(rawText || '', attachments.map((a) => a.name), true);

  let chat = activeChat();
  if (!chat) chat = createChat();
  chat.messages.push({ role: 'user', text, files: storedFiles });
  if (chat.title === 'New chat') {
    chat.title = rawText ? rawText.slice(0, 48) : (attachments[0]?.name || 'New chat');
  }
  saveChats();
  setLayout();

  try {
    for (const img of imageFiles) {
      session.sendRealtimeInput({ video: { data: img.data, mimeType: img.mimeType } });
    }
    session.sendRealtimeInput({ text: fullText });
  } catch (e) {
    toast('Send failed: ' + (e?.message || e));
    return;
  }

  attachments = [];
  renderChips();
  els.input.value = '';
  autoResize();
  sawInProgress = false;
  pendingFinalize = false;
  needsTurnSeparator = false;
  showThinking();
  scrollChat();
}

// ---------- receiving ----------
function onMessage(msg) {
  // Capture session resumption handle
  const resUpdate = msg.sessionResumptionUpdate;
  if (resUpdate) {
    const handle = resUpdate.newHandle || resUpdate.handle;
    if (handle) resumeHandle = handle;
  }

  const sc = msg.serverContent;
  const status = sc?.interactionStatus ?? sc?.interaction_status ?? msg.interactionStatus ?? msg.interaction_status;
  if (status === 'IN_PROGRESS') sawInProgress = true;

  if (sc) {
    const parts = sc.modelTurn?.parts || [];
    for (const p of parts) {
      // Never play or attach incoming audio bytes (p.inlineData) — pure text mode
      if (p.thought && p.text) {
        appendThought(p.text);
      } else if (p.text && !p.inlineData) {
        appendModelText(p.text);
      }
    }

    if (sc.outputTranscription?.text) {
      appendModelText(sc.outputTranscription.text);
    }

    if (sc.interrupted) {
      finalizeStreaming();
      return;
    }

    if (sc.turnComplete) {
      if (status === 'IDLE' || sc.waitingForInput) {
        finalizeStreaming();
      } else if (status === 'IN_PROGRESS' || (sawInProgress && !status)) {
        pendingFinalize = true;
        needsTurnSeparator = true;
        showBgWorking();
      } else {
        finalizeStreaming();
      }
      return;
    }

    if (sc.waitingForInput && (pendingFinalize || curMsgEl)) {
      finalizeStreaming();
      return;
    }
  }

  if (status === 'IDLE' && (pendingFinalize || curMsgEl)) {
    finalizeStreaming();
  }

  if (msg.goAway) {
    addSystemNote('Server closing soon — will seamlessly reconnect…');
  }
}

function ensureModelBubble() {
  if (curMsgEl) return;
  hideThinking();

  const wrap = document.createElement('div');
  wrap.className = 'msg assistant';

  const row = document.createElement('div');
  row.className = 'assistant-row';
  row.innerHTML = SPARKLE_SVG;

  const bubble = document.createElement('div');
  bubble.className = 'bubble streaming-cursor';

  const md = document.createElement('div');
  md.className = 'md';

  bubble.appendChild(md);
  row.appendChild(bubble);
  wrap.appendChild(row);
  els.chatView.appendChild(wrap);

  curMsgEl = wrap;
  curMdEl = md;
  curBuf = '';
  curThinkDetails = null;
  curThinkBody = null;
  curThinkBuf = '';
  scrollChat();
}

function appendModelText(t) {
  if (!t) return;
  ensureModelBubble();
  hideBgWorking();
  if (needsTurnSeparator && curBuf && !/\s$/.test(curBuf) && !/^\s/.test(t)) {
    curBuf += '\n\n';
  }
  needsTurnSeparator = false;
  curBuf += t;
  queueRender();
}

function appendThought(t) {
  if (!t) return;
  ensureModelBubble();
  hideBgWorking();
  if (!curThinkDetails) {
    curThinkDetails = document.createElement('details');
    curThinkDetails.className = 'thinking';
    curThinkDetails.open = true;
    curThinkDetails.innerHTML = '<summary>Thinking</summary><div class="think-body"></div>';
    curThinkBody = curThinkDetails.querySelector('.think-body');
    curMsgEl.querySelector('.bubble').prepend(curThinkDetails);
  }
  curThinkBuf += t;
  curThinkBody.textContent = curThinkBuf;
  scrollChat();
}

function queueRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if (curMdEl) renderMarkdown(curMdEl, curBuf, false);
    scrollChat();
  });
}

function finalizeStreaming() {
  if (!curMsgEl) {
    pendingFinalize = false;
    sawInProgress = false;
    needsTurnSeparator = false;
    hideBgWorking();
    hideThinking();
    return;
  }

  hideBgWorking();
  curMsgEl.querySelector('.bubble')?.classList.remove('streaming-cursor');
  if (curThinkDetails) curThinkDetails.open = false;
  if (curMdEl) renderMarkdown(curMdEl, curBuf, true);

  const text = curBuf.trim();
  const thinking = curThinkBuf.trim();
  const wrap = curMsgEl;

  curMsgEl = null;
  curMdEl = null;
  curBuf = '';
  curThinkDetails = null;
  curThinkBody = null;
  curThinkBuf = '';
  pendingFinalize = false;
  sawInProgress = false;
  needsTurnSeparator = false;
  hideThinking();

  if (text || thinking) {
    if (text) {
      const bar = document.createElement('div');
      bar.className = 'msg-actions';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.innerHTML = `${COPY_SVG} Copy`;
      btn.onclick = () => {
        navigator.clipboard.writeText(text);
        btn.textContent = 'Copied!';
        setTimeout(() => { btn.innerHTML = `${COPY_SVG} Copy`; }, 1500);
      };
      bar.appendChild(btn);
      wrap.appendChild(bar);
    }

    const chat = activeChat();
    if (chat) {
      chat.messages.push({ role: 'model', text, thinking });
      saveChats();
    }
  } else {
    wrap.remove();
  }
  scrollChat();
}

// ---------- message DOM ----------
function addUserBubble(text, fileNames, scroll) {
  const wrap = document.createElement('div');
  wrap.className = 'msg user';
  const bubble = document.createElement('div');
  bubble.className = 'bubble';

  if (fileNames?.length) {
    const tags = document.createElement('div');
    tags.className = 'file-tags';
    tags.innerHTML = fileNames.map((n) => `<span class="file-tag">📎 ${escapeHtml(n)}</span>`).join('');
    bubble.appendChild(tags);
  }

  if (text) {
    const div = document.createElement('div');
    div.className = 'md';
    renderMarkdown(div, text, true);
    bubble.appendChild(div);
  }

  wrap.appendChild(bubble);
  els.chatView.appendChild(wrap);
  if (scroll) scrollChat();
}

function addModelBubble(text, thinking, scroll) {
  const wrap = document.createElement('div');
  wrap.className = 'msg assistant';

  const row = document.createElement('div');
  row.className = 'assistant-row';
  row.innerHTML = SPARKLE_SVG;

  const bubble = document.createElement('div');
  bubble.className = 'bubble';

  if (thinking) {
    const d = document.createElement('details');
    d.className = 'thinking';
    d.innerHTML = `<summary>Thinking</summary><div class="think-body">${escapeHtml(thinking)}</div>`;
    bubble.appendChild(d);
  }

  const md = document.createElement('div');
  md.className = 'md';
  renderMarkdown(md, text || '', true);
  bubble.appendChild(md);

  row.appendChild(bubble);
  wrap.appendChild(row);

  if (text) {
    const bar = document.createElement('div');
    bar.className = 'msg-actions';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.innerHTML = `${COPY_SVG} Copy`;
    btn.onclick = () => {
      navigator.clipboard.writeText(text);
      btn.textContent = 'Copied!';
      setTimeout(() => { btn.innerHTML = `${COPY_SVG} Copy`; }, 1500);
    };
    bar.appendChild(btn);
    wrap.appendChild(bar);
  }

  els.chatView.appendChild(wrap);
  if (scroll) scrollChat();
}

function addSystemNote(text) {
  const d = document.createElement('div');
  d.className = 'system-note';
  d.textContent = text;
  els.chatView.appendChild(d);
  scrollChat();
}

function showThinking() {
  hideThinking();
  const row = document.createElement('div');
  row.className = 'dots-row';
  row.innerHTML = `${SPARKLE_SVG}<div class="dots"><span></span><span></span><span></span></div>`;
  thinkingEl = row;
  els.chatView.appendChild(thinkingEl);
}

function hideThinking() {
  if (thinkingEl) {
    thinkingEl.remove();
    thinkingEl = null;
  }
}

function showBgWorking() {
  if (!curMsgEl || bgWorkingEl) return;
  const bubble = curMsgEl.querySelector('.bubble');
  if (!bubble) return;
  const el = document.createElement('div');
  el.className = 'bg-working';
  el.innerHTML = `<div class="dots"><span></span><span></span><span></span></div><span>Thinking in background…</span>`;
  bubble.appendChild(el);
  bgWorkingEl = el;
  scrollChat();
}

function hideBgWorking() {
  if (bgWorkingEl) {
    bgWorkingEl.remove();
    bgWorkingEl = null;
  }
}

// ---------- files ----------
const TEXT_EXTS = new Set([
  '.c', '.h', '.cpp', '.cc', '.cxx', '.hpp', '.hh', '.py', '.js', '.mjs', '.cjs',
  '.ts', '.tsx', '.jsx', '.java', '.rs', '.go', '.txt', '.md', '.markdown',
  '.json', '.jsonc', '.xml', '.html', '.htm', '.css', '.scss', '.sh', '.bash',
  '.zsh', '.toml', '.yaml', '.yml', '.ini', '.cfg', '.conf', '.glsl', '.vert',
  '.frag', '.geom', '.tesc', '.tese', '.comp', '.hlsl', '.wgsl', '.cu', '.cuh',
  '.sql', '.lua', '.rb', '.php', '.swift', '.kt', '.kts', '.scala', '.pl', '.pm',
  '.r', '.m', '.mm', '.cmake', '.mk', '.gradle', '.properties', '.log', '.csv',
  '.tsv', '.env', '.vue', '.svelte', '.astro',
]);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);

function readAsDataURL(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

async function handleFiles(fileList) {
  for (const f of fileList) {
    const dot = f.name.lastIndexOf('.');
    const ext = dot >= 0 ? f.name.slice(dot).toLowerCase() : '';
    try {
      if (IMAGE_EXTS.has(ext) || f.type.startsWith('image/')) {
        const url = await readAsDataURL(f);
        attachments.push({
          name: f.name || 'image.png',
          size: f.size,
          kind: 'image',
          mimeType: f.type || 'image/png',
          data: url.split(',')[1],
        });
      } else if (TEXT_EXTS.has(ext) || f.type.startsWith('text/') || ext === '' || f.size < 1000000) {
        let text = await f.text();
        if (text.length > MAX_TEXT_CHARS) {
          text = text.slice(0, MAX_TEXT_CHARS) + `\n\n... [truncated: ${f.name} exceeds ${MAX_TEXT_CHARS} chars]`;
          toast(`${f.name} is large — truncated to ${MAX_TEXT_CHARS} chars`);
        }
        attachments.push({
          name: f.name,
          size: f.size,
          kind: 'text',
          content: text,
        });
      } else {
        toast(`Skipped ${f.name} (binary/unsupported)`);
      }
    } catch {
      toast(`Could not read ${f.name}`);
    }
  }
  renderChips();
  autoResize();
}

function renderChips() {
  els.chips.innerHTML = '';
  attachments.forEach((a, i) => {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.innerHTML = `<span>📎 ${escapeHtml(a.name)} · ${formatBytes(a.size)}</span><button type="button" aria-label="Remove">×</button>`;
    chip.querySelector('button').onclick = () => {
      attachments.splice(i, 1);
      renderChips();
      autoResize();
    };
    els.chips.appendChild(chip);
  });
  els.chips.style.display = attachments.length ? 'flex' : 'none';
}

// ---------- composer ----------
function autoResize() {
  els.input.style.height = 'auto';
  els.input.style.height = Math.min(els.input.scrollHeight, 180) + 'px';
  const hasContent = els.input.value.trim().length > 0 || attachments.length > 0;
  els.sendBtn.classList.toggle('show', hasContent);
  els.micBtn.style.display = hasContent ? 'none' : 'grid';
}

// ---------- modals & menus ----------
function openSettings() { els.settingsModal.classList.add('open'); }
function closeSettings() { els.settingsModal.classList.remove('open'); }
function closeMenus() { document.querySelectorAll('.menu').forEach((m) => m.classList.remove('open')); els.thinkingSubWrap?.classList.remove('sub-open'); els.autoBtn?.classList.remove('open'); }

// ---------- events ----------
els.input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    send();
  }
  if (e.key === 'Escape') closeMenus();
});
els.input.addEventListener('input', autoResize);
els.input.addEventListener('paste', (e) => {
  const items = e.clipboardData?.items;
  if (!items) return;
  const files = [];
  for (const item of items) {
    if (item.kind === 'file') {
      const f = item.getAsFile();
      if (f) files.push(f);
    }
  }
  if (files.length) handleFiles(files);
});

els.sendBtn.addEventListener('click', send);
els.micBtn.addEventListener('click', () => toast('Voice is disabled in this app — text only'));

els.plusBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const isOpen = els.plusMenu.classList.contains('open');
  closeMenus();
  if (!isOpen) els.plusMenu.classList.add('open');
});
els.uploadBtn.addEventListener('click', () => {
  closeMenus();
  els.fileInput.click();
});
els.fileInput.addEventListener('change', () => {
  if (els.fileInput.files?.length) handleFiles(els.fileInput.files);
  els.fileInput.value = '';
});

els.autoBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const isOpen = els.autoMenu.classList.contains('open');
  closeMenus();
  if (!isOpen) {
    els.autoMenu.classList.add('open');
    els.autoBtn.classList.add('open');
  }
});

document.querySelectorAll('#autoMenu button[data-model]').forEach((b) => {
  b.addEventListener('click', async () => {
    closeMenus();
    if (b.dataset.model === settings.model) return;
    settings.model = b.dataset.model;
    saveSettings();
    if (connected || connecting) {
      toast('Switching model — reconnecting with your chat context…');
      disconnect();
      needsReseed = true;
      await new Promise((r) => setTimeout(r, 150));
      connect();
    }
  });
});

function positionSubmenu() {
  const sub = document.getElementById('thinkingSubmenu');
  if (!sub || !els.autoMenu) return;
  const menuRect = els.autoMenu.getBoundingClientRect();
  sub.classList.toggle('flip-left', menuRect.right + 170 > window.innerWidth);
}
els.thinkingSubWrap.addEventListener('mouseenter', positionSubmenu);
els.thinkingTrigger.addEventListener('click', (e) => {
  e.stopPropagation();
  positionSubmenu();
  els.thinkingSubWrap.classList.toggle('sub-open');
});

document.querySelectorAll('#thinkingSubmenu button[data-level]').forEach((b) => {
  b.addEventListener('click', async (e) => {
    e.stopPropagation();
    closeMenus();
    if (b.dataset.level === settings.thinkingLevel) return;
    settings.thinkingLevel = b.dataset.level;
    saveSettings();
    if (connected || connecting) {
      toast(`Thinking level: ${settings.thinkingLevel} — updating session…`);
      disconnect();
      needsReseed = true;
      await new Promise((r) => setTimeout(r, 150));
      connect();
    }
  });
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('.composerWrap')) closeMenus();
  if (e.target.classList.contains('overlay')) e.target.classList.remove('open');
});

// sidebar
els.homeBtn.addEventListener('click', toggleSidebar);
els.miniEdit.addEventListener('click', newChat);
els.settingsBtn.addEventListener('click', openSettings);

document.querySelectorAll('#sideNav .side-btn').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('#sideNav .side-btn').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    if (b.dataset.act === 'new') newChat();
    else openSearch();
  });
});

els.searchInput.addEventListener('input', renderSearchList);
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openSearch();
  }
  if (e.key === 'Escape') {
    closeSearch();
    closeMenus();
    closeSettings();
  }
});

// settings
els.closeSettings.addEventListener('click', closeSettings);
els.toggleKeyVis.addEventListener('click', () => {
  const hidden = els.apiKeyInput.type === 'password';
  els.apiKeyInput.type = hidden ? 'text' : 'password';
  els.toggleKeyVis.textContent = hidden ? 'Hide' : 'Show';
});
els.connectBtn.addEventListener('click', () => {
  if (connected) {
    disconnect();
    addSystemNote('Disconnected.');
  } else {
    connect();
  }
});
[els.apiKeyInput, els.systemPromptInput].forEach((el) =>
  el.addEventListener('input', saveSettings)
);

// drag & drop
let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragDepth++;
  els.dropOverlay.classList.add('show');
});
window.addEventListener('dragleave', (e) => {
  e.preventDefault();
  dragDepth--;
  if (dragDepth <= 0) {
    dragDepth = 0;
    els.dropOverlay.classList.remove('show');
  }
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  els.dropOverlay.classList.remove('show');
  if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files);
});

// ---------- neon bento background (welcome screen only) ----------
let neonActive = true;
let neonRaf = 0;

function setNeonActive(on) {
  neonActive = !!on;
  if (neonActive && !neonRaf && window.__startNeonBg) window.__startNeonBg();
}

(function initNeonBackground() {
  // Plain grey background active; no background canvas animation needed.
  neonActive = false;
})();

// ---------- init ----------
loadSettings();
loadChats();
if (!activeChat()) createChat();
renderChatList();
renderStoredMessages();
setLayout();
setStatus('off');
autoResize();
// settings modal intentionally not auto-opened on load (StonkBot change)

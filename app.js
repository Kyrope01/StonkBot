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
  systemPromptInput: $('systemPromptInput'),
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

const MAX_TEXT_CHARS = 300000;
const MAX_STORED_FILE_CHARS = 100000;
const MAX_CONTEXT_CHARS = 180000;
const MAX_CONTEXT_MESSAGES = 40;
const MAX_CHATS = 30;

const SPARKLE_SVG = `<svg class="assistant-icon" viewBox="0 0 24 24"><defs><linearGradient id="mlg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1ba0e2"/><stop offset="45%" stop-color="#4285f4"/><stop offset="75%" stop-color="#9b72cb"/><stop offset="100%" stop-color="#d96570"/></linearGradient></defs><path fill="url(#mlg)" d="M12 1.5c.6 4.9 2.1 8.1 10.5 10.5-8.4 2.4-9.9 5.6-10.5 10.5C11.4 17.6 9.9 14.4 1.5 12 9.9 9.6 11.4 6.4 12 1.5Z"/></svg>`;
const COPY_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>`;

// ---------- state ----------
let settings = {
  apiKey: '',
  systemPrompt: '',
};
let chats = [];
let activeChatId = null;
let activeRequestController = null;
let attachments = [];

// streaming state
let curMsgEl = null;
let curMdEl = null;
let curBuf = '';
let curThoughtBuf = '';
let curThoughtDetails = null;
let curThoughtBody = null;
let pendingEl = null;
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
function loadSettings() {
  try {
    const raw = localStorage.getItem(LS.settings);
    if (raw) settings = { ...settings, ...JSON.parse(raw) };
  } catch { /* ignore */ }

  // Retire model/reasoning values left by the former Gemini Live selector.
  let migrated = Object.prototype.hasOwnProperty.call(settings, 'model') ||
    Object.prototype.hasOwnProperty.call(settings, 'thinkingLevel');
  delete settings.model;
  delete settings.thinkingLevel;

  // Clear legacy auto-populated auditor preset if migrating from older settings.
  if (typeof settings.systemPrompt === 'string' && settings.systemPrompt.startsWith('You are a senior low-level systems engineer')) {
    settings.systemPrompt = '';
    delete settings.preset;
    migrated = true;
  }
  els.apiKeyInput.value = settings.apiKey || '';
  els.systemPromptInput.value = settings.systemPrompt || '';
  if (migrated) saveSettings();
}

function saveSettings() {
  settings.apiKey = els.apiKeyInput.value.trim();
  settings.systemPrompt = els.systemPromptInput.value;
  try {
    localStorage.setItem(LS.settings, JSON.stringify(settings));
  } catch { /* ignore */ }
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

// ---------- request status ----------
function setRequestStatus(busy) {
  if (els.avatarDot) els.avatarDot.style.background = busy ? '#fdd663' : '#8e918f';
}

// ---------- chat actions ----------
function newChat() {
  if (activeRequestController) activeRequestController.abort();
  activeRequestController = null;
  finalizeStreaming();
  setRequestStatus(false);
  createChat();
  els.chatView.innerHTML = '';
  setLayout();
}

function openChat(id) {
  if (activeRequestController) activeRequestController.abort();
  activeRequestController = null;
  finalizeStreaming();
  setRequestStatus(false);
  activeChatId = id;
  saveChats();
  els.chatView.innerHTML = '';
  renderStoredMessages();
  setLayout();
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

function getSelectedRoute() {
  const selected = window.SBModels && window.SBModels.current ? window.SBModels.current() : null;
  if (!selected) throw new Error('No model selected. Add a provider and choose a model first.');
  const route = window.SBModels && window.SBModels.resolve ? window.SBModels.resolve(selected.id) : selected;
  if (!route) throw new Error('The selected model is no longer available. Refresh the model list or choose another.');
  return route;
}

function endpoint(base, suffix) {
  return String(base || '').trim().replace(/\/+$/, '') + '/' + String(suffix || '').replace(/^\/+/, '');
}

function parseCustomHeaders(raw) {
  const headers = {};
  String(raw || '').split(/\r?\n/).forEach((line) => {
    const colon = line.indexOf(':');
    if (colon < 1) return;
    const name = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) || /[\r\n]/.test(value)) return;
    headers[name] = value;
  });
  return headers;
}

function requestHeaders(route, format) {
  const headers = {
    'Content-Type': 'application/json',
    'Accept': format === 'ollama' ? 'application/x-ndjson, application/json' : 'text/event-stream, application/json'
  };
  if (format === 'openai' && route.apiKey) headers.Authorization = 'Bearer ' + route.apiKey;
  if (format === 'anthropic') {
    if (route.apiKey) headers['x-api-key'] = route.apiKey;
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
  }
  Object.assign(headers, parseCustomHeaders(route.headers));
  return headers;
}

function messageText(message) {
  const sections = [];
  if (message.text) sections.push(message.text);
  (message.files || []).forEach((file) => {
    if (file.kind === 'text' && file.content) {
      sections.push(`--- Attached file: ${file.name} ---\n${file.content}\n--- End of file: ${file.name} ---`);
    }
  });
  return sections.join('\n\n');
}

function openAIContent(message) {
  const content = [];
  const text = messageText(message);
  if (text) content.push({ type: 'text', text });
  (message.files || []).forEach((file) => {
    if (file.kind === 'image' && file.data) {
      content.push({
        type: 'image_url',
        image_url: { url: `data:${file.mimeType || 'image/png'};base64,${file.data}` }
      });
    }
  });
  return content.length === 1 && content[0].type === 'text' ? content[0].text : content;
}

function anthropicContent(message) {
  const content = [];
  const text = messageText(message);
  if (text) content.push({ type: 'text', text });
  (message.files || []).forEach((file) => {
    if (file.kind === 'image' && file.data) {
      content.push({
        type: 'image',
        source: { type: 'base64', media_type: file.mimeType || 'image/png', data: file.data }
      });
    }
  });
  return content;
}

function geminiParts(message) {
  const parts = [];
  const text = messageText(message);
  if (text) parts.push({ text });
  (message.files || []).forEach((file) => {
    if (file.kind === 'image' && file.data) {
      parts.push({ inlineData: { mimeType: file.mimeType || 'image/png', data: file.data } });
    }
  });
  return parts;
}

function ollamaMessage(message) {
  const result = { role: message.role === 'model' ? 'assistant' : 'user', content: messageText(message) };
  const images = (message.files || []).filter((file) => file.kind === 'image' && file.data).map((file) => file.data);
  if (images.length) result.images = images;
  return result;
}

function trimHistory(history) {
  let remaining = MAX_CONTEXT_CHARS;
  const selected = [];
  for (let index = history.length - 1; index >= 0 && selected.length < MAX_CONTEXT_MESSAGES; index--) {
    const message = history[index];
    const text = messageText(message);
    if (text.length > remaining) {
      if (!selected.length) {
        const trimmed = { ...message, files: (message.files || []).filter((file) => file.kind === 'image') };
        const baseText = message.text || '';
        if (baseText.length > remaining) trimmed.text = baseText.slice(-remaining);
        else {
          trimmed.text = baseText;
          let fileBudget = remaining - baseText.length;
          trimmed.files = (message.files || []).reduce((files, file) => {
            if (file.kind === 'image') files.push(file);
            else if (file.kind === 'text' && fileBudget > 0) {
              files.push({ ...file, content: file.content.slice(0, fileBudget) });
              fileBudget -= Math.min(file.content.length, fileBudget);
            }
            return files;
          }, []);
        }
        selected.unshift(trimmed);
      }
      break;
    }
    selected.unshift(message);
    remaining -= text.length;
  }
  return selected;
}

function buildProviderRequest(route, chat, currentFiles) {
  const allowedFormats = ['openai', 'anthropic', 'gemini', 'ollama'];
  const format = allowedFormats.includes(route.format) ? route.format : 'openai';
  let history = (chat.messages || []).filter((message) => message.role === 'user' || message.role === 'model');
  if (history.length && Array.isArray(currentFiles)) {
    const last = history.length - 1;
    history[last] = { ...history[last], files: currentFiles };
  }
  history = trimHistory(history);
  const systemPrompt = (settings.systemPrompt || '').trim();
  let url;
  let body;

  const reasoningLevel = ['low', 'medium', 'high'].includes(route.reasoningLevel)
    ? route.reasoningLevel : 'medium';
  if (format === 'anthropic') {
    url = endpoint(route.base, 'messages');
    const thinkingBudget = { low: 1024, medium: 2048, high: 4096 }[reasoningLevel];
    body = {
      model: route.modelId,
      max_tokens: route.reasoning ? thinkingBudget + 2048 : 4096,
      stream: true,
      messages: history.map((message) => ({
        role: message.role === 'model' ? 'assistant' : 'user',
        content: anthropicContent(message)
      }))
    };
    if (route.reasoning) body.thinking = { type: 'enabled', budget_tokens: thinkingBudget };
    if (systemPrompt) body.system = systemPrompt;
  } else if (format === 'gemini') {
    const query = route.apiKey ? '?alt=sse&key=' + encodeURIComponent(route.apiKey) : '?alt=sse';
    url = endpoint(route.base, 'models/' + encodeURIComponent(route.modelId) + ':streamGenerateContent') + query;
    body = {
      contents: history.map((message) => ({
        role: message.role === 'model' ? 'model' : 'user',
        parts: geminiParts(message)
      }))
    };
    if (systemPrompt) body.systemInstruction = { parts: [{ text: systemPrompt }] };
    if (route.reasoning) {
      body.generationConfig = { thinkingConfig: { thinkingLevel: reasoningLevel.toUpperCase(), includeThoughts: true } };
    }
  } else if (format === 'ollama') {
    url = endpoint(route.base, 'api/chat');
    const messages = history.map(ollamaMessage);
    if (systemPrompt) messages.unshift({ role: 'system', content: systemPrompt });
    body = { model: route.modelId, messages, stream: true };
    if (route.reasoning) body.think = reasoningLevel;
  } else {
    url = endpoint(route.base, 'chat/completions');
    const messages = history.map((message) => ({
      role: message.role === 'model' ? 'assistant' : 'user',
      content: openAIContent(message)
    }));
    if (systemPrompt) messages.unshift({ role: 'system', content: systemPrompt });
    body = { model: route.modelId, messages, stream: true };
    if (route.reasoning) body.reasoning_effort = reasoningLevel;
  }

  return { url, headers: requestHeaders(route, format), body, format };
}

function contentText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((part) => part && part.text || '').join('');
  return '';
}

function extractResponseParts(format, payload) {
  const result = { text: '', thinking: '' };
  if (!payload || typeof payload !== 'object') return result;
  if (format === 'openai') {
    const choice = payload.choices && payload.choices[0];
    const item = choice && (choice.delta || choice.message) || {};
    result.text = contentText(item.content);
    result.thinking = contentText(item.reasoning_content || item.reasoning || item.analysis);
  } else if (format === 'anthropic') {
    const delta = payload.delta || {};
    if (payload.type === 'content_block_delta' && delta.type === 'text_delta') result.text = delta.text || '';
    else if (payload.type === 'content_block_delta' && delta.type === 'thinking_delta') result.thinking = delta.thinking || '';
    else if (Array.isArray(payload.content)) {
      payload.content.forEach((part) => {
        if (part.type === 'thinking') result.thinking += part.thinking || '';
        else result.text += part.text || '';
      });
    }
  } else if (format === 'gemini') {
    const parts = payload.candidates && payload.candidates[0] && payload.candidates[0].content &&
      payload.candidates[0].content.parts;
    (parts || []).forEach((part) => {
      if (part.thought) result.thinking += part.text || '';
      else result.text += part.text || '';
    });
  } else if (format === 'ollama') {
    const message = payload.message || {};
    result.text = message.content || payload.response || '';
    result.thinking = message.thinking || payload.thinking || '';
  }
  return result;
}

function parseProviderError(body) {
  try {
    const data = JSON.parse(body);
    return (data.error && (data.error.message || data.error)) || data.message || body;
  } catch { return body; }
}

async function consumeProviderResponse(response, format, onText, onThought) {
  function accept(payload) {
    const parts = extractResponseParts(format, payload);
    if (parts.thinking && onThought) onThought(parts.thinking);
    if (parts.text) onText(parts.text);
  }
  const contentType = response.headers && response.headers.get ? response.headers.get('content-type') || '' : '';
  const isOllama = format === 'ollama';
  if (!response.body || !response.body.getReader ||
      (!isOllama && contentType && contentType.indexOf('text/event-stream') === -1)) {
    const raw = await response.text();
    if (!raw) return;
    if (isOllama) {
      raw.split(/\r?\n/).forEach((line) => {
        if (!line.trim()) return;
        try { accept(JSON.parse(line)); } catch { /* skip malformed chunk */ }
      });
    } else {
      try { accept(JSON.parse(raw)); }
      catch { throw new Error('The provider returned an unreadable response.'); }
    }
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const handleData = (data) => {
    const value = data.trim();
    if (!value || value === '[DONE]') return;
    try { accept(JSON.parse(value)); }
    catch (error) {
      if (error instanceof SyntaxError) return;
      throw error;
    }
  };
  const handleEvent = (block) => {
    if (isOllama) {
      block.split(/\r?\n/).forEach((line) => {
        if (line.trim()) handleData(line);
      });
      return;
    }
    const data = block.split(/\r?\n/).filter((line) => line.indexOf('data:') === 0)
      .map((line) => line.slice(5).trim()).join('\n');
    if (data) handleData(data);
  };

  while (true) {
    const result = await reader.read();
    buffer += decoder.decode(result.value || new Uint8Array(), { stream: !result.done });
    const blocks = buffer.split(isOllama ? /\r?\n/ : /\r?\n\r?\n/);
    buffer = blocks.pop() || '';
    blocks.forEach(handleEvent);
    if (result.done) break;
  }
  if (buffer.trim()) handleEvent(buffer);
}

async function send() {
  const rawText = els.input.value.trim();
  if (!rawText && !attachments.length) return;

  let route;
  try { route = getSelectedRoute(); }
  catch (error) {
    toast(error.message);
    openSettings();
    return;
  }
  if (route.local) {
    toast('Kumo is for stock predictions. Enter a ticker symbol to continue.');
    return;
  }
  if (!route.base) {
    toast('Add a base URL to this provider before sending.');
    openSettings();
    return;
  }

  if (activeRequestController) {
    activeRequestController.abort();
    finalizeStreaming();
  }

  const text = rawText || 'Please analyze the attached file(s).';
  const requestFiles = attachments.map((attachment) => attachment.kind === 'text'
    ? { name: attachment.name, kind: 'text', content: attachment.content }
    : { name: attachment.name, kind: 'image', mimeType: attachment.mimeType, data: attachment.data });
  const storedFiles = requestFiles.map((file) => file.kind === 'text'
    ? { ...file, content: file.content.slice(0, MAX_STORED_FILE_CHARS) }
    : file);
  const chat = activeChat() || createChat();
  chat.messages.push({ role: 'user', text, files: storedFiles });
  if (chat.title === 'New chat') {
    chat.title = rawText ? rawText.slice(0, 48) : (attachments[0] && attachments[0].name) || 'New chat';
  }
  saveChats();
  renderChatList();
  addUserBubble(rawText, attachments.map((attachment) => attachment.name), true);
  setLayout();

  attachments = [];
  renderChips();
  els.input.value = '';
  autoResize();

  const controller = new AbortController();
  activeRequestController = controller;
  setRequestStatus(true);
  showPendingIndicator();
  try {
    const request = buildProviderRequest(route, chat, requestFiles);
    const response = await fetch(request.url, {
      method: 'POST',
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: controller.signal
    });
    if (!response.ok) {
      const detail = parseProviderError((await response.text()).slice(0, 1000));
      throw new Error('Provider returned ' + response.status + (detail ? ': ' + detail : ''));
    }
    await consumeProviderResponse(response, request.format, (chunk) => {
      if (activeRequestController === controller) appendModelText(chunk);
    }, (chunk) => {
      if (activeRequestController === controller) appendThoughtText(chunk);
    });
    finalizeStreaming();
  } catch (error) {
    if (error && error.name === 'AbortError') {
      if (activeRequestController === controller) finalizeStreaming();
    } else {
      const message = error && error.message ? error.message : String(error);
      appendModelText('Request failed: ' + message);
      finalizeStreaming();
      toast(message);
    }
  } finally {
    if (activeRequestController === controller) {
      activeRequestController = null;
      setRequestStatus(false);
    }
  }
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

  if (thinking) bubble.appendChild(makeThinkingBlock(thinking, false));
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

function showPendingIndicator() {
  hidePendingIndicator();
  const row = document.createElement('div');
  row.className = 'response-loading';
  row.setAttribute('aria-label', 'Waiting for response');
  row.innerHTML = `${SPARKLE_SVG}<div class="dots"><span></span><span></span><span></span></div>`;
  pendingEl = row;
  els.chatView.appendChild(pendingEl);
}

function hidePendingIndicator() {
  if (pendingEl) {
    pendingEl.remove();
    pendingEl = null;
  }
}

function ensureModelBubble() {
  if (curMsgEl) return;
  hidePendingIndicator();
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
  curThoughtBuf = '';
  curThoughtDetails = null;
  curThoughtBody = null;
  scrollChat();
}

function makeThinkingBlock(text, open) {
  const details = document.createElement('details');
  details.className = 'thinking-block';
  details.open = !!open;
  const summary = document.createElement('summary');
  summary.textContent = 'Thinking';
  const body = document.createElement('div');
  body.className = 'thinking-content';
  body.textContent = text || '';
  details.appendChild(summary);
  details.appendChild(body);
  return details;
}

function appendThoughtText(text) {
  if (!text) return;
  ensureModelBubble();
  if (!curThoughtDetails) {
    curThoughtDetails = makeThinkingBlock('', true);
    curThoughtBody = curThoughtDetails.querySelector('.thinking-content');
    curMsgEl.querySelector('.bubble').insertBefore(curThoughtDetails, curMdEl);
  }
  curThoughtBuf += text;
  curThoughtBody.textContent = curThoughtBuf;
  scrollChat();
}

function appendModelText(text) {
  if (!text) return;
  ensureModelBubble();
  curBuf += text;
  queueRender();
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
  hidePendingIndicator();
  if (!curMsgEl) return;
  curMsgEl.querySelector('.bubble')?.classList.remove('streaming-cursor');
  if (curMdEl) renderMarkdown(curMdEl, curBuf, true);

  if (curThoughtDetails) curThoughtDetails.open = false;
  const text = curBuf.trim();
  const thinking = curThoughtBuf.trim();
  const wrap = curMsgEl;
  curMsgEl = null;
  curMdEl = null;
  curBuf = '';
  curThoughtBuf = '';
  curThoughtDetails = null;
  curThoughtBody = null;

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
      renderChatList();
    }
  } else {
    wrap.remove();
  }
  scrollChat();
}

function appendAssistantMessage(text) {
  const chat = activeChat() || createChat();
  const answer = String(text || '').trim();
  if (!answer) return;
  chat.messages.push({ role: 'model', text: answer });
  if (chat.title === 'New chat') chat.title = answer.slice(0, 48);
  saveChats();
  addModelBubble(answer, '', true);
  renderChatList();
  setLayout();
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
function closeMenus() {
  document.querySelectorAll('.menu').forEach((menu) => menu.classList.remove('open'));
  els.autoBtn?.classList.remove('open');
}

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
els.apiKeyInput.addEventListener('input', saveSettings);
els.systemPromptInput.addEventListener('input', saveSettings);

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

window.SBChat = {
  appendAssistantMessage: appendAssistantMessage
};

// ---------- init ----------
loadSettings();
loadChats();
if (!activeChat()) createChat();
renderChatList();
renderStoredMessages();
setLayout();
setRequestStatus(false);
autoResize();
// settings modal intentionally not auto-opened on load (StonkBot change)

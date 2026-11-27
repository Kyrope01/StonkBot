/* StonkBot settings: category navigation + AI provider manager (pure UI).

   - Renames the old "Connection" category to "AI Providers".
   - No provider is created by default; Google Gemini Live controls are attached
     only if the user adds Google Gemini from the provider catalog.
   - Adds custom providers: name, API format, base URL, key, models,
     thinking levels, custom headers.
   - "Auto-fetch models" pulls model IDs from the provider's own endpoint.
*/
(function () {
  'use strict';

  var modal = document.getElementById('settingsModal');
  if (!modal) return;

  var LS_PROVIDERS = 'stonkbot.providers.v1';

  var cats = Array.prototype.slice.call(modal.querySelectorAll('.settings-cat'));
  var panels = Array.prototype.slice.call(modal.querySelectorAll('.settings-panel'));
  var content = modal.querySelector('.settings-content');
  var titleEl = modal.querySelector('.settings-page-title');
  var subEl = modal.querySelector('.settings-page-sub');
  var topActions = document.getElementById('settingsTopActions');
  var listEl = document.getElementById('providerList');

  /* Live-connection nodes owned by bundle.js. */
  var legacy = {
    key: document.getElementById('apiKeyInput'),
    toggle: document.getElementById('toggleKeyVis'),
    connect: document.getElementById('connectBtn'),
    status: document.getElementById('settingsStatus')
  };
  if (legacy.toggle) legacy.toggle.hidden = true;

  var THINKING = [
    { v: 'off', l: 'Off' },
    { v: 'low', l: 'Low' },
    { v: 'medium', l: 'Medium' },
    { v: 'high', l: 'High' }
  ];

  /* ------------------------------------------------------------------ chat model registry.
     Only models TICKED in a provider's model checklist (m.checked) plus any
     locally installed Kumo models (SBModels.setLocal) appear in the chatbox
     model picker, each with its reasoning level. Replaces the old
     hard-coded Gemini list. */
  var LS_CHAT_MODEL = 'stonkbot.chatModel.v2';
  var LS_CHAT_THINKING = 'stonkbot.chatThinking.v2';
  var chatModels = [];   // what the picker shows
  var localModels = [];  // installed Kumo models, set by kumo-ui.js
  var selectedModelId = null;
  try { selectedModelId = localStorage.getItem(LS_CHAT_MODEL) || null; } catch (e) {}

  function chatModelKey(mid) { return LS_CHAT_THINKING + '.' + mid; }
  function saveChatModel() {
    try { localStorage.setItem(LS_CHAT_MODEL, selectedModelId || ''); } catch (e) {}
  }
  function saveChatThinking(mid, v) {
    try { localStorage.setItem(chatModelKey(mid), v); } catch (e) {}
  }
  function thinkingOf(m) {
    try {
      return localStorage.getItem(chatModelKey(m.id)) || m.thinking || 'off';
    } catch (e) { return m.thinking || 'off'; }
  }

  function rebuildChatModels() {
    var list = [];
    store.forEach(function (p) {
      (p.models || []).forEach(function (m) {
        if (!m.checked) return;
        list.push({
          id: p.id + '::' + m.id,
          label: m.id,
          provider: p.name,
          reasoning: m.reasoning ? (m.thinking || 'medium') : 'off',
          images: !!m.images,
          thinking: m.thinking || 'off',
          local: false
        });
      });
    });
    localModels.forEach(function (m) { list.push(m); });
    chatModels = list;
    if (!chatModels.some(function (x) { return x.id === selectedModelId; })) {
      selectedModelId = chatModels.length ? chatModels[0].id : null;
    }
    saveChatModel();
    renderModelPicker();
  }

  window.SBModels = {
    setLocal: function (list) { localModels = list || []; rebuildChatModels(); },
    sync: rebuildChatModels,
    list: function () { return chatModels.slice(); },
    current: function () {
      return chatModels.find(function (x) { return x.id === selectedModelId; }) || null;
    },
    select: function (id) {
      if (chatModels.some(function (x) { return x.id === id; })) {
        selectedModelId = id; saveChatModel(); renderModelPicker();
      }
    },
    setThinking: function (mid, v) {
      var m = chatModels.find(function (x) { return x.id === mid; });
      if (m) { m.thinking = v; m.reasoning = v; saveChatThinking(mid, v); renderModelPicker(); }
    }
  };

  var FORMATS = [
    { v: 'openai', l: 'OpenAI Compatible' },
    { v: 'anthropic', l: 'Anthropic' },
    { v: 'gemini', l: 'Gemini Native' },
    { v: 'ollama', l: 'Ollama (local)' }
  ];

  var CATALOG = [
    { id: 'anthropic', name: 'Anthropic', format: 'anthropic', base: 'https://api.anthropic.com/v1', mark: 'A' },
    { id: 'deepseek', name: 'DeepSeek', format: 'openai', base: 'https://api.deepseek.com/v1', mark: 'DS' },
    { id: 'openai', name: 'OpenAI', format: 'openai', base: 'https://api.openai.com/v1', mark: 'OA' },
    { id: 'google', name: 'Google Gemini', format: 'gemini', base: 'https://generativelanguage.googleapis.com/v1beta', mark: 'G' },
    { id: 'openrouter', name: 'OpenRouter', format: 'openai', base: 'https://openrouter.ai/api/v1', mark: 'OR' },
    { id: 'vercel', name: 'Vercel AI Gateway', format: 'openai', base: 'https://ai-gateway.vercel.sh/v1', mark: 'V' }
  ];

  var PAGES = {
    providers: { title: 'AI Providers', sub: 'Choose where your models come from.' },
    assistant: { title: 'Assistant', sub: 'Tune how StonkBot behaves.' },
    kumo: { title: 'Kumo Models', sub: 'Install and run local models on this PC.' },
    about: { title: 'About', sub: 'What this app is and how it talks to models.' }
  };

  /* ---------- tiny helpers ---------- */

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function link(path) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + path + '</svg>';
  }
  var ICONS = {
    chevron: link('<path d="M6 9l6 6 6-6"/>'),
    trash: link('<path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6 7l1 13h10l1-13"/>'),
    eye: link('<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.6"/>'),
    eyeOff: link('<path d="M4 4l16 16"/><path d="M9.9 5.3A9.9 9.9 0 0 1 12 5c6.4 0 10 6 10 6a17 17 0 0 1-3.3 3.7"/><path d="M6.4 7.3A17 17 0 0 0 2 11s3.6 6 10 6a9.7 9.7 0 0 0 3.6-.7"/>'),
    arrow: link('<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>'),
    plus: link('<path d="M12 5v14"/><path d="M5 12h14"/>'),
    alert: link('<circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16h.01"/>')
  };
  function markSvg(letter) {
    var text = String(letter || 'AI').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase();
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><text x="12" y="16" text-anchor="middle" font-family="Inter, Helvetica, Arial, sans-serif" font-size="11.5" font-weight="700" fill="currentColor">' + text + '</text></svg>';
  }
  function initials(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'AI';
    if (parts.length === 1) return parts[0].slice(0, 2);
    return parts[0][0] + parts[1][0];
  }
  function field(labelText, badgeText) {
    var f = el('div', 'prov-field');
    var l = el('label', null, labelText);
    if (badgeText) l.appendChild(el('span', 'prov-badge', badgeText));
    f.appendChild(l);
    return f;
  }
  function thinkingSelect(value) {
    var sel = el('select', 'prov-select');
    THINKING.forEach(function (t) {
      var o = el('option', null, t.l);
      o.value = t.v;
      sel.appendChild(o);
    });
    sel.value = value || 'medium';
    return sel;
  }
  function formatLabel(v) {
    for (var i = 0; i < FORMATS.length; i++) if (FORMATS[i].v === v) return FORMATS[i].l;
    return 'Custom';
  }

  /* ---------- provider store ---------- */

  function loadStore() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(LS_PROVIDERS) || 'null'); } catch (e) {}
    var list = raw && Array.isArray(raw.list) ? raw.list : [];
    // Remove the previous auto-created Google entry as well as its legacy
    // model list. Providers now appear only after the user adds one.
    list = list.filter(function (p) { return p && p.id && p.id !== 'google'; });
    list.forEach(function (p) {
      p.live = !!p.live;
      if (!Array.isArray(p.models)) p.models = [];
      p.models.forEach(function (m) {
        // Older versions showed every fetched model. Default legacy entries to
        // unchecked so a large catalog does not flood the chat picker.
        if (typeof m.checked !== 'boolean') m.checked = false;
        m.reasoning = !!m.reasoning;
        m.images = !!m.images;
        if (!m.thinking) m.thinking = m.reasoning ? 'medium' : 'off';
      });
      if (typeof p.headers !== 'string') p.headers = '';
      if (!p.thinkingDefault) p.thinkingDefault = 'medium';
      if (!p.format) p.format = 'openai';
    });
    return list;
  }

  var store = loadStore();
  var openId = null;

  function saveStore() {
    try { localStorage.setItem(LS_PROVIDERS, JSON.stringify({ list: store })); } catch (e) {}
  }

  function providerSubtitle(p) {
    return p.live ? 'Gemini Live · live stock chat' : formatLabel(p.format);
  }

  /* ---------- cards ---------- */

  function renderProviders() {
    if (!listEl) return;
    listEl.textContent = '';
    if (!store.length) {
      listEl.appendChild(el('div', 'prov-empty',
        'No providers yet. Use “+ Add AI Provider” to add one and fetch its model list.'));
      return;
    }
    store.forEach(function (p) {
      var card = buildCard(p);
      if (p.id === openId) card.classList.add('open');
      listEl.appendChild(card);
    });
  }

  function buildCard(p) {
    var card = el('article', 'prov-card');

    var row = el('div', 'prov-row');
    row.setAttribute('role', 'button');
    row.setAttribute('tabindex', '0');

    var iconBox = el('span', 'prov-icon');
    iconBox.innerHTML = markSvg(p.mark || initials(p.name));
    var meta = el('span', 'prov-meta');
    meta.appendChild(el('span', 'prov-name', p.name));
    meta.appendChild(el('span', 'prov-sub', providerSubtitle(p)));
    var actions = el('span', 'prov-actions');

    if (p.live) {
      var chip = el('span', 'prov-chip', 'Not connected');
      chip.id = 'googleProvChip';
      actions.appendChild(chip);
      if (legacy.connect) {
        legacy.connect.classList.add('prov-mini');
        legacy.connect.addEventListener('click', function (e) { e.stopPropagation(); });
        actions.appendChild(legacy.connect);
      }
    } else {
      var del = el('button', 'prov-iconbtn');
      del.type = 'button';
      del.title = 'Remove provider';
      del.innerHTML = ICONS.trash;
      del.addEventListener('click', function (e) { e.stopPropagation(); armRemove(p, del); });
      actions.appendChild(del);
    }

    var chev = el('span', 'prov-chev');
    chev.innerHTML = ICONS.chevron;
    actions.appendChild(chev);

    row.appendChild(iconBox);
    row.appendChild(meta);
    row.appendChild(actions);
    row.addEventListener('click', function () {
      var open = card.classList.toggle('open');
      openId = open ? p.id : null;
    });
    row.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); row.click(); }
    });

    var body = el('div', 'prov-body');
    card.appendChild(row);
    card.appendChild(body);

    var form = buildForm(p, { onChange: saveStore });
    body.appendChild(form.node);

    var foot = el('div', 'prov-foot');
    var cancel = el('button', 'btn', 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', function () {
      card.classList.remove('open');
      openId = null;
      renderProviders();
    });
    var save = el('button', 'btn primary', 'Save changes');
    save.type = 'button';
    save.addEventListener('click', function () {
      form.collect();
      if (!p.live) p.key = form.keyValue();
      saveStore();
      openId = p.id;
      renderProviders();
    });
    foot.appendChild(cancel);
    foot.appendChild(save);
    form.node.appendChild(foot);

    return card;
  }

  function armRemove(p, btn) {
    if (btn.dataset.armed === '1') {
      store = store.filter(function (x) { return x.id !== p.id; });
      saveStore();
      syncChatModels();
      if (openId === p.id) openId = null;
      renderProviders();
      return;
    }
    btn.dataset.armed = '1';
    btn.innerHTML = ICONS.alert;
    btn.title = 'Click again to remove';
    var timer = setTimeout(function () {
      btn.dataset.armed = '0';
      btn.innerHTML = ICONS.trash;
      btn.title = 'Remove provider';
    }, 3200);
    btn.onblur = function () { clearTimeout(timer); };
  }

  /* ---------- provider form ---------- */

  function buildForm(p, opts) {
    opts = opts || {};
    var node = el('div', 'prov-form');

    var grid = el('div', 'prov-grid2');
    var nameField = field('Provider name');
    var nameInput = el('input', 'prov-input');
    nameInput.value = p.name || '';
    nameInput.placeholder = 'My provider';
    nameField.appendChild(nameInput);

    var fmtField = field('API format');
    var fmt = el('select', 'prov-select');
    FORMATS.forEach(function (f) {
      var o = el('option', null, f.l);
      o.value = f.v;
      fmt.appendChild(o);
    });
    fmt.value = p.format || 'openai';
    fmtField.appendChild(fmt);

    grid.appendChild(nameField);
    grid.appendChild(fmtField);
    node.appendChild(grid);

    var baseField = field('Base URL');
    var baseInput = el('input', 'prov-input');
    baseInput.value = p.base || '';
    baseInput.placeholder = 'https://api.example.com/v1';
    baseInput.addEventListener('input', function () { p.base = baseInput.value.trim(); });
    baseField.appendChild(baseInput);
    node.appendChild(baseField);

    var keyField = field('API key', 'Optional');
    var keyRow = el('div', 'prov-keyrow');
    var keyInput;
    if (p.live) {
      keyInput = legacy.key;
    } else {
      keyInput = el('input', 'prov-input');
      keyInput.type = 'password';
      keyInput.value = p.key || '';
    }
    keyInput.classList.add('prov-input');
    keyInput.placeholder = p.live ? 'AIza...' : 'Enter an API key';
    keyRow.appendChild(keyInput);

    var eye = el('button', 'prov-eye');
    eye.type = 'button';
    eye.title = 'Show / hide key';
    eye.innerHTML = ICONS.eye;
    eye.addEventListener('click', function () {
      var hidden = keyInput.type === 'password';
      keyInput.type = hidden ? 'text' : 'password';
      eye.innerHTML = hidden ? ICONS.eyeOff : ICONS.eye;
    });
    keyRow.appendChild(eye);
    keyField.appendChild(keyRow);

    var metaRow = el('div', 'prov-meta-row');
    metaRow.appendChild(el('span', 'prov-hint', p.live
      ? 'Your Gemini key is stored in this browser only.'
      : 'Only needed when the endpoint requires authentication.'));
    if (!p.live && p.key) {
      var rm = el('button', 'prov-remove', 'Remove stored key');
      rm.type = 'button';
      rm.addEventListener('click', function () {
        keyInput.value = '';
        p.key = '';
        rm.remove();
      });
      metaRow.appendChild(rm);
    }
    keyField.appendChild(metaRow);
    node.appendChild(keyField);

    if (p.live && legacy.status) {
      legacy.status.classList.add('prov-hint');
      node.appendChild(legacy.status);
    }

    node.appendChild(buildModels(p, keyInput, baseInput, opts).node);
    node.appendChild(buildAdvanced(p));

    function keyValue() { return keyInput.value.trim(); }

    return {
      node: node,
      nameInput: nameInput,
      baseInput: baseInput,
      keyInput: keyInput,
      keyValue: keyValue,
      collect: function () {
        p.name = nameInput.value.trim() || p.name;
        p.format = fmt.value;
        p.base = baseInput.value.trim().replace(/\/+$/, '');
        if (!p.live) p.key = keyValue();
        if (opts.onChange) opts.onChange();
        syncChatModels();
      }
    };
  }

  /* ---------- models checklist ----------
     Fetch lists every model the endpoint exposes; the user ticks the few
     they want in the chat model picker (m.checked). */

  function buildModels(p, keyInput, baseInput, opts) {
    var sec = el('section', 'prov-models');
    var head = el('div', 'prov-models-head');
    var titleWrap = el('div');
    titleWrap.appendChild(el('h4', null, 'Models'));
    var count = el('span', 'prov-count');
    titleWrap.appendChild(count);
    head.appendChild(titleWrap);
    var fetchBtn = el('button', 'prov-fetch', 'Fetch models');
    fetchBtn.type = 'button';
    head.appendChild(fetchBtn);
    sec.appendChild(head);
    sec.appendChild(el('p', 'prov-hint',
      'Fetch every model this endpoint exposes, then tick the ones you want in the chat model picker.'));

    var table = el('table', 'prov-table');
    var thead = el('thead');
    var htr = el('tr');
    ['Chat', 'Model ID', 'Reasoning', 'Thinking', 'Images', ''].forEach(function (h) { htr.appendChild(el('th', null, h)); });
    thead.appendChild(htr);
    table.appendChild(thead);
    var tbody = el('tbody');
    table.appendChild(tbody);
    var listWrap = el('div', 'prov-models-list');
    listWrap.appendChild(table);
    sec.appendChild(listWrap);

    var errBox = el('div', 'prov-error');
    errBox.style.display = 'none';
    sec.appendChild(errBox);

    var addInput = el('input', 'prov-input');
    addInput.placeholder = 'add a model ID manually…';
    var addBtn = el('button', 'prov-add', '+ Add');
    addBtn.type = 'button';
    var addRow = el('div', 'prov-keyrow');
    addRow.style.marginTop = '8px';
    addRow.appendChild(addInput);
    addRow.appendChild(addBtn);
    sec.appendChild(addRow);

    function refresh() {
      tbody.textContent = '';
      p.models.forEach(function (m) { tbody.appendChild(modelRow(p, m, refresh)); });
      var n = (p.models || []).filter(function (m) { return m.checked; }).length;
      count.textContent = (p.models || []).length
        ? n + ' of ' + p.models.length + ' in chat'
        : '';
    }

    function changed() {
      refresh();
      syncChatModels();
      saveStore();
      if (opts.onChange) opts.onChange();
    }

    addBtn.addEventListener('click', function () {
      var id = addInput.value.trim();
      if (!id) return;
      if (!p.models.some(function (m) { return m.id === id; })) {
        p.models.push({ id: id, checked: true, reasoning: false, images: false, thinking: 'off' });
      }
      addInput.value = '';
      changed();
    });
    addInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); addBtn.click(); }
    });

    fetchBtn.addEventListener('click', function () {
      var base = baseInput.value.trim().replace(/\/+$/, '');
      fetchModels(p, base, keyInput.value.trim(), fetchBtn, errBox, changed);
    });

    refresh();
    return { node: sec, refresh: refresh };
  }

  function modelRow(p, m, refresh) {
    var tr = el('tr');
    if (m.checked) tr.classList.add('in-chat');

    var c0c = el('td');
    var chatChk = el('input');
    chatChk.type = 'checkbox';
    chatChk.checked = !!m.checked;
    chatChk.title = 'Show in chat model picker';
    c0c.appendChild(chatChk);

    var c1id = el('td');
    var idSpan = el('span', 'prov-model-id', m.id || '');
    idSpan.title = m.id || '';
    c1id.appendChild(idSpan);

    var c2r = el('td');
    var chk = el('input');
    chk.type = 'checkbox';
    chk.checked = !!m.reasoning;
    c2r.appendChild(chk);

    var c3t = el('td');
    var sel = thinkingSelect(m.thinking || 'off');
    sel.disabled = !m.reasoning;
    c3t.appendChild(sel);

    var c4i = el('td');
    var ichk = el('input');
    ichk.type = 'checkbox';
    ichk.checked = !!m.images;
    c4i.appendChild(ichk);

    var c5d = el('td');
    var del = el('button', 'prov-iconbtn');
    del.type = 'button';
    del.title = 'Remove model';
    del.innerHTML = ICONS.trash;
    c5d.appendChild(del);

    [c0c, c1id, c2r, c3t, c4i, c5d].forEach(function (c) { tr.appendChild(c); });

    chatChk.addEventListener('change', function () {
      m.checked = chatChk.checked;
      tr.classList.toggle('in-chat', m.checked);
      refresh();
      syncChatModels();
      saveStore();
    });
    chk.addEventListener('change', function () {
      m.reasoning = chk.checked;
      sel.disabled = !m.reasoning;
      if (!m.reasoning) m.thinking = 'off';
      else if (m.thinking === 'off') m.thinking = 'medium';
      sel.value = m.thinking;
      if (m.checked) syncChatModels();
      saveStore();
    });
    sel.addEventListener('change', function () {
      m.thinking = sel.value;
      if (m.checked) syncChatModels();
      saveStore();
    });
    ichk.addEventListener('change', function () {
      m.images = ichk.checked;
      saveStore();
    });
    del.addEventListener('click', function () {
      var i = p.models.indexOf(m);
      if (i >= 0) p.models.splice(i, 1);
      refresh();
      syncChatModels();
      saveStore();
    });

    return tr;
  }

  function buildAdvanced(p) {
    var d = el('details', 'prov-advanced');
    d.appendChild(el('summary', null, 'Advanced settings'));
    var inner = el('div', 'prov-advanced-body');
    inner.appendChild(el('p', 'prov-hint', 'Custom request headers'));
    var ta = el('textarea', 'prov-input prov-textarea');
    ta.rows = 3;
    ta.value = p.headers || '';
    ta.placeholder = 'X-Example: value';
    ta.addEventListener('input', function () { p.headers = ta.value; });
    inner.appendChild(ta);
    var f = field('Default thinking level');
    var sel = thinkingSelect(p.thinkingDefault || 'medium');
    sel.addEventListener('change', function () { p.thinkingDefault = sel.value; });
    f.appendChild(sel);
    inner.appendChild(f);
    d.appendChild(inner);
    return d;
  }

  /* ---------- chat model registry sync ---------- */

function syncChatModels() { rebuildChatModels(); }

/* ---------- auto-fetch models ---------- */

  function modelsRequest(p, base, key) {
    base = (base || p.base || '').trim().replace(/\/+$/, '');
    if (p.format === 'ollama') {
      return { url: base + '/api/tags', headers: {} };
    }
    if (p.format === 'gemini') {
      return { url: base + '/models' + (key ? '?key=' + encodeURIComponent(key) : ''), headers: {} };
    }
    if (p.format === 'anthropic') {
      return {
        url: base + '/models',
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }
      };
    }
    return { url: base + '/models', headers: key ? { 'Authorization': 'Bearer ' + key } : {} };
  }

  function parseModels(data) {
    var out = [];
    function push(m) {
      if (!m) return;
      var id = typeof m === 'string' ? m : (m.id || m.name || m.model || '');
      if (id) out.push(String(id));
    }
    if (Array.isArray(data)) data.forEach(push);
    else if (data && Array.isArray(data.data)) data.data.forEach(push);
    else if (data && Array.isArray(data.models)) data.models.forEach(push);
    return out.map(function (id) {
      return id.indexOf('models/') === 0 ? id.slice(7) : id;
    }).filter(Boolean);
  }

  function inferCapabilities(id) {
    var s = String(id).toLowerCase();
    var reasoning = /(^|[^a-z0-9])(o1|o3|o4)([^a-z0-9]|$)|gpt-5|reasoner|reasoning|thinking|qwq|deepseek-r/.test(s);
    var images = /gpt-4o|gpt-4\.1|gemini|vision|pixtral|llava|grok/.test(s);
    return { reasoning: reasoning, images: images };
  }

  function fetchModels(p, base, key, btn, errBox, onDone) {
    var req = modelsRequest(p, base, key);
    btn.disabled = true;
    btn.textContent = 'Fetching…';
    errBox.style.display = 'none';
    errBox.textContent = '';

    function fail(detail, body) {
      errBox.textContent = '';
      var t = el('div', 'prov-error-title');
      t.innerHTML = ICONS.alert;
      t.appendChild(el('span', null, 'Could not load models'));
      errBox.appendChild(t);
      errBox.appendChild(el('div', 'prov-error-line', 'GET ' + req.url));
      errBox.appendChild(el('div', 'prov-error-line', '→ ' + detail));
      if (body) errBox.appendChild(el('div', 'prov-error-line', body.slice(0, 300)));
      var tryBtn = el('button', 'prov-try', 'Try again');
      tryBtn.type = 'button';
      tryBtn.addEventListener('click', function () { fetchModels(p, base, key, btn, errBox, onDone); });
      errBox.appendChild(tryBtn);
      errBox.style.display = '';
    }

    fetch(req.url, { headers: req.headers, cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) {
          return res.text().then(function (txt) { fail(res.status + ' ' + res.statusText, txt); });
        }
        return res.json();
      })
      .then(function (data) {
        if (!data) return;
        var ids = parseModels(data);
        if (!ids.length) { fail('No models returned by this endpoint', ''); return; }
        var added = 0;
        ids.forEach(function (id) {
          var exists = p.models.some(function (m) { return m.id === id; });
          if (exists) return;
          var cap = inferCapabilities(id);
          // fetched models start unticked - the user chooses which few
          // appear in the chat model picker
          p.models.push({
            id: id, checked: false,
            reasoning: cap.reasoning, images: cap.images,
            thinking: cap.reasoning ? 'medium' : 'off'
          });
          added++;
        });
        onDone();
        syncChatModels();
        saveStore();
      })
      .catch(function (err) {
        fail('Request blocked by the browser (CORS) or endpoint unreachable', (err && err.message) || '');
      })
      .then(function () {
        btn.disabled = false;
        btn.textContent = 'Fetch models';
      });
  }

  /* ---------- add AI provider dialog ---------- */

  var dialog = null;
  var draft = null;

  function buildDialog() {
    if (dialog) return dialog;
    dialog = el('div', 'prov-modal hidden');
    dialog.id = 'provModal';

    var box = el('div', 'prov-dialog');
    var head = el('div', 'prov-dialog-head');
    var headText = el('div');
    var dTitle = el('h3', null, 'Add AI Provider');
    var dSub = el('p', null, 'Choose a provider to get started.');
    headText.appendChild(dTitle);
    headText.appendChild(dSub);
    var x = el('button', 'x-close', '×');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    head.appendChild(headText);
    head.appendChild(x);

    var body = el('div', 'prov-dialog-body');

    var foot = el('div', 'prov-dialog-foot');
    var progress = el('div', 'prov-progress');
    var steps = el('div', 'prov-steps');
    var s1 = el('span', 'prov-step done');
    var s2 = el('span', 'prov-step');
    steps.appendChild(s1);
    steps.appendChild(s2);
    var ptext = el('span', null, '1 of 2');
    progress.appendChild(steps);
    progress.appendChild(ptext);
    var actions = el('div', 'prov-dialog-actions');
    var cancel = el('button', 'btn', 'Cancel');
    cancel.type = 'button';
    var back = el('button', 'btn', 'Back');
    back.type = 'button';
    back.style.display = 'none';
    var submit = el('button', 'btn primary', 'Add AI Provider');
    submit.type = 'button';
    submit.style.display = 'none';
    actions.appendChild(cancel);
    actions.appendChild(back);
    actions.appendChild(submit);
    foot.appendChild(progress);
    foot.appendChild(actions);

    box.appendChild(head);
    box.appendChild(body);
    box.appendChild(foot);
    dialog.appendChild(box);
    document.body.appendChild(dialog);

    x.addEventListener('click', closeDialog);
    cancel.addEventListener('click', closeDialog);
    back.addEventListener('click', function () { step1(); });
    submit.addEventListener('click', submitDraft);
    dialog.addEventListener('click', function (e) { if (e.target === dialog) closeDialog(); });

    dialog.refs = { dTitle: dTitle, dSub: dSub, body: body, back: back, submit: submit, s1: s1, s2: s2, ptext: ptext };
    return dialog;
  }

  function step1() {
    var d = buildDialog();
    var r = d.refs;
    r.dTitle.textContent = 'Add AI Provider';
    r.dSub.textContent = 'Choose a provider to get started.';
    r.body.textContent = '';
    r.body.appendChild(el('p', 'prov-popular', 'Popular providers'));

    var tiles = el('div', 'prov-tiles');
    CATALOG.forEach(function (c) {
      var t = el('button', 'prov-tile');
      t.type = 'button';
      t.innerHTML = markSvg(c.mark);
      t.appendChild(el('span', null, c.name));
      var arrow = el('span', 'prov-tile-arrow');
      arrow.innerHTML = ICONS.arrow;
      t.appendChild(arrow);
      t.addEventListener('click', function () { step2(c); });
      tiles.appendChild(t);
    });
    r.body.appendChild(tiles);

    var custom = el('button', 'prov-custom');
    custom.type = 'button';
    custom.innerHTML = ICONS.plus;
    custom.appendChild(el('span', null, 'Custom AI provider'));
    var arrow2 = el('span', 'prov-tile-arrow');
    arrow2.innerHTML = ICONS.arrow;
    custom.appendChild(arrow2);
    custom.addEventListener('click', function () { step2(null); });
    r.body.appendChild(custom);

    r.s1.className = 'prov-step done';
    r.s2.className = 'prov-step';
    r.ptext.textContent = '1 of 2';
    r.back.style.display = 'none';
    r.submit.style.display = 'none';
    d.classList.remove('hidden');
    d.__draftForm = null;
  }

  function step2(entry) {
    var d = buildDialog();
    var mark = entry ? entry.mark : 'CP';
    draft = {
      id: 'p' + Date.now().toString(36),
      live: !!(entry && entry.id === 'google'),
      name: entry ? entry.name : '',
      format: entry ? entry.format : 'openai',
      base: entry ? entry.base : '',
      key: '',
      models: [],
      headers: '',
      thinkingDefault: 'medium',
      mark: mark
    };
    var r = d.refs;
    r.dTitle.textContent = entry ? 'Add ' + entry.name : 'Add custom AI provider';
    r.dSub.textContent = 'Add an OpenAI- or Anthropic-compatible endpoint. Setup guide ↗';
    r.body.textContent = '';
    var form = buildForm(draft, { onChange: function () {} });
    r.body.appendChild(form.node);
    r.s1.className = 'prov-step done';
    r.s2.className = 'prov-step done';
    r.ptext.textContent = '2 of 2';
    r.back.style.display = '';
    r.submit.style.display = '';
    d.__draftForm = form;
    d.classList.remove('hidden');
  }

  function submitDraft() {
    var d = buildDialog();
    var form = d.__draftForm;
    if (!form || !draft) return;
    form.collect();

    var bad = false;
    [form.nameInput, form.baseInput].forEach(function (input) {
      input.style.borderColor = input.value.trim() ? '' : '#f28b82';
      if (!input.value.trim()) bad = true;
    });
    if (bad) { form.nameInput.focus(); return; }

    store.push(draft);
    saveStore();
    syncChatModels();
    openId = draft.id;
    draft = null;
    closeDialog();
    renderProviders();
  }

  function closeDialog() {
    if (!dialog) return;
    dialog.classList.add('hidden');
    draft = null;
  }

  /* Escape closes only the add-provider dialog, never the whole settings dialog. */
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog && !dialog.classList.contains('hidden')) {
      e.preventDefault();
      e.stopPropagation();
      closeDialog();
    }
  }, true);

  /* ---------- live status chip ---------- */

  function updateChips() {
    var chip = document.getElementById('googleProvChip');
    if (!chip || !legacy.status) return;
    var txt = (legacy.status.textContent || '').toLowerCase();
    var connected = txt.indexOf('connected') !== -1 && txt.indexOf('not connected') === -1;
    var err = txt.indexOf('failed') !== -1 || txt.indexOf('error') !== -1 || txt.indexOf('no api key') !== -1;
    chip.textContent = connected ? 'Connected' : err ? 'Error' : 'Not connected';
    chip.classList.toggle('ok', connected);
    chip.classList.toggle('err', err);
  }
  if (legacy.status && window.MutationObserver) {
    new MutationObserver(updateChips).observe(legacy.status, {
      childList: true, characterData: true, subtree: true
    });
  }

  /* ---------- chatbox model picker (replaces hard-coded Gemini list) ---------- */

function renderModelPicker() {
  var autoMenu = document.getElementById('autoMenu');
  if (!autoMenu) return;
  autoMenu.textContent = '';

  var group = document.getElementById('thinkingMenuGroup');

  if (!chatModels.length) {
    autoMenu.appendChild(el('div', 'picker-empty',
      'No models yet — add a provider in Settings → AI Providers, fetch its models and tick the ones you want here.'));
    if (group) group.style.display = 'none';
    var al0 = document.getElementById('autoLabel');
    if (al0) al0.textContent = 'No model';
    return;
  }

  var selId = selectedModelId;
  if (!chatModels.some(function (m) { return m.id === selId; })) selId = chatModels[0].id;
  selectedModelId = selId;
  saveChatModel();

  var m0 = chatModels.find(function (x) { return x.id === selId; });
  var al = document.getElementById('autoLabel');
  if (al) al.textContent = m0.label;

  chatModels.forEach(function (m) {
    var on = m.id === selId;
    var b = el('button', 'sel-model' + (on ? ' sel' : ''));
    b.type = 'button';
    b.dataset.model = m.id;
    // Model IDs and provider names come from user-configured endpoints. Build
    // the picker with text nodes so an unusual ID cannot inject markup.
    b.appendChild(el('span', 'chk', on ? '✓' : ''));
    b.appendChild(el('span', 'sel-name', m.label));
    b.appendChild(el('span', 'sel-provider', m.provider));
    if (m.local) {
      b.appendChild(el('span', 'sel-reason local', 'local'));
    } else if (m.reasoning !== 'off') {
      b.appendChild(el('span', 'sel-reason', 'reasoning ' + thinkingOf(m)));
    }
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      window.SBModels.select(m.id);
    });
    autoMenu.appendChild(b);
  });

  var tg = document.getElementById('thinkingTrigger');
  var tgLabel = tg && tg.querySelector('span');
  var sub = document.getElementById('thinkingSubmenu');
  if (tgLabel) tgLabel.textContent = 'Thinking level';
  if (group) group.style.display = (m0 && !m0.local && m0.reasoning !== 'off') ? 'block' : 'none';
  if (sub) {
    sub.textContent = '';
    var cur = m0 ? thinkingOf(m0) : 'off';
    THINKING.forEach(function (t) {
      var on = t.v === cur;
      var bb = el('button');
      bb.type = 'button';
      bb.dataset.level = t.v;
      bb.innerHTML = '<span class="chk">' + (on ? '✓' : '') + '</span><span>' + t.l + '</span>';
      bb.addEventListener('click', function (e) {
        e.stopPropagation();
        window.SBModels.setThinking(selId, t.v);
        var wrap = document.getElementById('thinkingSubWrap');
        if (wrap) wrap.classList.remove('sub-open');
        renderModelPicker();
      });
      sub.appendChild(bb);
    });
  }
}

function initModelPicker() {
  var autoBtn = document.getElementById('autoBtn');
  var autoMenu = document.getElementById('autoMenu');
  if (!autoMenu || !autoBtn) return;
  autoBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    renderModelPicker();
  });
  renderModelPicker();
}

/* ---------- category navigation ---------- */

  var addBtn = el('button', 'btn primary prov-add-btn');
  addBtn.type = 'button';
  addBtn.textContent = '+ Add AI Provider';
  addBtn.addEventListener('click', function () { step1(); });

  function show(name) {
    var active = null;
    cats.forEach(function (b) {
      var on = b.dataset.cat === name;
      b.classList.toggle('active', on);
      if (on) active = b;
    });
    panels.forEach(function (p) { p.classList.toggle('active', p.dataset.panel === name); });

    var page = PAGES[name] || { title: active ? active.textContent.trim() : 'Settings', sub: '' };
    if (titleEl) titleEl.textContent = page.title;
    if (subEl) subEl.textContent = page.sub;
    if (topActions) {
      topActions.textContent = '';
      if (name === 'providers') topActions.appendChild(addBtn);
    }
    if (content) content.scrollTop = 0;
  }

  cats.forEach(function (b) {
    b.addEventListener('click', function () { show(b.dataset.cat); });
  });

  var settingsBtn = document.getElementById('settingsBtn');
  if (settingsBtn) settingsBtn.addEventListener('click', function () { show('providers'); });

  renderProviders();
  saveStore(); // persist removal of the former default Gemini provider
  updateChips();
  syncChatModels();
  initModelPicker();
  show('providers');
})();
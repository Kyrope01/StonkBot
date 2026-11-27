/* StonkBot settings: category navigation + AI provider manager (pure UI).

   - Renames the old "Connection" category to "AI Providers".
   - No provider is created by default; Gemini Native is configured only if the
     user adds Google Gemini from the provider catalog.
   - Adds custom providers with image input and per-model reasoning controls.
   - Model catalogs auto-fetch after provider setup or endpoint/key changes.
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
  var topActions = document.getElementById('settingsTopActions');
  var listEl = document.getElementById('providerList');

  /* Legacy Google API-key input owned by the chat app. */
  var legacy = {
    key: document.getElementById('apiKeyInput')
  };

  /* ------------------------------------------------------------------ chat model registry.
     Only models TICKED in a provider's model checklist (m.checked) plus the
     single Kumo model selected in Settings appear in the chatbox
     model picker with image input enabled. Replaces the old hard-coded list. */
  var LS_CHAT_MODEL = 'stonkbot.chatModel.v2';
  var chatModels = [];   // what the picker shows
  var localModels = [];  // installed Kumo models, set by kumo-ui.js
  var selectedModelId = null;
  try { selectedModelId = localStorage.getItem(LS_CHAT_MODEL) || null; } catch (e) {}

  function saveChatModel() {
    try { localStorage.setItem(LS_CHAT_MODEL, selectedModelId || ''); } catch (e) {}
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
          images: true,
          reasoning: !!m.reasoning,
          reasoningLevel: m.reasoningLevel || 'medium',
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
    resolve: function (id) {
      var model = chatModels.find(function (x) { return x.id === id; });
      if (!model) return null;
      if (model.local) return Object.assign({}, model);
      var splitAt = model.id.indexOf('::');
      if (splitAt < 0) return null;
      var providerId = model.id.slice(0, splitAt);
      var provider = store.find(function (p) { return p.id === providerId; });
      if (!provider) return null;
      return {
        id: model.id,
        label: model.label,
        provider: provider.name,
        providerId: provider.id,
        modelId: model.id.slice(splitAt + 2),
        format: provider.format || 'openai',
        base: provider.base || '',
        apiKey: provider.live && legacy.key ? legacy.key.value.trim() : (provider.key || ''),
        headers: provider.headers || '',
        images: true,
        reasoning: !!model.reasoning,
        reasoningLevel: model.reasoningLevel || 'medium',
        local: false
      };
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
    providers: { title: 'AI Providers' },
    assistant: { title: 'Assistant' },
    kumo: { title: 'Kumo Models' },
    about: { title: 'About' }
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
        m.images = true;
        var savedLevel = m.reasoningLevel || m.thinking;
        if (typeof m.reasoning !== 'boolean') m.reasoning = !!savedLevel && savedLevel !== 'off';
        m.reasoningLevel = ['low', 'medium', 'high'].indexOf(savedLevel) >= 0 ? savedLevel : 'medium';
        delete m.thinking;
      });
      if (typeof p.headers !== 'string') p.headers = '';
      delete p.thinkingDefault;
      if (!p.format) p.format = 'openai';
    });
    return list;
  }

  var store = loadStore();
  var openId = null;

  function saveStore() {
    try { localStorage.setItem(LS_PROVIDERS, JSON.stringify({ list: store })); } catch (e) {}
  }

  /* ---------- provider traffic goes through the local backend ----------
     Browser CORS blocks direct calls to provider APIs (and this app can run
     from hosted previews), so any fetch aimed at a provider base URL is
     forwarded by the backend on this PC and the answer handed back as a
     normal Response. Falls back to a direct fetch if the backend is down. */

  function backendBase() {
    try {
      var saved = JSON.parse(localStorage.getItem('stonkbot.kumo.v2') || 'null');
      if (saved && saved.backendUrl) return String(saved.backendUrl).replace(/\/+$/, '');
    } catch (e) {}
    return 'http://127.0.0.1:8000';
  }

  function isProviderUrl(url) {
    if (!url) return false;
    return store.some(function (p) {
      var b = String(p.base || '').replace(/\/+$/, '');
      return !!b && (url === b || url.indexOf(b + '/') === 0 || url.indexOf(b + '?') === 0);
    });
  }

  (function installProxy() {
    if (window.__SBProxy) return;
    window.__SBProxy = true;
    var nativeFetch = window.fetch;
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      if (!isProviderUrl(url)) return nativeFetch(input, init);
      try {
        var headers = {};
        var raw = (init && init.headers) || (input && input.headers);
        if (raw && typeof raw.forEach === 'function') {
          raw.forEach(function (v, k) { headers[k] = v; });
        } else if (raw) {
          Object.keys(raw).forEach(function (k) { headers[k] = raw[k]; });
        }
        var body = init ? init.body : undefined;
        var payload = {
          method: (init && init.method) || (input && input.method) || 'GET',
          url: url,
          headers: headers
        };
        if (body !== undefined && body !== null) payload.body = body;
        return nativeFetch(backendBase() + '/api/proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }).then(function (res) { return res.json(); })
          .then(function (data) {
            if (data.ok === false) throw new Error(data.error || 'backend proxy failed');
            var hdrs = new Headers(data.headers || {});
            return new Response(data.text || '', { status: data.status || 200, headers: hdrs });
          })
          .catch(function (err) {
            return nativeFetch(input, init);
          });
      } catch (err) {
        return nativeFetch(input, init);
      }
    };
  })();

  function providerSubtitle(p) {
    return p.live ? 'Gemini Native · Google AI API' : formatLabel(p.format);
  }

  /* ---------- cards ---------- */

  function renderProviders() {
    if (!listEl) return;
    listEl.textContent = '';
    if (!store.length) {
      listEl.appendChild(el('div', 'prov-empty', 'No providers added yet.'));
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

    if (!p.live) {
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
    if (p.base && form.autoFetch) {
      setTimeout(function () { form.autoFetch(); }, 0);
    }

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
    if (metaRow.childNodes.length) keyField.appendChild(metaRow);
    node.appendChild(keyField);

    if (!p.live) {
      keyInput.addEventListener('input', function () { p.key = keyInput.value; });
    }
    fmt.addEventListener('change', function () { p.format = fmt.value; });
    var modelsUi = buildModels(p, keyInput, baseInput, fmt, opts);
    node.appendChild(modelsUi.node);
    node.appendChild(buildAdvanced(p));

    function keyValue() { return keyInput.value.trim(); }

    return {
      node: node,
      autoFetch: modelsUi.autoFetch,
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
     Fetch every model exposed by the endpoint. Image input is enabled for all;
     the user ticks only the models they want in the chat picker. */

  var autoFetchSignatures = Object.create(null);

  function buildModels(p, keyInput, baseInput, formatInput, opts) {
    var sec = el('section', 'prov-models');
    var head = el('div', 'prov-models-head');
    var titleWrap = el('div');
    titleWrap.appendChild(el('h4', null, 'Models'));
    var count = el('span', 'prov-count');
    titleWrap.appendChild(count);
    head.appendChild(titleWrap);
    var fetchBtn = el('button', 'prov-fetch', 'Refresh');
    fetchBtn.type = 'button';
    head.appendChild(fetchBtn);
    sec.appendChild(head);
    var table = el('table', 'prov-table');
    var thead = el('thead');
    var htr = el('tr');
    ['Chat', 'Model ID', 'Reasoning', 'Level', 'Images', ''].forEach(function (h) { htr.appendChild(el('th', null, h)); });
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
      p.models.forEach(function (m) { tbody.appendChild(modelRow(p, m, changed)); });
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
        p.models.push({ id: id, checked: true, images: true, reasoning: false, reasoningLevel: 'medium' });
      }
      addInput.value = '';
      changed();
    });
    addInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); addBtn.click(); }
    });

    var autoFetchTimer = null;
    function autoFetchNow() {
      var base = baseInput.value.trim().replace(/\/+$/, '');
      var key = keyInput.value.trim();
      if (!base || fetchBtn.disabled) return null;
      var signature = JSON.stringify([base, key, formatInput.value]);
      if (autoFetchSignatures[p.id] === signature) return null;
      autoFetchSignatures[p.id] = signature;
      return fetchModels(p, base, key, fetchBtn, errBox, changed);
    }
    function scheduleAutoFetch() {
      if (opts.autoFetchInputs === false) return;
      clearTimeout(autoFetchTimer);
      autoFetchTimer = setTimeout(autoFetchNow, 650);
    }

    fetchBtn.addEventListener('click', function () {
      clearTimeout(autoFetchTimer);
      var base = baseInput.value.trim().replace(/\/+$/, '');
      var key = keyInput.value.trim();
      autoFetchSignatures[p.id] = JSON.stringify([base, key, formatInput.value]);
      fetchModels(p, base, key, fetchBtn, errBox, changed);
    });
    if (opts.autoFetchInputs !== false) {
      baseInput.addEventListener('change', scheduleAutoFetch);
      keyInput.addEventListener('change', scheduleAutoFetch);
      formatInput.addEventListener('change', scheduleAutoFetch);
    }

    refresh();
    return { node: sec, refresh: refresh, autoFetch: autoFetchNow };
  }

  function modelRow(p, m, changed) {
    var tr = el('tr');
    if (m.checked) tr.classList.add('in-chat');

    var c0 = el('td');
    var chatChk = el('input');
    chatChk.type = 'checkbox';
    chatChk.checked = !!m.checked;
    chatChk.title = 'Show in chat model picker';
    chatChk.setAttribute('aria-label', 'Show ' + m.id + ' in chat model picker');
    c0.appendChild(chatChk);

    var c1 = el('td');
    var idSpan = el('span', 'prov-model-id', m.id || '');
    idSpan.title = m.id || '';
    c1.appendChild(idSpan);

    var c2 = el('td');
    var reasoningChk = el('input');
    reasoningChk.type = 'checkbox';
    reasoningChk.checked = !!m.reasoning;
    reasoningChk.title = 'Enable reasoning for this model';
    reasoningChk.setAttribute('aria-label', 'Enable reasoning for ' + m.id);
    c2.appendChild(reasoningChk);

    var c3 = el('td');
    var level = el('select', 'prov-select prov-reasoning-level');
    [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']].forEach(function (item) {
      var option = el('option', null, item[1]);
      option.value = item[0];
      level.appendChild(option);
    });
    level.value = m.reasoningLevel || 'medium';
    level.disabled = !m.reasoning;
    level.title = 'Reasoning level';
    level.setAttribute('aria-label', 'Reasoning level for ' + m.id);
    c3.appendChild(level);

    var c4 = el('td');
    var imageChk = el('input');
    imageChk.type = 'checkbox';
    imageChk.checked = true;
    imageChk.disabled = true;
    imageChk.title = 'Image input is enabled for all models';
    imageChk.setAttribute('aria-label', 'Image input enabled');
    c4.appendChild(imageChk);
    m.images = true;

    var c5 = el('td');
    var del = el('button', 'prov-iconbtn');
    del.type = 'button';
    del.title = 'Remove model';
    del.innerHTML = ICONS.trash;
    c5.appendChild(del);

    [c0, c1, c2, c3, c4, c5].forEach(function (cell) { tr.appendChild(cell); });

    chatChk.addEventListener('change', function () {
      m.checked = chatChk.checked;
      tr.classList.toggle('in-chat', m.checked);
      changed();
    });
    reasoningChk.addEventListener('change', function () {
      m.reasoning = reasoningChk.checked;
      level.disabled = !m.reasoning;
      changed();
    });
    level.addEventListener('change', function () {
      m.reasoningLevel = level.value;
      changed();
    });
    del.addEventListener('click', function () {
      var i = p.models.indexOf(m);
      if (i >= 0) p.models.splice(i, 1);
      changed();
    });

    return tr;
  }

  function buildAdvanced(p) {
    var d = el('details', 'prov-advanced');
    d.appendChild(el('summary', null, 'Advanced settings'));
    var inner = el('div', 'prov-advanced-body');
    var ta = el('textarea', 'prov-input prov-textarea');
    ta.rows = 3;
    ta.value = p.headers || '';
    ta.placeholder = 'X-Example: value';
    ta.addEventListener('input', function () { p.headers = ta.value; });
    inner.appendChild(ta);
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

    return fetch(req.url, { headers: req.headers, cache: 'no-store' })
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
        ids.forEach(function (id) {
          var exists = p.models.some(function (m) { return m.id === id; });
          if (exists) return;
          // fetched models start unticked - the user chooses which few
          // appear in the chat model picker
          p.models.push({ id: id, checked: false, images: true, reasoning: false, reasoningLevel: 'medium' });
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
        btn.textContent = 'Refresh';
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
    headText.appendChild(dTitle);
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

    dialog.refs = { dTitle: dTitle, body: body, back: back, submit: submit, s1: s1, s2: s2, ptext: ptext };
    return dialog;
  }

  function step1() {
    var d = buildDialog();
    var r = d.refs;
    r.dTitle.textContent = 'Add AI Provider';
    r.body.textContent = '';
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
      mark: mark
    };
    var r = d.refs;
    r.dTitle.textContent = entry ? 'Add ' + entry.name : 'Add custom AI provider';
    r.body.textContent = '';
    var form = buildForm(draft, { onChange: function () {}, autoFetchInputs: false });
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

  /* ---------- chatbox model picker (replaces hard-coded Gemini list) ---------- */

function renderModelPicker() {
  var autoMenu = document.getElementById('autoMenu');
  if (!autoMenu) return;
  autoMenu.textContent = '';

  if (!chatModels.length) {
    autoMenu.appendChild(el('div', 'picker-empty', 'No models available.'));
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
    // Provider/model names are endpoint data; use text nodes rather than HTML.
    b.appendChild(el('span', 'chk', on ? '✓' : ''));
    b.appendChild(el('span', 'sel-name', m.label));
    b.appendChild(el('span', 'sel-provider', m.provider));
    if (m.reasoning) b.appendChild(el('span', 'sel-reason', 'Reasoning · ' + (m.reasoningLevel || 'medium')));
    if (m.local) b.appendChild(el('span', 'sel-local', 'local'));
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      window.SBModels.select(m.id);
      autoMenu.classList.remove('open');
      var autoBtn = document.getElementById('autoBtn');
      if (autoBtn) autoBtn.classList.remove('open');
    });
    autoMenu.appendChild(b);
  });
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

    var page = PAGES[name] || { title: active ? active.textContent.trim() : 'Settings' };
    if (titleEl) titleEl.textContent = page.title;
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
  syncChatModels();
  initModelPicker();
  show('providers');
})();
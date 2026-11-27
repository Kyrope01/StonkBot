/* StonkBot: Kumo model selection, installation, and chat prediction commands.
   The local API stays behind the scenes; only installed models are exposed to chat,
   and only the model selected in Settings is registered with the model picker.
*/
(function () {
  'use strict';

  var LS_KUMO = 'stonkbot.kumo.v2';
  var DEFAULT_BACKEND_URL = 'http://127.0.0.1:8000';
  var VARIANT_ORDER = ['small', 'medium', 'large', 'relational'];
  var cfg = {
    backendUrl: DEFAULT_BACKEND_URL,
    rootDir: '~/StonkBot',
    installVariant: 'large',
    selectedVariant: '',
    modelsDir: '',
    task: 'classification'
  };
  var installedModels = [];
  var activeModelsDir = '';

  try {
    var saved = JSON.parse(localStorage.getItem(LS_KUMO) || 'null');
    if (saved) {
      if (saved.backendUrl) cfg.backendUrl = saved.backendUrl;
      if (saved.rootDir) cfg.rootDir = saved.rootDir;
      if (saved.installVariant) cfg.installVariant = saved.installVariant;
      else if (saved.variant) cfg.installVariant = saved.variant;
      if (saved.selectedVariant) cfg.selectedVariant = saved.selectedVariant;
      else if (saved.variant) cfg.selectedVariant = saved.variant;
      if (saved.modelsDir) cfg.modelsDir = saved.modelsDir;
      if (saved.task) cfg.task = saved.task;
    }
  } catch (e) {}

  if (VARIANT_ORDER.indexOf(cfg.installVariant) < 0) cfg.installVariant = 'large';
  if (VARIANT_ORDER.indexOf(cfg.selectedVariant) < 0) cfg.selectedVariant = '';

  function saveCfg() {
    try {
      localStorage.setItem(LS_KUMO, JSON.stringify({
        backendUrl: cfg.backendUrl,
        rootDir: cfg.rootDir,
        installVariant: cfg.installVariant,
        selectedVariant: cfg.selectedVariant,
        modelsDir: cfg.modelsDir,
        task: cfg.task
      }));
    } catch (e) {}
  }

  function $(id) { return document.getElementById(id); }
  function text(el, value) { if (el) el.textContent = value == null ? '' : String(value); }

  function chip(id, label, cls) {
    var el = $(id);
    if (!el) return;
    el.textContent = label;
    el.classList.remove('ok', 'err');
    if (cls) el.classList.add(cls);
  }

  function isArenaPreview() {
    return /\.e2b\.app$/i.test((window.location && window.location.hostname) || '');
  }

  function backendBase() {
    return isArenaPreview() ? '' : (cfg.backendUrl || DEFAULT_BACKEND_URL).replace(/\/+$/, '');
  }

  function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || 'GET', headers: {} };
    if (opts.body) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    return fetch(backendBase() + path, init).then(function (res) {
      return res.json().catch(function () {
        throw new Error('Kumo service returned ' + res.status);
      }).then(function (data) {
        if (!res.ok || data.ok === false) {
          throw new Error(data.error || ('HTTP ' + res.status));
        }
        return data;
      });
    });
  }

  function modelByVariant(variant) {
    return installedModels.filter(function (model) { return model.variant === variant; })[0] || null;
  }

  function syncChatModel() {
    var selected = modelByVariant(cfg.selectedVariant);
    var modelSelect = $('kumoModelSelect');
    if (modelSelect) modelSelect.value = selected ? selected.variant : '';

    if (selected) chip('kumoModelChip', 'Selected', 'ok');
    else chip('kumoModelChip', installedModels.length ? 'Choose model' : 'No models', '');

    if (window.SBModels && window.SBModels.setLocal) {
      window.SBModels.setLocal(selected ? [{
        id: 'kumo::' + selected.variant,
        label: selected.label || ('Kumo ' + selected.variant),
        provider: 'Kumo · local',
        variant: selected.variant,
        images: false,
        local: true
      }] : []);
    }
  }

  function syncInstallStatus() {
    var installed = !!modelByVariant(cfg.installVariant);
    chip('kumoInstallChip', installed ? 'Installed' : 'Not installed', installed ? 'ok' : '');
  }

  function renderInstalledModels() {
    var select = $('kumoModelSelect');
    if (select) {
      select.textContent = '';
      var placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = installedModels.length ? 'Choose an installed model' : 'No models installed';
      select.appendChild(placeholder);
      installedModels.forEach(function (model) {
        var option = document.createElement('option');
        option.value = model.variant;
        option.textContent = (model.label || ('Kumo ' + model.variant)) + ' · ' + model.size_mb + ' MB';
        select.appendChild(option);
      });
      select.disabled = !installedModels.length;
    }
    syncChatModel();
    syncInstallStatus();
  }

  function setSelectedModel(variant) {
    cfg.selectedVariant = modelByVariant(variant) ? variant : '';
    saveCfg();
    syncChatModel();
  }

  function listInstalled(folder) {
    var requested = typeof folder === 'string' ? folder.trim() : (cfg.modelsDir || '').trim();
    var query = requested ? '?folder=' + encodeURIComponent(requested) : '';
    return api('/api/models' + query).then(function (res) {
      if (res.root_dir) cfg.rootDir = res.root_dir;
      activeModelsDir = res.models_dir || requested || (cfg.rootDir.replace(/\/+$/, '') + '/models');
      if (requested) cfg.modelsDir = activeModelsDir;
      var folderInput = $('kumoModelsDir');
      if (folderInput) folderInput.value = activeModelsDir;

      installedModels = (res.models || []).filter(function (model) {
        return VARIANT_ORDER.indexOf(model.variant) >= 0;
      }).sort(function (a, b) {
        return VARIANT_ORDER.indexOf(a.variant) - VARIANT_ORDER.indexOf(b.variant);
      });

      if (!modelByVariant(cfg.selectedVariant) && installedModels.length === 1) {
        cfg.selectedVariant = installedModels[0].variant;
      } else if (!modelByVariant(cfg.selectedVariant)) {
        cfg.selectedVariant = '';
      }
      saveCfg();
      renderInstalledModels();
      text($('kumoScanInfo'), installedModels.length
        ? installedModels.length + ' Kumo model variant' + (installedModels.length === 1 ? '' : 's') + ' found in ' + activeModelsDir + '.'
        : 'No installed Kumo weights found in ' + activeModelsDir + '.');
      return res;
    }).catch(function (err) {
      installedModels = [];
      cfg.selectedVariant = '';
      renderInstalledModels();
      chip('kumoInstallChip', 'Unavailable', 'err');
      text($('kumoScanInfo'), 'Could not scan that folder: ' + err.message);
      return null;
    });
  }

  function scanModels() {
    var input = $('kumoModelsDir');
    var button = $('kumoScanModelsBtn');
    var folder = input ? input.value.trim() : '';
    cfg.modelsDir = folder;
    saveCfg();
    text($('kumoScanInfo'), 'Scanning for Kumo weights…');
    if (button) {
      button.disabled = true;
      button.textContent = 'Scanning…';
    }
    return listInstalled(folder).then(function (res) {
      if (button) {
        button.disabled = false;
        button.textContent = 'Scan';
      }
      return res;
    });
  }

  function pollJob(jobId) {
    return new Promise(function (resolve, reject) {
      var tries = 0;
      function tick() {
        api('/api/jobs/' + encodeURIComponent(jobId)).then(function (res) {
          var job = res.job;
          if (job.state === 'done' || job.state === 'error') return resolve(job);
          tries += 1;
          if (tries > 600) return reject(new Error('Model installation timed out.'));
          text($('kumoInstallInfo'), job.message || 'Installing…');
          setTimeout(tick, 1500);
        }).catch(reject);
      }
      tick();
    });
  }

  function installModel() {
    var btn = $('kumoInstallBtn');
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    btn.textContent = 'Installing…';
    chip('kumoInstallChip', 'Downloading', '');
    text($('kumoInstallInfo'), 'Preparing ' + cfg.installVariant + '…');

    var folderInput = $('kumoModelsDir');
    var modelsDir = (folderInput && folderInput.value.trim()) || activeModelsDir || cfg.rootDir.replace(/\/+$/, '') + '/models';
    cfg.modelsDir = modelsDir;
    saveCfg();
    return api('/api/download-model', {
      method: 'POST',
      body: { variant: cfg.installVariant, task: cfg.task, folder: modelsDir }
    }).then(function (res) {
      return pollJob(res.job.id);
    }).then(function (job) {
      if (job.state === 'done') {
        cfg.selectedVariant = cfg.installVariant;
        text($('kumoInstallInfo'), job.message || 'Model installed.');
      } else {
        text($('kumoInstallInfo'), job.message || 'Installation failed.');
      }
      saveCfg();
      return listInstalled();
    }).catch(function (err) {
      chip('kumoInstallChip', 'Failed', 'err');
      text($('kumoInstallInfo'), 'Install failed: ' + err.message);
    }).then(function () {
      btn.disabled = false;
      btn.textContent = 'Install';
    });
  }

  function setComposer(input, value) {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function runSlash(kind, ticker, input) {
    if (kind === 'predict' && !modelByVariant(cfg.selectedVariant)) {
      setComposer(input, 'Select an installed Kumo model in Settings to run a prediction.');
      return Promise.resolve(null);
    }

    setComposer(input, 'Kumo is working on ' + ticker + '…');
    var request = kind === 'yoink'
      ? api('/api/yoink', { method: 'POST', body: { ticker: ticker, folder: cfg.rootDir } })
      : api('/api/predict', {
          method: 'POST',
          body: {
            ticker: ticker,
            folder: cfg.rootDir,
            models_dir: activeModelsDir || cfg.modelsDir || cfg.rootDir.replace(/\/+$/, '') + '/models',
            variant: cfg.selectedVariant,
            task: cfg.task
          }
        });

    return request.then(function (res) {
      var message;
      if (kind === 'yoink') {
        message = 'Data for ' + res.ticker + ': fetched ' + res.rows + ' daily rows (' +
          res.first + ' → ' + res.last + ' ' + (res.currency || '') + '), saved to ' + res.path;
      } else {
        var probabilities = res.probabilities || {};
        var summary = Object.keys(probabilities).map(function (key) {
          return key.toUpperCase() + ' ' + (probabilities[key] * 100).toFixed(1) + '%';
        }).join(' / ');
        message = (res.variant || cfg.selectedVariant) + ' prediction for ' + res.ticker +
          ' (' + res.predict_for + '): ' + (res.prediction || '?') +
          (summary ? ' · ' + summary : '') + ' (last close ' + res.last_close + ')';
      }

      var current = window.SBModels && window.SBModels.current ? window.SBModels.current() : null;
      if (current && current.local && window.SBChat && window.SBChat.appendAssistantMessage) {
        setComposer(input, '');
        window.SBChat.appendAssistantMessage(message);
      } else {
        setComposer(input, message);
        var send = $('sendBtn');
        if (send) send.click();
      }
      return message;
    }).catch(function (err) {
      setComposer(input, 'Kumo failed for ' + ticker + ': ' + err.message);
      return null;
    });
  }

  function initSlashCommands() {
    var input = $('input');
    var send = $('sendBtn');
    if (!input) return;

    function commandFor(raw) {
      var slash = raw.match(/^\/(predict|yoink)\s+([A-Za-z0-9.^_-]+)\s*$/);
      if (slash) return { kind: slash[1].toLowerCase(), ticker: slash[2].toUpperCase() };
      var current = window.SBModels && window.SBModels.current ? window.SBModels.current() : null;
      var ticker = current && current.local ? raw.match(/^([A-Za-z0-9.^_-]+)$/) : null;
      return ticker ? { kind: 'predict', ticker: ticker[1].toUpperCase() } : null;
    }

    input.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.metaKey) return;
      var raw = (input.value || '').trim();
      if (!raw) return;
      var command = commandFor(raw);
      if (!command) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      runSlash(command.kind, command.ticker, input);
    }, true);

    if (send) send.addEventListener('click', function (event) {
      var raw = (input.value || '').trim();
      if (!raw) return;
      var command = commandFor(raw);
      if (!command) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      runSlash(command.kind, command.ticker, input);
    }, true);
  }

  var modelSelect = $('kumoModelSelect');
  if (modelSelect) modelSelect.addEventListener('change', function () { setSelectedModel(this.value); });

  var scanButton = $('kumoScanModelsBtn');
  if (scanButton) scanButton.addEventListener('click', scanModels);
  var modelsDirInput = $('kumoModelsDir');
  if (modelsDirInput) modelsDirInput.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      scanModels();
    }
  });

  var installSelect = $('kumoVariant');
  if (installSelect) {
    installSelect.value = cfg.installVariant;
    installSelect.addEventListener('change', function () {
      cfg.installVariant = this.value;
      saveCfg();
      syncInstallStatus();
    });
  }

  var installButton = $('kumoInstallBtn');
  if (installButton) installButton.addEventListener('click', installModel);

  Array.prototype.forEach.call(document.querySelectorAll('.settings-cat[data-cat="kumo"]'), function (button) {
    button.addEventListener('click', function () {
      var folderInput = $('kumoModelsDir');
      var folder = folderInput && folderInput.value.trim();
      listInstalled(folder || undefined);
    });
  });

  initSlashCommands();
  listInstalled();
})();

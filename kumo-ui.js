/* StonkBot: Kumo Models panel - simpler install flow.

   Default variant: Tabular Large. Two ways to start:
   1. Install Kumo weights into the chosen folder (downloads from Hugging Face,
      public, no account).
   2. Adopt an existing folder on this PC - the backend lays it out as
      models/, data/ (prices/news/earnings), predictions/, logs/.
   Everything is stored under one StonkBot folder on the user's PC.
*/
(function () {
  'use strict';

  var LS_KUMO = 'stonkbot.kumo.v2';

  var cfg = {
    backendUrl: 'http://127.0.0.1:8000',
    rootDir: '~/StonkBot',
    variant: 'large',
    task: 'classification'
  };
  try {
    var saved = JSON.parse(localStorage.getItem(LS_KUMO) || 'null');
    if (saved) Object.keys(cfg).forEach(function (k) { if (saved[k]) cfg[k] = saved[k]; });
  } catch (e) {}

  function saveCfg() {
    try { localStorage.setItem(LS_KUMO, JSON.stringify(cfg)); } catch (e) {}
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

  function row(label, value, cls) {
    var r = document.createElement('div');
    r.className = 'kumo-row';
    var b = document.createElement('b');
    b.textContent = label;
    var s = document.createElement('span');
    s.textContent = value;
    if (cls) s.className = cls;
    r.appendChild(b);
    r.appendChild(s);
    return r;
  }

  function isArenaPreview() {
    return /\.e2b\.app$/i.test((window.location && window.location.hostname) || '');
  }

  function backendBase() {
    return isArenaPreview() ? '' : cfg.backendUrl.replace(/\/+$/, '');
  }

  function api(path, opts) {
    opts = opts || {};
    var url = backendBase() + path;
    var init = { method: opts.method || 'GET', headers: {} };
    if (opts.body) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    return fetch(url, init).then(function (res) {
      return res.json().catch(function () {
        throw new Error('backend returned ' + res.status);
      }).then(function (data) {
        if (!res.ok || data.ok === false) {
          throw new Error(data.error || ('HTTP ' + res.status));
        }
        return data;
      });
    });
  }

  /* ---------- backend ---------- */

  function testBackend() {
    chip('kumoBackendChip', 'Checking...');
    text($('kumoBackendInfo'), '');
    return api('/api/health').then(function (h) {
      chip('kumoBackendChip', 'Online', 'ok');
      text($('kumoBackendInfo'), 'Python ' + h.python + ' | torch ' + (h.torch || 'missing') +
        ' | device ' + (h.device || '?') + ' | sdm ' + (h.sdm || 'missing') +
        ' | root: ' + h.root_dir);
      if (h.root_dir && $('kumoStorageInfo')) text($('kumoStorageInfo'), 'Current folder: ' + h.root_dir);
      loadStorageTree();
      listInstalled();
      return h;
    }).catch(function (err) {
      chip('kumoBackendChip', 'Offline', 'err');
      text($('kumoBackendInfo'), 'Cannot reach ' + (backendBase() || window.location.origin) + ' - ' + err.message);
      throw err;
    });
  }

  function loadStorageTree() {
    return api('/api/storage/tree?folder=' + encodeURIComponent(cfg.rootDir))
      .then(function (res) {
        var info = [];
        Object.keys(res.counts || {}).forEach(function (k) {
          var c = res.counts[k];
          if (c) info.push(k + ' (' + c + ' files)');
        });
        text($('kumoStorageInfo'), 'Current folder: ' + res.root + (info.length ? ' · ' + info.join(', ') : ''));
        return res;
      }).catch(function () {});
  }

  /* ---------- existing folder on this PC ---------- */

  function renderFolderList() {
    return api('/api/folders/scan').then(function (res) {
      var host = $('kumoFolderList');
      host.textContent = '';
      var current = res.current;
      (res.folders || []).forEach(function (f) {
        var r = document.createElement('div');
        r.className = 'kumo-row';
        var left = document.createElement('span');
        left.textContent = f.path + ' · ' + (f.size_mb || 0) + ' MB';
        var right = document.createElement('span');
        var use = document.createElement('button');
        use.type = 'button';
        use.className = 'prov-fetch';
        use.textContent = f.is_current ? 'Current' : 'Use folder';
        use.disabled = f.is_current;
        use.addEventListener('click', function () { initFolder(f.path); });
        right.appendChild(use);
        if (!f.is_current && f.path.toLowerCase().indexOf('tradingdata') >= 0) {
          var ren = document.createElement('button');
          ren.type = 'button';
          ren.className = 'prov-fetch';
          ren.textContent = 'Rename to StonkBot';
          ren.addEventListener('click', function () { renameFolder(f.path); });
          right.appendChild(ren);
        }
        r.appendChild(left);
        r.appendChild(right);
        host.appendChild(r);
      });
      return res;
    }).catch(function (err) {
      text($('kumoStorageInfo'), 'Folder scan failed: ' + err.message);
    });
  }

  function initFolder(folder) {
    return api('/api/storage/init', { method: 'POST', body: { folder: folder } }).then(function (res) {
      cfg.rootDir = res.root_dir; saveCfg();
      if ($('kumoModelsDir')) $('kumoModelsDir').value = res.root_dir + '/models';
      text($('kumoStorageInfo'), 'Using folder: ' + res.root_dir);
      renderFolderList();
      listInstalled();
      return res;
    }).catch(function (err) {
      text($('kumoStorageInfo'), 'Failed: ' + err.message);
      throw err;
    });
  }

  function renameFolder(src) {
    return api('/api/storage/rename', { method: 'POST', body: { from: src, to: '~/StonkBot' } }).then(function (res) {
      cfg.rootDir = res.root_dir; saveCfg();
      text($('kumoStorageInfo'), 'Renamed to StonkBot: ' + res.root_dir);
      renderFolderList();
      listInstalled();
      return res;
    }).catch(function (err) {
      text($('kumoStorageInfo'), 'Rename failed: ' + err.message);
      throw err;
    });
  }

  /* ---------- models ---------- */

  function listInstalled() {
    return api('/api/models').then(function (res) {
      var host = $('kumoInstalledList');
      if (host) {
        host.textContent = '';
        if (!res.models || !res.models.length) {
          host.appendChild(row('Installed models', 'none yet'));
        } else {
          res.models.forEach(function (m) {
            host.appendChild(row(m.label, m.size_mb + ' MB', 'kumo-ok'));
          });
        }
      }
      var small = (res.models || []).filter(function (m) { return m.variant === cfg.variant; })[0];
      chip('kumoInstallChip', small ? 'Installed' : 'Not installed', small ? 'ok' : '');
      // installed Kumo models become selectable entries in the chat picker
      if (window.SBModels && window.SBModels.setLocal) {
        window.SBModels.setLocal((res.models || []).map(function (m) {
          return {
            id: 'kumo::' + m.variant,
            label: 'Kumo ' + m.variant,
            provider: 'local · this PC',
            images: true,
            local: true
          };
        }));
      }
      return res;
    }).catch(function (err) {
      chip('kumoInstallChip', 'Offline', 'err');
      return null;
    });
  }

  function pollJob(jobId) {
    return new Promise(function (resolve, reject) {
      var tries = 0;
      function tick() {
        api('/api/jobs/' + jobId).then(function (res) {
          var job = res.job;
          if (job.state === 'done' || job.state === 'error') return resolve(job);
          tries++;
          if (tries > 600) return reject(new Error('install timed out'));
          text($('kumoInstallInfo'), job.message);
          setTimeout(tick, 1500);
        }).catch(reject);
      }
      tick();
    });
  }

  function installModel() {
    var btn = $('kumoInstallBtn');
    btn.disabled = true;
    btn.textContent = 'Installing...';
    chip('kumoInstallChip', 'Downloading', '');
    var modelsDir = cfg.rootDir.replace(/\/+$/, '') + '/models';
    text($('kumoInstallInfo'), 'Downloading ' + cfg.variant + ' from Hugging Face. Large models take a while.');
    return api('/api/download-model', {
      method: 'POST',
      body: { variant: cfg.variant, task: cfg.task, folder: modelsDir }
    }).then(function (res) {
      return pollJob(res.job.id);
    }).then(function (job) {
      if (job.state === 'done') {
        chip('kumoInstallChip', 'Installed', 'ok');
        text($('kumoInstallInfo'), job.message + (job.result && job.result.size_mb ? ' (' + job.result.size_mb + ' MB)' : ''));
      } else {
        chip('kumoInstallChip', 'Failed', 'err');
        text($('kumoInstallInfo'), job.message);
      }
      return listInstalled();
    }).catch(function (err) {
      chip('kumoInstallChip', 'Failed', 'err');
      text($('kumoInstallInfo'), 'Install failed: ' + err.message);
    }).then(function () {
      btn.disabled = false;
      btn.textContent = 'Install';
    });
  }

  /* ---------- predict / check ---------- */

  function predict() {
    var btn = $('kumoPredictBtn');
    btn.disabled = true;
    chip('kumoPredictChip', 'Running', '');
    text($('kumoPredictInfo'), 'Fetching prices and running Kumo on CPU...');
    return api('/api/predict', {
      method: 'POST',
      body: {
        ticker: cfg.ticker || 'RELIANCE.NS',
        folder: cfg.rootDir,
        models_dir: cfg.rootDir.replace(/\/+$/, '') + '/models',
        variant: cfg.variant,
        task: cfg.task
      }
    }).then(function (res) {
      var probs = res.probabilities || {};
      var bits = Object.keys(probs).map(function (k) { return k.toUpperCase() + ' ' + (probs[k] * 100).toFixed(1) + '%'; });
      chip('kumoPredictChip', res.prediction || 'Done', 'ok');
      text($('kumoPredictInfo'), res.ticker + ' for ' + res.predict_for + ' -> ' + (res.prediction || '?') +
        ' (' + bits.join(' / ') + ') from ' + res.context_days + ' days, close ' + res.last_close);
      return loadStorageTree();
    }).catch(function (err) {
      chip('kumoPredictChip', 'Failed', 'err');
      text($('kumoPredictInfo'), 'Prediction failed: ' + err.message);
    }).then(function () {
      btn.disabled = false;
    });
  }

  function checkScoreboard() {
    var btn = $('kumoCheckBtn');
    btn.disabled = true;
    return api('/api/check?folder=' + encodeURIComponent(cfg.rootDir)).then(function (res) {
      var host = $('kumoScoreboard');
      if (host) {
        host.textContent = '';
        host.appendChild(row('Record', res.record || '0-0', res.wins ? 'kumo-ok' : 'kumo-muted'));
        (res.results || []).slice().reverse().forEach(function (r) {
          host.appendChild(row(
            r.made_at + ' | ' + r.ticker + ' | ' + (r.prediction || '?'),
            (r.outcome || 'pending') + (r.actual_close ? ' | actual ' + r.actual_close : ''),
            r.outcome === 'CORRECT' ? 'kumo-ok' : r.outcome === 'WRONG' ? 'kumo-bad' : 'kumo-muted'
          ));
        });
      }
      return res;
    }).catch(function (err) {
      text($('kumoPredictInfo'), 'Scoreboard failed: ' + err.message);
    }).then(function () {
      btn.disabled = false;
    });
  }

  /* ---------- chat slash commands ---------- */

  function setComposer(input, value) {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function runSlash(kind, ticker, input) {
    setComposer(input, 'Kumo is working on ' + ticker + '...');
    var req = kind === 'yoink'
      ? api('/api/yoink', { method: 'POST', body: { ticker: ticker, folder: cfg.rootDir } })
      : api('/api/predict', {
          method: 'POST',
          body: {
            ticker: ticker, folder: cfg.rootDir, models_dir: cfg.rootDir.replace(/\/+$/, '') + '/models',
            variant: cfg.variant, task: cfg.task
          }
        });
    return req.then(function (res) {
      var msg;
      if (kind === 'yoink') {
        msg = 'Data for ' + res.ticker + ': fetched ' + res.rows + ' daily rows (' +
          res.first + ' -> ' + res.last + ' ' + (res.currency || '') + '), saved to ' + res.path;
      } else {
        var probs = res.probabilities || {};
        var bits = Object.keys(probs).map(function (k) {
          return k.toUpperCase() + ' ' + (probs[k] * 100).toFixed(1) + '%';
        }).join(' / ');
        msg = 'Kumo ' + res.variant + ' prediction for ' + res.ticker + ' (' + res.predict_for + '): ' +
          (res.prediction || '?') + ' - ' + bits + ' (from ' + res.context_days +
          ' trading days, last close ' + res.last_close + ')';
      }
      var current = window.SBModels && window.SBModels.current ? window.SBModels.current() : null;
      if (current && current.local && window.SBChat && window.SBChat.appendAssistantMessage) {
        setComposer(input, '');
        window.SBChat.appendAssistantMessage(msg);
      } else {
        setComposer(input, msg);
        var send = document.getElementById('sendBtn');
        if (send) send.click();
      }
      return msg;
    }).catch(function (err) {
      setComposer(input, 'Kumo failed for ' + ticker + ': ' + err.message);
      return null;
    });
  }

  function initSlashCommands() {
    var input = document.getElementById('input');
    var send = document.getElementById('sendBtn');
    if (!input) return;

    function commandFor(raw) {
      var slash = raw.match(/^\/(predict|yoink)\s+([A-Za-z0-9.^_-]+)\s*$/);
      if (slash) return { kind: slash[1].toLowerCase(), ticker: slash[2].toUpperCase() };
      var current = window.SBModels && window.SBModels.current ? window.SBModels.current() : null;
      var ticker = current && current.local ? raw.match(/^([A-Za-z0-9.^_-]+)$/) : null;
      return ticker ? { kind: 'predict', ticker: ticker[1].toUpperCase() } : null;
    }

    input.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey) return;
      var raw = (input.value || '').trim();
      if (!raw) return;
      var command = commandFor(raw);
      if (!command) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      runSlash(command.kind, command.ticker, input);
    }, true);

    if (send) send.addEventListener('click', function (e) {
      var raw = (input.value || '').trim();
      if (!raw) return;
      var command = commandFor(raw);
      if (!command) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      runSlash(command.kind, command.ticker, input);
    }, true);
  }

  /* ---------- wiring ---------- */

  function syncInputs() {
    if ($('kumoBackendUrl')) {
      $('kumoBackendUrl').value = isArenaPreview() ? window.location.origin : cfg.backendUrl;
      $('kumoBackendUrl').disabled = isArenaPreview();
    }
    if ($('kumoVariant')) $('kumoVariant').value = cfg.variant;
    if ($('kumoModelsDir')) $('kumoModelsDir').value = cfg.rootDir.replace(/\/+$/, '') + '/models';
    if ($('kumoTicker')) $('kumoTicker').value = cfg.ticker || 'RELIANCE.NS';
  }

  function bind(id, event, fn) {
    var el = $(id);
    if (el) el.addEventListener(event, fn);
  }

  bind('kumoBackendUrl', 'input', function () { cfg.backendUrl = this.value.trim(); saveCfg(); });
  bind('kumoVariant', 'change', function () { cfg.variant = this.value; saveCfg(); listInstalled(); });
  bind('kumoTask', 'change', function () { cfg.task = this.value; saveCfg(); });
  bind('kumoTicker', 'input', function () { cfg.ticker = this.value.trim(); saveCfg(); });
  bind('kumoTestBackend', 'click', function () { testBackend(); });
  bind('kumoInstallBtn', 'click', function () { installModel(); });
  bind('kumoPredictBtn', 'click', function () { predict(); });
  bind('kumoCheckBtn', 'click', function () { checkScoreboard(); });

  syncInputs();
  initSlashCommands();
  testBackend().then(listInstalled).then(renderFolderList).catch(function () {});
})();

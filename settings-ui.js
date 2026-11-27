/* StonkBot settings: fullscreen category navigation (pure UI). */
(function () {
  var modal = document.getElementById('settingsModal');
  if (!modal) return;

  var cats = Array.prototype.slice.call(modal.querySelectorAll('.settings-cat'));
  var panels = Array.prototype.slice.call(modal.querySelectorAll('.settings-panel'));
  var content = modal.querySelector('.settings-content');
  var title = modal.querySelector('.settings-page-title');

  function show(name) {
    var active = null;
    cats.forEach(function (b) {
      var on = b.dataset.cat === name;
      b.classList.toggle('active', on);
      if (on) active = b;
    });
    panels.forEach(function (p) { p.classList.toggle('active', p.dataset.panel === name); });
    if (title && active) title.textContent = active.textContent.trim();
    if (content) content.scrollTop = 0;
  }

  cats.forEach(function (b) {
    b.addEventListener('click', function () { show(b.dataset.cat); });
  });

  // Always land on Connection when the dialog opens.
  var btn = document.getElementById('settingsBtn');
  if (btn) btn.addEventListener('click', function () { show('connection'); });
})();

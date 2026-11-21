/* Check the public release advertised in the page and refresh its asset sizes. */
(function () {
  var rows = document.querySelectorAll('[data-status="downloads"]');
  var sizes = document.querySelectorAll('[data-size]');
  var tag = document.documentElement.dataset.releaseTag;
  if ((!rows.length && !sizes.length) || !tag || !window.fetch) return;

  function setStatus(text, cls) {
    rows.forEach(function (row) {
      row.textContent = text;
      row.className = cls;
    });
  }

  fetch('https://api.github.com/repos/SHASHWAT-MISHRA-997/SMARAN.AI-downloads/releases/tags/' + encodeURIComponent(tag),
        { headers: { Accept: 'application/vnd.github+json' } })
    .then(function (response) {
      if (!response.ok) throw new Error(response.status);
      return response.json();
    })
    .then(function (release) {
      var assets = (release.assets || []).filter(function (asset) {
        return asset.state === 'uploaded' && asset.size > 0;
      });
      setStatus(assets.length ? 'OPERATIONAL' : 'NO FILES', assets.length ? 'status-ok' : 'status-wait');
      sizes.forEach(function (node) {
        var asset = assets.find(function (item) { return item.name === node.dataset.size; });
        if (!asset) return;
        var value = asset.size / (node.dataset.unit === 'mb' ? 1000000 : 1048576);
        node.textContent = (value >= 100 ? Math.round(value) : Math.round(value * 10) / 10) + ' MB';
      });
    })
    .catch(function () { setStatus('COULD NOT CHECK', 'status-wait'); });
})();

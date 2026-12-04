(function () {
  try {
    var saved = window.localStorage.getItem('motion.admin.theme.v2');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (saved === 'dark') {
      document.documentElement.dataset.theme = 'dark';
      if (meta) meta.setAttribute('content', '#0f1019');
    } else if (saved === 'classic') {
      delete document.documentElement.dataset.theme;
      if (meta) meta.setAttribute('content', '#008657');
    } else {
      document.documentElement.dataset.theme = 'lime';
      if (meta) meta.setAttribute('content', '#f6f8f7');
    }
  } catch {
    document.documentElement.dataset.theme = 'lime';
  }
})();

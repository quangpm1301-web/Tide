// Runs synchronously before first paint to prevent white/theme/pre-mount text flash on reload.
(function () {
  try {
    var root = document.documentElement;
    root.classList.add('tide-js');
    var theme = localStorage.getItem('tide_theme');
    if (theme === 'night') {
      root.setAttribute('data-theme', 'night');
    } else if (theme === 'light') {
      root.setAttribute('data-theme', 'light');
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      root.setAttribute('data-theme', 'night');
    }
    var lang = localStorage.getItem('tide_lang');
    if (lang === 'en' || lang === 'vi') {
      root.lang = lang;
    }
  } catch (e) {}
})();

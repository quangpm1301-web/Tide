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
    var glassStyle = localStorage.getItem('tide_glass_style');
    if (glassStyle === 'liquid' || glassStyle === 'frosted') {
      root.setAttribute('data-glass', glassStyle);
    }
    var lang = localStorage.getItem('tide_lang');
    if (lang === 'en' || lang === 'vi') {
      root.lang = lang;
    }
    var motion = localStorage.getItem('tide_motion');
    if (motion === 'reduced' || motion === 'full') {
      root.setAttribute('data-motion', motion);
    }
  } catch (e) {}
})();

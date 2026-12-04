// Runs synchronously before first paint to prevent white/dark theme & pre-mount flash across Welcome, Loading, and Workspace.
(function () {
  try {
    var root = document.documentElement;
    root.classList.add('tide-js');
    var stored = localStorage.getItem('tide_theme');
    var resolved =
      stored === 'night' || stored === 'light'
        ? stored
        : window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'night'
          : 'light';
    root.setAttribute('data-theme', resolved);

    var csMeta = document.querySelector('meta[name="color-scheme"]');
    if (csMeta) {
      csMeta.setAttribute('content', resolved === 'night' ? 'dark' : 'light');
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

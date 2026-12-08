// Runs synchronously before first paint to prevent white/dark, palette, font & pre-mount flash across Welcome, Loading, and Workspace.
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

    var paletteColors = {
      ocean: { light: '#cedee6', night: '#0b1929' },
      forest: { light: '#d4e4da', night: '#0b1914' },
      sand: { light: '#e8decb', night: '#1a1410' },
      lavender: { light: '#ded9ee', night: '#121024' },
      coral: { light: '#ebd7d1', night: '#1d1215' },
      mono: { light: '#dfe5ec', night: '#0d1117' },
    };
    var gradientColors = {
      'coastal-mist': { light: '#aecbd7', night: '#0b1929' },
      'coral-dusk': { light: '#d8c0ba', night: '#1b182e' },
      'lagoon-breeze': { light: '#a2cfcb', night: '#092026' },
      'nordic-sand': { light: '#d6cfc3', night: '#171c22' },
    };
    var storedPalette = localStorage.getItem('tide_palette');
    var resolvedPalette = storedPalette && paletteColors[storedPalette] ? storedPalette : 'ocean';
    root.setAttribute('data-palette', resolvedPalette);

    var storedBgMode = localStorage.getItem('tide_bg_mode');
    var storedGradient = localStorage.getItem('tide_gradient_id');
    var bgColor =
      storedBgMode === 'gradient' && storedGradient && gradientColors[storedGradient]
        ? gradientColors[storedGradient][resolved]
        : paletteColors[resolvedPalette][resolved];
    root.style.backgroundColor = bgColor;

    var csMeta = document.querySelector('meta[name="color-scheme"]');
    if (csMeta) {
      csMeta.setAttribute('content', resolved === 'night' ? 'dark' : 'light');
    }

    var fontLinks = {
      jakarta: null,
      'be-vietnam': null,
      'source-serif':
        'https://fonts.googleapis.com/css2?family=Source+Serif+4:wght@400;600;700;800&display=swap',
      'noto-serif':
        'https://fonts.googleapis.com/css2?family=Noto+Serif:wght@400;600;700;800&display=swap',
      nunito: 'https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800&display=swap',
      'jetbrains-mono':
        'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700;800&display=swap',
    };
    var storedFont = localStorage.getItem('tide_font');
    var resolvedFont =
      storedFont && Object.prototype.hasOwnProperty.call(fontLinks, storedFont)
        ? storedFont
        : 'jakarta';
    root.setAttribute('data-font', resolvedFont);
    if (fontLinks[resolvedFont] && document.head) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = fontLinks[resolvedFont];
      link.setAttribute('data-tide-font-link', resolvedFont);
      document.head.appendChild(link);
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

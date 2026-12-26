/* global window, document */
(function () {
  var THEME_STORAGE_KEY = 'krikbuzz_theme';
  var THEME_META = {
    midnight: { colorScheme: 'dark', themeColor: '#090E17' },
    ivory: { colorScheme: 'light', themeColor: '#F5F6F8' },
    arena: { colorScheme: 'dark', themeColor: '#090B19' },
    turf: { colorScheme: 'dark', themeColor: '#071510' },
  };
  var theme = 'midnight';
  try {
    var saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved && THEME_META[saved]) {
      theme = saved;
    }
  } catch {
    theme = 'midnight';
  }
  var meta = THEME_META[theme];
  var root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = meta.colorScheme;
  if (theme === 'ivory') {
    root.classList.remove('dark');
  } else {
    root.classList.add('dark');
  }
  var themeMetaEl = document.querySelector('meta[name="theme-color"]');
  if (themeMetaEl) {
    themeMetaEl.setAttribute('content', meta.themeColor);
  }
})();

// Light or dark, set before the page is drawn (a plain script in <head>, so there is no flash of the other colors).
// Nothing saved: the page follows the device (theme.css, prefers-color-scheme). The choice stays in this browser.
(function () {
  var KEY = 'hp_theme';
  var root = document.documentElement;
  function read() {
    try { var v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'system'; } catch (e) { return 'system'; }
  }
  function apply(v) {
    if (v === 'light' || v === 'dark') root.setAttribute('data-theme', v); else root.removeAttribute('data-theme');
  }
  apply(read());
  window.hpTheme = {
    get: read,
    set: function (v) {
      try { if (v === 'light' || v === 'dark') localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch (e) { /* storage blocked: this page only */ }
      apply(v);
    },
  };
})();

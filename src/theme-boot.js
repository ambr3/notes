/*
 * Seclusa theme boot — System / Light / Dark before first paint.
 * Page background stays the orange lines. No solid swatches, no Day/Night sky.
 *
 * Storage:
 *   ssc.pref_key_night_mode — light | dark | absent (= system)
 */
(function () {
  var KEY_THEME = "ssc.pref_key_night_mode";
  var KEY_BG = "ssc.pref_key_bg";
  var KEY_BG_CUSTOM = "ssc.pref_key_bg_custom";
  var LEGACY_KEY = "privacy_calendar_theme";

  function readPref() {
    try {
      var v = localStorage.getItem(KEY_THEME);
      if (v === "light" || v === "dark") return v;
      var legacy = localStorage.getItem(LEGACY_KEY);
      if (legacy === "light") return "light";
      if (legacy === "dark" || legacy === "bw") return "dark";
      return null;
    } catch (err) {
      return null;
    }
  }

  try {
    var html = document.documentElement;
    var saved = readPref();
    if (saved) {
      html.setAttribute("data-theme", saved);
    } else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
      html.setAttribute("data-theme", "dark");
    }

    try { html.removeAttribute("style"); } catch (err) { /* ignore */ }
    html.removeAttribute("data-bg");
    html.removeAttribute("data-bg-tone");
    try {
      localStorage.removeItem(KEY_BG);
      localStorage.removeItem(KEY_BG_CUSTOM);
    } catch (err) { /* ignore */ }
  } catch (err) {
    /* Storage blocked, or no matchMedia. The light default in the markup stands. */
  }
})();

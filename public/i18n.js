/* Languages (vi/en). Key = the original Vietnamese sentence; tr('sentence', { param }) returns the translation for the selected language,
   and falls back to the Vietnamese sentence. The English dictionary is in i18n-en.js (window.EN).
   Changing language = save the choice and reload the page, so module-level constants that use tr() stay correct. */
(function () {
  const KEY = 'omnichat_lang';
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* private mode */ }
  // English by default. The customer chat window (data-detect) shows Vietnamese to Vietnamese browsers.
  const detect = !!document.currentScript?.hasAttribute('data-detect');
  const auto = detect && /^vi/i.test(navigator.language || '') ? 'vi' : 'en';
  const lang = saved === 'vi' || saved === 'en' ? saved : auto;
  window.LANG = lang;
  window.LANG_AT_LOAD = lang; // the language the module-level constants were built with
  document.documentElement.lang = lang;

  /** A translation is either a string or [singular, plural] (chosen by params.n). */
  window.tr = function tr(key, params) {
    let s = key;
    if (window.LANG === 'en' && window.EN && Object.prototype.hasOwnProperty.call(window.EN, key)) s = window.EN[key];
    if (Array.isArray(s)) s = params && params.n === 1 ? s[0] : s[1];
    if (params) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? params[k] : m));
    return s;
  };
  /** soft = true: switch in place only (used on the sign-in page to keep what is being typed); the app reloads itself once after sign-in. */
  window.setLang = function (l, soft) {
    try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
    if (!soft) return location.reload();
    window.LANG = l;
    document.documentElement.lang = l;
  };
  window.LANGS = [['en', 'English', '/flags/gb.svg'], ['vi', 'Tiếng Việt', '/flags/vn.svg']];
})();

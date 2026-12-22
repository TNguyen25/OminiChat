/* Đa ngôn ngữ (vi/en). Khóa = câu tiếng Việt gốc; tr('câu', { tham_số }) trả về bản dịch theo ngôn ngữ đang chọn,
   không có bản dịch thì dùng chính câu tiếng Việt. Từ điển tiếng Anh nằm ở i18n-en.js (window.EN).
   Đổi ngôn ngữ = lưu lựa chọn rồi tải lại trang, nên hằng số cấp module dùng tr() vẫn đúng. */
(function () {
  const KEY = 'omnichat_lang';
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* chế độ riêng tư */ }
  // Mặc định tiếng Anh. Riêng khung chat của khách (data-detect): trình duyệt tiếng Việt thì hiện tiếng Việt.
  const detect = !!document.currentScript?.hasAttribute('data-detect');
  const auto = detect && /^vi/i.test(navigator.language || '') ? 'vi' : 'en';
  const lang = saved === 'vi' || saved === 'en' ? saved : auto;
  window.LANG = lang;
  window.LANG_AT_LOAD = lang; // ngôn ngữ mà các hằng số cấp module đã được dựng theo
  document.documentElement.lang = lang;

  /** Bản dịch có thể là chuỗi hoặc [số ít, số nhiều] (chọn theo params.n). */
  window.tr = function tr(key, params) {
    let s = key;
    if (window.LANG === 'en' && window.EN && Object.prototype.hasOwnProperty.call(window.EN, key)) s = window.EN[key];
    if (Array.isArray(s)) s = params && params.n === 1 ? s[0] : s[1];
    if (params) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? params[k] : m));
    return s;
  };
  /** soft = true: chỉ đổi ngay (dùng ở trang đăng nhập, để giữ chữ đang gõ); app sẽ tự tải lại một lần sau khi đăng nhập. */
  window.setLang = function (l, soft) {
    try { localStorage.setItem(KEY, l); } catch { /* bỏ qua */ }
    if (!soft) return location.reload();
    window.LANG = l;
    document.documentElement.lang = l;
  };
  window.LANGS = [['en', 'English', '/flags/gb.svg'], ['vi', 'Tiếng Việt', '/flags/vn.svg']];
})();

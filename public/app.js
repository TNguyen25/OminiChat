'use strict';
/* OminiChat PWA - staff UI. Never use innerHTML with user data (XSS). */

const $root = document.getElementById('root');
const $toasts = document.getElementById('toasts');

/* ---------- Light / dark theme (follows the phone setting by default) ---------- */

const THEME_KEY = 'omnichat_theme';
function applyTheme() {
  const pref = localStorage.getItem(THEME_KEY) || 'auto';
  const dark = pref === 'dark' || (pref === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#1c1c1e' : '#ffffff');
}
applyTheme();
const FONT_KEY = 'omnichat_font';
const FONTS = [
  ['system', tr('Mặc định của hệ thống')],
  ['inter', tr('Inter (gọn, hiện đại)')],
  ['be-vietnam-pro', tr('Be Vietnam Pro (thiết kế cho tiếng Việt)')],
  ['nunito', tr('Nunito (tròn, thân thiện)')],
  ['lexend', tr('Lexend (dễ đọc, đỡ mỏi mắt)')],
];
function applyFont() {
  const f = localStorage.getItem(FONT_KEY) || 'system';
  if (f === 'system') delete document.documentElement.dataset.font; else document.documentElement.dataset.font = f;
}
applyFont();
const ACCENT_KEY = 'omnichat_accent', WALL_KEY = 'omnichat_wall';
const ACCENTS = [['blue', tr('Xanh dương'), '#0068ff'], ['green', tr('Xanh lá'), '#0b8a5a'], ['purple', tr('Tím'), '#6a49f2'], ['orange', tr('Cam'), '#c2570c'], ['rose', tr('Hồng'), '#d12e68']];
const WALLS = [['none', tr('Mặc định')], ['sky', tr('Trời xanh')], ['mint', tr('Bạc hà')], ['sand', tr('Cát')], ['blush', tr('Hồng nhạt')], ['dots', tr('Chấm bi')]];
function applyLook() {
  const root = document.documentElement, accent = localStorage.getItem(ACCENT_KEY) || 'blue', wall = localStorage.getItem(WALL_KEY) || 'none';
  if (accent === 'blue') delete root.dataset.accent; else root.dataset.accent = accent;
  if (wall === 'none') delete root.dataset.wall; else root.dataset.wall = wall;
}
applyLook();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

/* Icons: ONLY the Lucide set (ISC), generated into icon-set.js, see scripts/build-icons.js. Never draw icons by hand. */
const svg = (name) => {
  const body = window.ICONS && window.ICONS[name];
  if (!body) { console.error('Missing icon: ' + name); return ''; }
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
};

/* ---------- Utilities ---------- */

let fieldSeq = 0;
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v; // only for fixed SVG strings
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  if (/^(input|select|textarea)$/.test(tag) && !e.id && !e.name) e.name = `field-${++fieldSeq}`;
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return e;
}
const icon = (name, cls = '') => h('span', { class: `ico ${cls}`.trim(), html: svg(name) });

/* The app's shared dropdown (replaces the browser's native select).
   Desktop: list opens right below the field. Mobile: bottom sheet. Keyboard: ↑ ↓ Home End Enter Esc, type to jump to an item. */
let ddOpen = null;
function closeDd() {
  if (!ddOpen) return;
  const d = ddOpen; ddOpen = null;
  d.menu.remove(); d.scrim?.remove();
  d.btn.setAttribute('aria-expanded', 'false');
  document.removeEventListener('keydown', d.key, true);
  window.removeEventListener('resize', closeDd);
}
document.addEventListener('click', (e) => { if (ddOpen && !ddOpen.menu.contains(e.target) && !ddOpen.btn.contains(e.target)) closeDd(); });
document.addEventListener('scroll', (e) => { if (ddOpen && !ddOpen.menu.classList.contains('sheet') && !ddOpen.menu.contains(e.target)) closeDd(); }, true);

/* Shared pop-up list: used by both dropdown() and the "⋯" menu.
   entries: [{ label, icon?, danger? }]; current: index of the selected item (-1 for an action menu). */
function openPopup(btn, entries, { current = -1, onPick, head = null }) {
  closeDd();
  const mobile = matchMedia('(max-width: 760px)').matches;
  const items = entries.map((en, i) => h('button', { type: 'button', role: current >= 0 ? 'option' : 'menuitem', class: 'dd-opt' + (i === current ? ' on' : '') + (en.danger ? ' danger' : ''), tabindex: '-1', onclick: () => onPick(i) },
    en.icon ? icon(en.icon, 'lead') : null, h('span', {}, en.label), i === current ? icon('check', 'tick') : null));
  const menu = h('div', { class: 'dd-menu' + (mobile ? ' sheet' : ''), role: current >= 0 ? 'listbox' : 'menu' }, mobile ? h('div', { class: 'grab' }) : null, head || null, ...items.flatMap((it, i) => (entries[i].sep ? [h('div', { class: 'dd-sep', role: 'separator' }), it] : [it])));
  const scrim = mobile ? h('div', { class: 'dd-scrim', onclick: closeDd }) : null;
  if (scrim) document.body.append(scrim);
  document.body.append(menu);
  if (!mobile) {
    const r = btn.getBoundingClientRect();
    if (current >= 0) menu.style.minWidth = Math.max(r.width, 160) + 'px'; else menu.style.width = '296px'; // action menu: fixed, does not stretch with message length
    menu.style.left = Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8)) + 'px';
    const below = innerHeight - r.bottom;
    if (below < menu.offsetHeight + 12 && r.top > below) menu.style.bottom = (innerHeight - r.top + 6) + 'px';
    else menu.style.top = (r.bottom + 6) + 'px';
  }
  btn.setAttribute('aria-expanded', 'true');
  let idx = Math.max(0, current);
  const mark = () => { items.forEach((it, i) => it.classList.toggle('cur', i === idx)); items[idx]?.scrollIntoView({ block: 'nearest' }); };
  const key = (e) => {
    const k = e.key;
    if (k === 'ArrowDown') idx = Math.min(items.length - 1, idx + 1);
    else if (k === 'ArrowUp') idx = Math.max(0, idx - 1);
    else if (k === 'Home') idx = 0;
    else if (k === 'End') idx = items.length - 1;
    else if (k === 'Enter' || k === ' ') { e.preventDefault(); e.stopPropagation(); return onPick(idx); }
    else if (k === 'Escape' || k === 'Tab') { if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); } closeDd(); btn.focus(); return; }
    else if (k.length === 1) {
      const q = norm(k); const from = entries.findIndex((en, i) => i > idx && norm(en.label).startsWith(q));
      const hit = from >= 0 ? from : entries.findIndex((en) => norm(en.label).startsWith(q));
      if (hit < 0) return; idx = hit;
    } else return;
    e.preventDefault(); e.stopPropagation(); mark();
  };
  document.addEventListener('keydown', key, true);
  window.addEventListener('resize', closeDd, { once: true });
  ddOpen = { menu, scrim, btn, key };
  mark();
}

function dropdown({ id, name, value = '', options, disabled = false, onchange, placeholder = tr('Chọn…') }) {
  let val = String(value ?? '');
  const labelOf = (v) => (options.find(([ov]) => String(ov) === v) || [])[1];
  const lbl = h('span', { class: 'dd-label' }, labelOf(val) ?? placeholder);
  const hidden = h('input', { type: 'hidden', name: name, value: val });
  const btn = h('button', { type: 'button', class: 'dd-btn', id: id, role: 'combobox', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', disabled: disabled }, lbl, icon('chevron-down'));
  const wrap = h('div', { class: 'dd' + (disabled ? ' off' : '') }, btn, hidden);
  Object.defineProperty(wrap, 'value', { get: () => val, set: (v) => { val = String(v ?? ''); hidden.value = val; lbl.textContent = labelOf(val) ?? placeholder; } });
  const choose = (v) => { const changed = v !== val; wrap.value = v; closeDd(); btn.focus(); if (changed && onchange) onchange({ target: wrap }); };
  const open = () => openPopup(btn, options.map(([, ol]) => ({ label: ol })), { current: Math.max(0, options.findIndex(([ov]) => String(ov) === val)), onPick: (i) => choose(String(options[i][0])) });
  btn.addEventListener('click', () => { if (ddOpen?.btn === btn) closeDd(); else open(); });
  btn.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); } });
  return wrap;
}

/* "⋯" button: groups several actions into a pop-up menu. actions: [{ label, icon, danger?, run }] */
function moreMenu(title, actions) {
  const btn = h('button', { type: 'button', class: 'icon-btn', title, 'aria-haspopup': 'menu', 'aria-expanded': 'false', html: svg('ellipsis') });
  btn.addEventListener('click', () => {
    if (ddOpen?.btn === btn) return closeDd();
    openPopup(btn, actions, { onPick: (i) => { closeDd(); actions[i].run(); } });
  });
  return btn;
}

async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
  });
  let data = {};
  try { data = await res.json(); } catch { /* no body */ }
  if (res.status === 401 && path !== '/login') { showLogin(); throw new Error(tr('Phiên đăng nhập đã hết hạn')); }
  if (!res.ok) { const err = new Error(data.error ? tr(data.error, data.params) : tr(`Lỗi {status}`, { status: res.status })); err.data = data; err.status = res.status; throw err; }
  return data;
}

function toast(msg, bad = false) {
  const t = h('div', { class: 'toast' + (bad ? ' bad' : '') }, msg);
  $toasts.append(t);
  setTimeout(() => t.remove(), 3500);
}
const fail = (e) => toast(e.message || String(e), true);

const pad = (n) => String(n).padStart(2, '0');
function fmtTime(ts) {
  const d = new Date(ts), n = new Date();
  if (d.toDateString() === n.toDateString()) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const y = new Date(n); y.setDate(n.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return tr('Hôm qua');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}
const fmtClock = (ts) => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
function fmtDay(ts) {
  const d = new Date(ts), n = new Date();
  if (d.toDateString() === n.toDateString()) return tr('Hôm nay');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
const initials = (name) => {
  const parts = String(name).trim().split(/\s+/);
  return (parts.length > 1 ? parts[parts.length - 1][0] : parts[0].slice(0, 2)) || '?';
};
const CH_ICON = { facebook: 'messages-square', zalo: 'message-square', telegram: 'send', web: 'globe' };
const CH_NAME = { facebook: 'Facebook', zalo: 'Zalo OA', telegram: 'Telegram', web: 'Website' };
const ROLE_NAME = { admin: tr('Quản trị viên'), manager: tr('Quản lý'), agent: tr('Nhân viên') };

function avatar(conv, small = false) {
  return h('div', { class: `avatar c${conv.avatar_color % 8}${small ? ' sm' : ''}` },
    initials(conv.customer_name),
    conv.channel_type && h('span', { class: `ch ch-${conv.channel_type}` }, icon(CH_ICON[conv.channel_type] || 'message-circle')));
}

/* ---------- State ---------- */

const S = {
  me: null, view: 'chats', filter: 'all', q: '',
  hits: [],
  find: null, hl: '', sysOpen: new Set(), jb: null, newBelow: 0,
  convs: [], unread: new Set(), more: false, limit: 0, listKey: null, listSeq: 0, active: null, msgs: [], noMore: false,
  users: [], channels: [], templates: [],
  infoOpen: false, ws: null, wsOk: true,
  pending: [], replyTo: null, presence: {}, stats: null,
  sound: localStorage.getItem('omnichat_sound') !== '0',
};
const byId = (id) => S.convs.find((c) => c.id === id);
const unreadTotal = () => S.unread.size;
const PAGE = 60;

/* ---------- Sign-in ---------- */

function showLogin(message = '', keep = {}) {
  closeWs();
  stopVoice(true);
  S.me = null;
  S.convs = []; S.unread = new Set(); S.listKey = null; // the next user must not inherit this list
  const store = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } };
  const load = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const err = h('div', { class: 'login-err', role: 'alert', hidden: !message }, icon('circle-alert'), h('span', {}, message));
  const setErr = (m) => {
    err.hidden = !m; err.lastChild.textContent = m;
    if (m) { err.classList.remove('pop'); void err.offsetWidth; err.classList.add('pop'); for (const el of [user, pass.parentElement]) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); } }
  };
  const user = h('input', { id: 'login-user', name: 'username', value: keep.u ?? load('omnichat_user') ?? '', type: 'text', autocomplete: 'username', autocapitalize: 'none', spellcheck: false, 'aria-describedby': 'login-user-err' });
  const pass = h('input', { id: 'login-pass', name: 'password', value: keep.p || '', type: 'password', autocomplete: 'current-password', 'aria-describedby': 'login-pass-err' });
  // Errors right under each field: red border + icon + message (not colour alone); removed as soon as the user types again.
  const fieldErr = (id) => h('div', { class: 'field-err', id, hidden: true }, icon('circle-alert'), h('span', {}));
  const uErr = fieldErr('login-user-err'), pErr = fieldErr('login-pass-err');
  const mark = (input, errEl, msg) => {
    const box = input.closest('.pw') || input;
    box.classList.toggle('invalid', !!msg); input.setAttribute('aria-invalid', String(!!msg));
    errEl.hidden = !msg; errEl.lastChild.textContent = msg || '';
    if (msg) { box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake'); }
  };
  user.addEventListener('input', () => { if (!uErr.hidden) mark(user, uErr, ''); });
  pass.addEventListener('input', () => { if (!pErr.hidden) mark(pass, pErr, ''); });
  const caps = h('div', { class: 'login-hint', hidden: true }, icon('circle-alert'), h('span', {}, tr('Caps Lock đang bật')));
  const capsCheck = (e) => { caps.hidden = !e.getModifierState?.('CapsLock'); };
  pass.addEventListener('keydown', capsCheck); pass.addEventListener('keyup', capsCheck); pass.addEventListener('blur', () => { caps.hidden = true; });
  const eye = h('button', { type: 'button', class: 'pw-eye', title: tr('Hiện mật khẩu'), 'aria-label': tr('Hiện mật khẩu'), 'aria-pressed': 'false' }, icon('eye'));
  eye.addEventListener('click', () => {
    const show = pass.type === 'password';
    pass.type = show ? 'text' : 'password';
    const label = show ? tr('Ẩn mật khẩu') : tr('Hiện mật khẩu');
    eye.replaceChildren(icon(show ? 'eye-off' : 'eye'));
    eye.title = label; eye.setAttribute('aria-label', label); eye.setAttribute('aria-pressed', String(show));
    pass.focus();
  });
  const code = h('input', { id: 'login-code', name: 'code', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 6, placeholder: tr('6 số') });
  const codeRow = h('label', { class: 'field', hidden: true }, h('span', {}, tr('Mã xác thực 2 lớp')), code);
  const remember = h('input', { type: 'checkbox', name: 'remember', checked: keep.r ?? load('omnichat_remember') !== '0' });
  const btn = h('button', { class: 'btn block', type: 'submit' }, h('span', { class: 'spin', 'aria-hidden': 'true' }), h('span', { class: 'bt' }, tr('Đăng nhập')));
  const busy = (on) => { btn.disabled = on; btn.classList.toggle('loading', on); btn.lastChild.textContent = on ? tr('Đang đăng nhập…') : tr('Đăng nhập'); };
  const body = h('div', { class: 'login-body' });
  const form = h('form', {
    noValidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      setErr('');
      mark(user, uErr, user.value.trim() ? '' : tr('Vui lòng nhập tên đăng nhập'));
      mark(pass, pErr, pass.value ? '' : tr('Vui lòng nhập mật khẩu'));
      const bad = [user, pass].find((i) => i.getAttribute('aria-invalid') === 'true');
      if (bad) { bad.focus(); return; }
      busy(true);
      try {
        await api('/login', { method: 'POST', body: { username: user.value, password: pass.value, code: code.value, remember: remember.checked } });
        store('omnichat_remember', remember.checked ? '1' : '0');
        store('omnichat_user', remember.checked ? user.value.trim() : null);
        document.querySelector('.login')?.classList.add('leave');
        await new Promise((r) => setTimeout(r, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260));
        await boot();
      } catch (ex) {
        document.querySelector('.login')?.classList.remove('leave');
        setErr(ex.message); busy(false);
        if (!ex.data?.need_code) for (const i of [user, pass]) (i.closest('.pw') || i).classList.add('invalid');
        if (ex.data?.need_code) { codeRow.hidden = false; code.focus(); } else { pass.select(); }
      }
    },
  },
  h('label', { class: 'field' }, h('span', {}, tr('Tên đăng nhập')), user, uErr),
  h('label', { class: 'field' }, h('span', {}, tr('Mật khẩu')), h('div', { class: 'pw' }, pass, eye), pErr, caps), codeRow,
  h('div', { class: 'login-opts' },
    h('label', { class: 'check' }, remember, h('span', {}, tr('Giữ đăng nhập'))),
    h('button', { type: 'button', class: 'linkbtn', onclick: () => show('forgot') }, tr('Quên mật khẩu?'))),
  err, btn);
  const signin = [
    h('h1', {}, tr('Đăng nhập')),
    h('p', { class: 'login-sub' }, tr('Chào mừng trở lại. Đăng nhập để tiếp tục.')),
    form];
  const cmd = 'npm run reset-password -- admin';
  const forgot = [
    h('h1', {}, tr('Quên mật khẩu?')),
    h('p', { class: 'login-sub' }, tr('OminiChat không đặt lại mật khẩu qua email. Hãy nhờ quản trị viên đặt lại mật khẩu cho bạn (Cài đặt → Nhân viên & phân quyền).')),
    h('p', { class: 'login-sub' }, tr('Nếu bạn là quản trị viên và bị khóa ngoài, chạy lệnh này trên máy chủ:')),
    h('div', { class: 'copy', onclick: () => navigator.clipboard?.writeText(cmd).then(() => toast(tr('Đã sao chép'))).catch(() => {}) }, cmd),
    h('button', { type: 'button', class: 'btn ghost block back-btn', onclick: () => show('signin') }, icon('chevron-left'), tr('Quay lại đăng nhập'))];
  function show(view) {
    body.replaceChildren(...(view === 'forgot' ? forgot : signin));
    body.classList.remove('swap'); void body.offsetWidth; body.classList.add('swap');
    if (view === 'signin') (user.value ? pass : user).focus();
  }
  const point = (ico, text) => h('li', {}, h('span', { class: 'pt-ico' }, icon(ico)), h('span', {}, text));
  const demo = (type, name, text) => h('div', { class: 'demo-msg' }, h('div', { class: `avatar sm ch-${type}` }, icon(CH_ICON[type])),
    h('div', {}, h('b', {}, name), h('span', {}, text)));
  show('signin');
  $root.replaceChildren(h('div', { class: 'login' },
    h('aside', { class: 'login-brand' },
      h('div', { class: 'brand-row' }, h('img', { src: '/icons/icon-192.png', alt: '', width: 40, height: 40 }), h('b', {}, 'OminiChat')),
      h('h2', {}, tr('Một hộp thư cho mọi cuộc trò chuyện')),
      h('ul', {},
        point('plug', tr('Gom tin nhắn Facebook, Zalo, Telegram và website về một nơi')),
        point('users', tr('Giao việc cho nhân viên, theo dõi từng khách để không bỏ sót')),
        point('shield-check', tr('Phân quyền theo vai trò, hỗ trợ xác thực 2 lớp'))),
      h('div', { class: 'demo', 'aria-hidden': 'true' },
        demo('facebook', 'Lan', tr('Tour Đà Nẵng 3N2Đ còn chỗ không ạ?')),
        demo('zalo', 'Minh', tr('Gửi giúp mình báo giá cho 4 người nhé')),
        demo('telegram', 'Hoa', tr('Cảm ơn shop, hôm nay mình chuyển cọc nhé!')))),
    h('main', { class: 'login-main' }, h('div', { class: 'login-box' },
      h('div', { class: 'login-logo' }, h('img', { src: '/icons/icon-192.png', alt: '', width: 48, height: 48 }), h('b', {}, 'OminiChat')),
      body,
      h('div', { class: 'langpick', role: 'group', 'aria-label': 'Language' }, ...LANGS.map(([code, name, flag]) =>
        h('button', { type: 'button', class: code === LANG ? 'on' : '', 'aria-pressed': String(code === LANG), onclick: () => { if (code !== LANG) { setLang(code, true); showLogin(message, { u: user.value, p: pass.value, r: remember.checked }); } } },
          h('img', { src: flag, alt: '', width: 20, height: 14 }), name)))))));
  (user.value ? pass : user).focus();
}

/* ---------- Boot ---------- */

let bootTimer = null;
async function boot() {
  clearTimeout(bootTimer);
  try {
    const { user, channel_ids, limits } = await api('/me');
    S.me = { ...user, channel_ids, limits };
  } catch { return showLogin(); }
  if (LANG !== LANG_AT_LOAD) return location.reload(); // language changed on the sign-in page: rebuild the app in the new language
  try { await Promise.all([loadChannels(), loadUsers(), loadTemplates(), loadConvs()]); } catch {
    if (document.getElementById('login-user')) return; // the session expired: the sign-in page is already shown
    // a flaky network must not leave a blank screen: say so and try again
    $root.replaceChildren(h('div', { class: 'empty' }, tr('Không tải được dữ liệu, đang thử lại…')));
    bootTimer = setTimeout(boot, 3000);
    return;
  }
  openWs();
  applyRoute();
  render();
  if (S.view === 'chats' && S.active) openConv(S.active);
  const c = Number(new URLSearchParams(location.search).get('c')); // old link from a push notification
  if (c) { history.replaceState(null, '', '/'); openConv(c); }
  // Back from the Facebook/Zalo sign-in page (see server/connect.js)
  const q = new URLSearchParams(location.search), pick = q.get('connect'), err = q.get('connect_error');
  if (pick || err) {
    history.replaceState(null, '', '/');
    S.view = 'settings'; S.sub = 'channels'; render();
    if (err) toast(tr(err), true); else pickConnectItems(pick);
  }
}

/* ----- Search: diacritic-insensitive normalisation, highlighting, filtering ----- */
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
/** Highlight every match (ignoring diacritics). snip: cut around the first match so it fits one line. */
function hl(text, q, snip = false) {
  text = String(text ?? '');
  const nq = norm(q).trim();
  if (!nq) return [text];
  let ns = ''; const map = [];
  for (let i = 0; i < text.length; i++) for (const ch of norm(text[i])) { ns += ch; map.push(i); }
  const ranges = [];
  for (let at = ns.indexOf(nq); at >= 0; at = ns.indexOf(nq, at + nq.length)) ranges.push([map[at], map[at + nq.length - 1] + 1]);
  if (!ranges.length) return [text];
  let from = 0, prefix = '';
  if (snip && ranges[0][0] > 24) { from = ranges[0][0] - 24; prefix = '…'; }
  const out = [prefix]; let pos = from;
  for (const [s, e] of ranges) { if (e <= from) continue; out.push(text.slice(pos, s), h('mark', { class: 'hl' }, text.slice(s, e))); pos = e; }
  out.push(text.slice(pos));
  return out;
}
const convQuery = () => new URLSearchParams({ filter: S.filter, q: S.q }).toString();
const loadConvs = async () => {
  const key = convQuery();
  if (key !== S.listKey) { S.listKey = key; S.limit = PAGE; } // another filter or search starts from the first page
  const seq = ++S.listSeq;
  const r = await api(`/conversations?${key}&limit=${S.limit}`);
  if (seq !== S.listSeq) return; // a newer request (other filter or search) has replaced this one
  const open = S.convs.find((c) => c.id === S.active);
  S.convs = r.conversations; S.more = r.more; S.unread = new Set(r.unread_ids);
  if (open && !S.convs.some((c) => c.id === open.id) && matchesFilter(open) && matchesQuery(open)) S.convs.push(open); // keep the open chat
  updateBadge();
  loadHits();
};
let hitSeq = 0;
async function loadHits() {
  const seq = ++hitSeq;
  if (norm(S.q).trim().length < 2) { if (S.hits.length) { S.hits = []; renderList(); } return; }
  try {
    const r = await api(`/search?q=${encodeURIComponent(S.q)}`);
    if (seq !== hitSeq) return;
    S.hits = r.messages; renderList();
  } catch { /* ignore: the conversation list still works */ }
}
/** Open the conversation containing the found message and scroll to it (loading older messages if needed). */
async function openHit(hit, q) {
  if (S.active !== hit.conversation_id) await openConv(hit.conversation_id);
  S.hl = q; await gotoMsg(hit.id);
}
async function gotoMsg(id) {
  for (let i = 0; i < 40 && !S.msgs.some((m) => m.id === id) && !S.noMore; i++) await loadOlder();
  renderMessages(false);
  jumpTo(id);
}
const loadUsers = async () => { S.users = (await api('/users')).users; };
const loadChannels = async () => { S.channels = (await api('/channels')).channels; };
const loadTemplates = async () => { S.templates = (await api('/templates')).templates; };

function updateBadge() {
  const n = unreadTotal();
  document.title = n ? `(${n}) OminiChat` : 'OminiChat';
  if (navigator.setAppBadge) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
  document.querySelectorAll('[data-unread]').forEach((b) => { b.textContent = n; b.hidden = !n; });
}

/* ---------- Realtime ---------- */

let wsTimer = null, wsDelay = 1000;
function openWs() {
  closeWs();
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  S.ws = ws;
  ws.onopen = async () => {
    wsDelay = 1000;
    wsSend({ type: 'view', id: S.view === 'chats' ? S.active : null });
    if (!S.wsOk) { S.wsOk = true; renderConn(); await refreshAll(); }
    flushOutbox();
  };
  ws.onmessage = (ev) => { try { onEvent(JSON.parse(ev.data)); } catch { /* ignore */ } };
  ws.onclose = () => {
    if (S.ws !== ws || !S.me) return;
    S.wsOk = false; renderConn();
    wsTimer = setTimeout(openWs, wsDelay);
    wsDelay = Math.min(wsDelay * 2, 15000);
  };
}
function closeWs() {
  clearTimeout(wsTimer);
  if (S.ws) { const w = S.ws; S.ws = null; w.close(); }
}
async function refreshAll() {
  try {
    await loadConvs();
    if (S.active) {
      const r = await api(`/conversations/${S.active}/messages`);
      S.msgs = r.messages; mergeConv(r.conversation);
    }
    render();
  } catch { /* will retry next time */ }
}
function renderConn() {
  document.querySelector('.conn')?.remove();
  if (!S.wsOk) document.body.append(h('div', { class: 'conn' }, tr('Mất kết nối, đang kết nối lại…')));
}

function matchesFilter(c) {
  const f = S.filter;
  if (f === 'mine') return c.assignee_id === S.me.id;
  if (f === 'unassigned') return c.assignee_id == null;
  if (f === 'unread') return !!c.unread;
  if (f === 'waiting') return c.status === 'open' && c.last_dir === 'in';
  if (f === 'closed') return c.status === 'closed';
  return true;
}

function matchesQuery(c) {
  return !S.q || norm(`${c.customer_name} ${c.phone || ''} ${c.last_text || ''}`).includes(norm(S.q).trim());
}
/** Read new customer messages to screen readers (the message list is re-rendered too often to be a live region itself). */
function announce(text) {
  let box = document.getElementById('sr-live');
  if (!box) { box = h('div', { id: 'sr-live', class: 'sr-only', role: 'status', 'aria-live': 'polite' }); document.body.append(box); }
  box.textContent = text;
}
function mergeConv(conv) {
  if (conv.unread && !(conv.snooze_until > Date.now())) S.unread.add(conv.id); else S.unread.delete(conv.id);
  const i = S.convs.findIndex((c) => c.id === conv.id);
  if (conv.snooze_until > Date.now() && conv.id !== S.peek) { if (i >= 0) S.convs.splice(i, 1); return; } // snoozed: hide from the list
  const visible = matchesFilter(conv) && matchesQuery(conv);
  if (i >= 0) S.convs[i] = conv; else if (visible) S.convs.push(conv);
  else return;
  S.convs.sort((a, b) => (b.pinned - a.pinned)
    || (S.filter === 'waiting' ? (a.waiting_since ?? Infinity) - (b.waiting_since ?? Infinity) : b.last_message_at - a.last_message_at));
}

function onEvent(ev) {
  if (typeof featureEvent === 'function' && featureEvent(ev)) return;
  if (ev.type === 'message_update' || ev.type === 'message_deleted') {
    if (S.active === ev.conversation.id) {
      if (ev.type === 'message_deleted') S.msgs = S.msgs.filter((m) => m.id !== ev.id);
      else S.msgs = S.msgs.map((m) => (m.id === ev.message.id ? ev.message : m));
      if (S.view === 'chats') { renderInfo(); renderMessages(false); }
    }
    return;
  }
  if (ev.type === 'message') {
    const wasActive = S.active === ev.conversation.id && S.view === 'chats';
    if (wasActive) {
      if (!S.msgs.some((m) => m.id === ev.message.id)) {
        S.msgs.push(ev.message);
        if (ev.message.direction === 'in' && S.jb && !S.jb.hidden) S.newBelow++;
      }
      if (ev.message.direction === 'in') {
        ev.conversation.unread = 0;
        api(`/conversations/${S.active}/read`, { method: 'POST' }).catch(() => {});
      }
    }
    mergeConv(ev.conversation);
    updateBadge();
    if (S.view === 'chats') { renderList(); if (wasActive) { renderMessages(true); renderHead(); if (ev.message.direction === 'note') renderInfo(); } }
    if (ev.message.direction === 'in') {
      announce(`${ev.conversation.customer_name}: ${ev.message.text || tr('[Ảnh/Tệp]')}`);
      if (!wasActive || document.visibilityState !== 'visible') beep();
      if (!wasActive && document.visibilityState === 'visible') {
        toast(`${ev.conversation.customer_name}: ${(ev.message.text || (ev.message.attachments?.length ? tr('[Ảnh/Tệp]') : '')).slice(0, 60)}`);
      }
    }
  } else if (ev.type === 'presence') {
    S.presence[ev.conversationId] = ev.users;
    if (S.view === 'chats' && S.active === ev.conversationId) renderHead();
  } else if (ev.type === 'conversation') {
    mergeConv(ev.conversation);
    updateBadge();
    if (S.view === 'chats') { renderList(); if (S.active === ev.conversation.id) { renderHead(); renderInfo(); } }
  }
}

/* ---------- UI frame ---------- */

/** Short beep on a new message (WebAudio, no sound file needed). */
let audioCtx = null;
function beep() {
  if (!S.sound || (typeof dndActive === 'function' && dndActive())) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    [660, 880].forEach((f, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = f; o.type = 'sine';
      g.gain.setValueAtTime(0.0001, t + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.15, t + i * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.16);
      o.connect(g).connect(audioCtx.destination);
      o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.18);
    });
  } catch { /* the browser blocks sound until the user interacts */ }
}

/* ---------- A separate address for each screen (router) ----------
   /  inbox · /chat/123 conversation · /overview dashboard · /settings · /settings/channels ...
   Changing screen → pushState; browser/phone Back → popstate → rebuild the right screen. */
const pathOf = () => S.view === 'chats' ? (S.active ? `/chat/${S.active}` : '/') : S.view === 'contacts' ? '/contacts' : S.view === 'dash' ? '/overview' : (S.sub ? `/settings/${S.sub}` : '/settings');
function syncUrl() {
  const p = pathOf();
  if (location.pathname === p) return;
  // Moving from one conversation to another replaces the entry instead of adding one: Back always returns to the message list, not through every conversation opened.
  const chatToChat = /^\/chat\/\d+$/.test(location.pathname) && /^\/chat\/\d+$/.test(p);
  if (chatToChat) history.replaceState(history.state, '', p); else history.pushState({ nav: 1 }, '', p);
}
/** Go back one step if the previous step is inside the app; otherwise (opened from a link) just rewrite the address in place. */
function navBack(fallback) {
  if (history.state?.nav) history.back(); else { fallback(); history.replaceState(null, '', pathOf()); }
}
function applyRoute() {
  const m = location.pathname.match(/^\/(chat|contacts|overview|settings)(?:\/([^/]+))?\/?$/);
  S.view = !m || m[1] === 'chat' ? 'chats' : m[1] === 'contacts' ? 'contacts' : m[1] === 'overview' ? 'dash' : 'settings';
  S.active = m && m[1] === 'chat' ? Number(m[2]) || null : null;
  S.sub = m && m[1] === 'settings' && m[2] && (m[2] === 'team' || SUBS[m[2]]) ? m[2] : null;
}
window.addEventListener('popstate', () => {
  if (!S.me) return;
  // on a customer info detail page: only step back to the group list, without reloading the conversation
  if (S.infoSub && S.infoOpen && S.view === 'chats' && location.pathname === `/chat/${S.active}`) { S.infoSub = null; renderInfo(); return; }
  applyRoute();
  if (S.view !== 'chats') { S.infoOpen = false; S.fromContact = null; }
  else if (S.fromContact && S.fromContact === S.active) S.infoOpen = !history.state?.chat;
  if (S.view === 'chats' && S.active) openConv(S.active);
  else if (S.view === 'chats' && document.getElementById('listcol')) { wsSend({ type: 'view', id: null }); applyMobileClass(); renderList(); renderChat(); }
  else render();
});

function render() {
  if (!S.me) return;
  if (S.view !== 'chats') stopVoice(true);
  syncUrl();
  const isPage = S.view !== 'chats';
  wsSend({ type: 'view', id: isPage ? null : S.active });
  const app = h('div', { class: `app${isPage ? ' page-view' : ''}${S.active && !isPage ? ' show-main hide-rail' : ''}` },
    renderRail(),
    isPage ? null : h('section', { class: 'listcol', id: 'listcol' }),
    h('main', { class: 'main', id: 'main' }));
  $root.replaceChildren(app);
  if (S.view === 'chats') { renderList(); renderChat(); }
  else if (S.view === 'contacts') renderContacts();
  else if (S.view === 'dash') renderDash();
  else renderSettings();
  updateBadge();
  renderConn();
}

function renderRail() {
  const btn = (view, ic, label, badge) => h('button', {
    class: 'rail-btn' + (S.view === view ? ' on' : ''), title: label,
    onclick: () => { S.view = view; S.sub = null; S.fromContact = null; render(); },
  }, icon(ic), h('span', { class: 'label' }, label), badge && h('span', { class: 'dot-badge', 'data-unread': '', hidden: true }, '0'));
  return h('nav', { class: 'rail' },
    h('img', { class: 'me', src: '/icons/icon-192.png', alt: '' }),
    btn('chats', 'message-circle', tr('Tin nhắn'), true),
    btn('contacts', 'contact', tr('Danh bạ')),
    btn('dash', 'chart-column', tr('Tổng quan')),
    h('div', { class: 'spacer' }),
    btn('settings', 'settings', tr('Cài đặt')));
}

/* ---------- Conversation list ---------- */

const FILTERS = [['all', tr('Tất cả')], ['waiting', tr('Cần trả lời')], ['unread', tr('Chưa đọc')], ['mine', tr('Của tôi')], ['unassigned', tr('Chưa giao')], ['closed', tr('Đã đóng')]];

/** How long the customer has been waiting for a staff reply (only when the customer spoke last). */
function waitInfo(c) {
  if (c.status !== 'open' || c.last_dir !== 'in') return null;
  const m = Math.floor((Date.now() - (c.waiting_since || c.last_message_at)) / 60000);
  const text = m < 1 ? tr('Vừa nhắn') : m < 60 ? tr(`Chờ {m} phút`, { m }) : m < 1440 ? tr(`Chờ {v1} giờ`, { v1: Math.floor(m / 60) }) : tr(`Chờ {v1} ngày`, { v1: Math.floor(m / 1440) });
  const sla = S.me?.limits?.sla_minutes || 15;
  return { text, level: m >= sla ? 'bad' : m >= Math.max(1, Math.ceil(sla / 3)) ? 'warn' : 'ok' };
}
/** Preview line: "You" only when you sent it; for colleagues show their name. */
function senderPrefix(userId, name) {
  if (userId == null) return '';
  if (userId === 0) return tr('Tự động: ');
  return userId === S.me.id ? tr('Bạn: ') : `${name || tr('Nhân viên')}: `;
}

/**
 * Reply deadline imposed by the channel, counted from the customer's last message. Web/Telegram have no limit.
 * Messenger: 24 hours standard, Human Agent tag up to 7 days. Zalo OA: free for 48 hours, the API can send up to 7 days.
 */
function replyWindow(c) {
  const free = { facebook: 24, zalo: 48 }[c.channel_type];
  if (!free || !c.last_in_at) return null;
  const hours = (Date.now() - c.last_in_at) / 3600e3, left = (h) => fmtDuration(Math.max(0, h - hours) * 3600e3);
  const fb = c.channel_type === 'facebook';
  if (hours < free) {
    return { level: free - hours <= 4 ? 'warn' : 'ok', text: fb ? tr(`Còn {time} để trả lời thường`, { time: left(free) }) : tr(`Còn {time} gửi tin miễn phí`, { time: left(free) }) };
  }
  if (hours < 168) {
    return { level: 'warn', text: fb ? tr(`Quá 24 giờ: gửi bằng thẻ Human Agent, còn {time}. Không gửi quảng cáo.`, { time: left(168) })
      : tr(`Quá 48 giờ: Zalo tính phí tin này, còn {time} để gửi`, { time: left(168) }) };
  }
  return { level: 'bad', text: tr('Đã quá 7 ngày kể từ tin cuối của khách: kênh có thể từ chối tin gửi đi') };
}
function renderWindow() {
  const bar = document.getElementById('winbar'), c = byId(S.active);
  if (!bar || !c) return;
  const w = replyWindow(c);
  bar.hidden = !w;
  if (!w) return bar.replaceChildren();
  bar.className = `winbar ${w.level}`;
  bar.replaceChildren(icon(w.level === 'ok' ? 'clock' : 'circle-alert'), h('span', {}, w.text));
}

/** Assign the conversation straight from the chat header. */
function assignMenu(c, anchor) {
  const list = [{ id: null, name: tr('— Chưa giao —') }, ...S.users.filter((u) => u.active !== false)];
  openPopup(anchor, list.map((u) => ({ label: u.id === S.me.id ? u.name + tr(' (tôi)') : u.name, icon: (c.assignee_id ?? null) === u.id ? 'check' : 'user' })), {
    onPick: async (i) => {
      closeDd();
      try {
        mergeConv((await api(`/conversations/${c.id}/assign`, { method: 'POST', body: { user_id: list[i].id } })).conversation);
        renderList(); renderHead(); renderInfo(); toast(tr('Đã cập nhật người phụ trách'));
      } catch (x) { fail(x); }
    } });
}

/** ⋯ menu in the chat header: actions used less often than the Close button. */
function headMore(c) {
  const more = moreMenu(tr('Tùy chọn hội thoại'), [
    { label: tr('Giao hội thoại'), icon: 'user-plus', run: () => setTimeout(() => assignMenu(c, more), 0) },
    { label: tr('Tìm trong hội thoại'), icon: 'search', run: () => toggleFind() },
    { label: tr('Thông tin khách & ghi chú nội bộ'), icon: 'info', run: () => { S.infoOpen = !S.infoOpen; document.getElementById('info').hidden = !S.infoOpen; renderInfo(); } }]);
  return more;
}

let searchTimer = null;
let loadingMore = false;
async function loadMore(box) {
  if (!S.more || loadingMore || box.scrollHeight - box.scrollTop - box.clientHeight > 300) return;
  loadingMore = true;
  try { S.limit += PAGE; await loadConvs(); renderList(); } catch (x) { fail(x); } finally { loadingMore = false; }
}

const patchConv = async (c, body) => { try { mergeConv((await api(`/conversations/${c.id}`, { method: 'PATCH', body })).conversation); updateBadge(); renderList(); if (S.active === c.id) { renderHead(); renderInfo(); } } catch (x) { fail(x); } };
function snoozeChoices() {
  const h1 = 3600e3, d = new Date(); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0);
  return [[tr('1 giờ nữa'), Date.now() + h1], [tr('3 giờ nữa'), Date.now() + 3 * h1], [tr('Sáng mai 8:00'), d.getTime()], [tr('3 ngày nữa'), Date.now() + 72 * h1]];
}
function snoozeMenu(c, anchor) {
  const ch = snoozeChoices();
  openPopup(anchor, ch.map(([label]) => ({ label, icon: 'alarm-clock' })), { onPick: (i) => { closeDd(); patchConv(c, { snooze_until: ch[i][1] }); toast(tr(`Sẽ hiện lại lúc {v1}`, { v1: fmtClock(ch[i][1]) })); } });
}
/** Quick actions on a conversation in the list: used by the menu (right-click / long-press) and by swipe. */
function convActions(c, anchor) {
  const acts = [
    { label: c.pinned ? tr('Bỏ ghim') : tr('Ghim lên đầu'), icon: 'pin', run: () => patchConv(c, { pinned: !c.pinned }) },
    { label: tr('Hoãn…'), icon: 'alarm-clock', run: () => setTimeout(() => snoozeMenu(c, anchor), 0) },
    c.status === 'closed' ? { label: tr('Mở lại'), icon: 'check', run: () => patchConv(c, { status: 'open' }) }
      : { label: tr('Đóng hội thoại'), icon: 'check', run: () => patchConv(c, { status: 'closed' }) },
  ];
  if (!c.unread) acts.push({ label: tr('Đánh dấu chưa đọc'), icon: 'mail', run: () => patchConv(c, { mark_unread: true }) });
  if (c.assignee_id !== S.me.id) acts.push({ label: tr('Nhận hội thoại này'), icon: 'user', run: async () => { try { mergeConv((await api(`/conversations/${c.id}/assign`, { method: 'POST', body: { user_id: S.me.id } })).conversation); renderList(); } catch (x) { fail(x); } } });
  return acts;
}
function convMenu(c, anchor) {
  const acts = convActions(c, anchor);
  openPopup(anchor, acts, { onPick: (i) => { closeDd(); acts[i].run(); } });
}
/** Wrap a conversation row: right-click / long-press opens the menu, swiping left reveals Pin - Snooze - Close (touch). */
function rowWrap(c, row) {
  const wrap = h('div', { class: 'swrap' }), W = 192;
  const acts = h('div', { class: 'swact' },
    h('button', { type: 'button', class: 'sw pin', onclick: () => { wrap.classList.remove('open'); row.style.transform = ''; patchConv(c, { pinned: !c.pinned }); } }, icon('pin'), c.pinned ? tr('Bỏ ghim') : tr('Ghim')),
    h('button', { type: 'button', class: 'sw snz', onclick: () => { wrap.classList.remove('open'); row.style.transform = ''; snoozeMenu(c, row); } }, icon('alarm-clock'), tr('Hoãn')),
    h('button', { type: 'button', class: 'sw cls', onclick: () => { wrap.classList.remove('open'); row.style.transform = ''; patchConv(c, { status: c.status === 'closed' ? 'open' : 'closed' }); } }, icon('check'), c.status === 'closed' ? tr('Mở lại') : tr('Đóng')));
  row.addEventListener('contextmenu', (e) => { e.preventDefault(); convMenu(c, row); });
  let x0 = 0, y0 = 0, dx = 0, mode = '', timer = null, startX = 0;
  const base = () => (wrap.classList.contains('open') ? -W : 0);
  row.addEventListener('touchstart', (e) => {
    const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; dx = 0; mode = ''; startX = base();
    clearTimeout(timer); timer = setTimeout(() => { if (!mode) { mode = 'press'; navigator.vibrate?.(8); convMenu(c, row); } }, 500);
  }, { passive: true });
  row.addEventListener('touchmove', (e) => {
    const t = e.touches[0], mx = t.clientX - x0, my = t.clientY - y0;
    if (!mode && (Math.abs(mx) > 8 || Math.abs(my) > 8)) { clearTimeout(timer); mode = Math.abs(mx) > Math.abs(my) ? 'swipe' : 'scroll'; if (mode === 'swipe') { wrap.classList.add('drag'); row.style.transition = 'none'; } }
    if (mode === 'swipe') { dx = Math.max(-W, Math.min(0, startX + mx)); row.style.transform = `translateX(${dx}px)`; }
  }, { passive: true });
  const end = () => {
    clearTimeout(timer);
    if (mode === 'swipe') { row.style.transition = ''; const open = dx < -W / 2; wrap.classList.toggle('open', open); row.style.transform = open ? `translateX(${-W}px)` : ''; setTimeout(() => wrap.classList.remove('drag'), 220); row.dataset.swiped = '1'; setTimeout(() => delete row.dataset.swiped, 350); }
  };
  row.addEventListener('touchend', end); row.addEventListener('touchcancel', end);
  row.addEventListener('click', (e) => { if (row.dataset.swiped || wrap.classList.contains('open')) { e.stopImmediatePropagation(); wrap.classList.remove('open'); row.style.transform = ''; } }, true);
  wrap.append(acts, row);
  return wrap;
}

function renderList() {
  const col = document.getElementById('listcol');
  if (!col) return;
  let head = col.querySelector('.list-head');
  if (!head) {
    const input = h('input', { autocomplete: 'off', id: 'search', name: 'search', type: 'search', placeholder: tr('Tìm tên, số điện thoại…'), value: S.q,
      oninput: (e) => {
        S.q = e.target.value;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(async () => { try { await loadConvs(); renderList(); } catch (x) { fail(x); } }, 250);
      } });
    head = h('div', { class: 'list-head' }, h('div', { class: 'search' }, icon('search'), input));
    col.replaceChildren(head, h('div', { class: 'chips', id: 'chips' }), h('div', { class: 'convs', id: 'convs', onscroll: (e) => loadMore(e.currentTarget) }));
  }
  const chips = document.getElementById('chips');
  chips.replaceChildren(...FILTERS.map(([k, label]) => h('button', {
    class: 'chip' + (S.filter === k ? ' on' : ''),
    onclick: async () => { S.filter = k; try { await loadConvs(); renderList(); } catch (x) { fail(x); } },
  }, label)));
  const box = document.getElementById('convs');
  const hitRows = S.hits.length ? [h('div', { class: 'stitle hits-title' }, tr(`Tin nhắn có "{v1}" ({length}{v2})`, { v1: S.q.trim(), length: S.hits.length, v2: S.hits.length >= 40 ? '+' : '' })),
    ...S.hits.map((m) => h('div', { class: 'conv hit', onclick: () => openHit(m, S.q) }, avatar(m),
      h('div', { class: 'meta' },
        h('div', { class: 'top' }, h('span', { class: 'name' }, m.customer_name), h('span', { class: 'time' }, fmtTime(m.created_at))),
        h('div', { class: 'bot' }, h('span', { class: 'last' }, m.direction === 'out' ? senderPrefix(m.user_id ?? 0, m.user_name) : '', ...hl(m.text, S.q, true))))))] : [];
  if (!S.convs.length && !hitRows.length) {
    box.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'big' }, icon('message-circle')),
      S.q ? tr('Không tìm thấy kết quả') : tr('Chưa có tin nhắn nào'),
      h('div', { class: 'small' }, S.q ? tr('Thử đổi từ khóa khác') : tr('Khi khách nhắn tin, hội thoại sẽ xuất hiện ở đây'))));
    return;
  }
  if (S.q && S.convs.length) box.replaceChildren(h('div', { class: 'stitle hits-title' }, tr(`Hội thoại ({length})`, { length: S.convs.length })));
  else box.replaceChildren();
  box.append(...S.convs.map((c) => rowWrap(c, h('div', {
    class: `conv${c.id === S.active ? ' on' : ''}${c.unread ? ' unread' : ''}`, onclick: () => openConv(c.id),
  }, avatar(c),
  h('div', { class: 'meta' },
    h('div', { class: 'top' }, h('span', { class: 'name' }, c.customer_name), h('span', { class: 'time' }, fmtTime(c.last_message_at))),
    h('div', { class: 'bot' }, h('span', { class: 'last' }, c.last_text ? senderPrefix(c.last_sender, c.last_sender_name) + c.last_text : '…'),
      c.pinned ? icon('pin', 'pinico') : null,
      c.unread ? h('span', { class: 'badge' }, c.unread > 99 ? '99+' : c.unread) : null),
    (() => {
      const w = waitInfo(c);
      // Show the assignee name only when it is not yourself.
      const tags = [c.assignee_name ? (c.assignee_id === S.me.id ? null : h('span', { class: 'mini' }, icon('user'), ' ' + c.assignee_name)) : (c.status === 'open' ? h('span', { class: 'mini warn' }, tr('Chưa giao')) : null)].filter(Boolean);
      if (w) tags.unshift(h('span', { class: `mini ${w.level}` }, icon('clock'), ' ' + w.text));
      return tags.length ? h('div', { class: 'minis' }, ...tags) : null;
    })())))), ...hitRows);
}


/* ---------- Chat view ---------- */

async function openConv(id) {
  S.view = 'chats'; S.active = id; S.msgs = []; S.noMore = false; S.notesAll = false; S.infoSub = null; S.editNote = null; S.editing = null; S.find = null; S.hl = ''; S.sysOpen = new Set(); S.newBelow = 0;
  S.pending = []; S.replyTo = null;
  stopVoice(true);
  if (S.fromContact !== id) S.fromContact = null;
  if (S.peek && S.peek !== id) { S.convs = S.convs.filter((c) => c.id !== S.peek); S.peek = null; }
  syncUrl();
  wsSend({ type: 'view', id });
  if (!document.getElementById('main')) render(); else { applyMobileClass(); renderList(); renderChat(); }
  try {
    const r = await api(`/conversations/${id}/messages`);
    if (S.active !== id) return;
    S.msgs = r.messages; S.noMore = r.messages.length < 60;
    mergeConv(r.conversation);
    if (r.conversation.unread) {
      await api(`/conversations/${id}/read`, { method: 'POST' });
      const c = byId(id); if (c) c.unread = 0;
      S.unread.delete(id);
    }
    updateBadge(); renderList(); renderHead(); renderMessages(true); renderInfo();
  } catch (e) { fail(e); }
}

function applyMobileClass() {
  const app = document.querySelector('.app');
  if (!app) return;
  app.classList.toggle('show-main', !!S.active);
  app.classList.toggle('hide-rail', !!S.active);
}

function wsSend(obj) {
  if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(obj));
}

const FILE_ACCEPT = 'image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv';
function renderChat() {
  const main = document.getElementById('main');
  if (!main) return;
  if (!S.active) {
    stopVoice(true);
    main.replaceChildren(h('div', { class: 'nochat' }, h('div', {},
      h('img', { src: '/icons/icon-192.png', alt: '' }),
      h('h2', {}, tr('Chào mừng đến với OminiChat')),
      h('div', {}, tr('Chọn một cuộc trò chuyện để bắt đầu trả lời khách hàng')))));
    return;
  }
  const ta = h('textarea', { autocomplete: 'off', rows: 1, placeholder: tr('Tin nhắn (gõ / để chọn mẫu)'), id: 'ta', name: 'message',
    oninput: () => { autosize(ta); updateSend(); sendTyping(); slashCheck(); },
    onkeydown: (e) => {
      if (slashKey(e)) return;
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover: hover)').matches) { e.preventDefault(); send(); }
    },
    onpaste: (e) => {
      const files = [...(e.clipboardData?.files || [])];
      if (files.length) { e.preventDefault(); files.forEach(addFile); }
    } });
  const fileInput = h('input', { type: 'file', multiple: true, hidden: true, id: 'fileinput', name: 'file',
    accept: FILE_ACCEPT,
    onchange: (e) => { [...e.target.files].forEach(addFile); e.target.value = ''; } });
  const sendBtn = h('button', { class: 'send', id: 'sendbtn', title: tr('Gửi'), disabled: true, onclick: send, html: svg('send') });
  const composer = h('div', { class: 'composer', id: 'composer' },
    h('div', { id: 'outbar', class: 'pending' }), h('div', { id: 'replybar' }), h('div', { id: 'linkbar' }), h('div', { id: 'pending', class: 'pending' }),
    h('div', { class: 'compose-row' },
      h('div', { class: 'popover', id: 'tplpop', hidden: true }), h('div', { class: 'popover emoji', id: 'emojipop', hidden: true }),
      h('div', { class: 'ctools' },
        h('button', { class: 'icon-btn c-emoji', title: tr('Biểu tượng cảm xúc'), onclick: toggleEmoji, html: svg('smile') }),
        h('button', { class: 'icon-btn c-image', title: tr('Gửi ảnh'), onclick: () => { fileInput.accept = 'image/*'; fileInput.click(); fileInput.accept = FILE_ACCEPT; }, html: svg('image') }),
        h('button', { class: 'icon-btn c-file', title: tr('Đính kèm ảnh/tệp'), onclick: () => fileInput.click(), html: svg('paperclip') }),
        h('button', { class: 'icon-btn c-voice', id: 'voicebtn', title: tr('Ghi âm tin thoại'), 'aria-label': tr('Ghi âm tin thoại'), onclick: toggleVoice, html: svg('mic') }),
        h('button', { class: 'icon-btn c-tpl', title: tr('Tin nhắn mẫu (hoặc gõ /)'), onclick: toggleTemplates, html: svg('file-text') })),
      h('div', { class: 'cinput' }, ta, sendBtn), fileInput));
  const chatMain = h('div', { class: 'chat-main',
    ondragover: (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); chatMain.classList.add('drop'); } },
    ondragleave: (e) => { if (e.target === chatMain) chatMain.classList.remove('drop'); },
    ondrop: (e) => { e.preventDefault(); chatMain.classList.remove('drop'); [...(e.dataTransfer?.files || [])].forEach(addFile); } },
  h('div', { class: 'chat-head', id: 'head' }), h('div', { class: 'findbar', id: 'findbar', 'aria-hidden': 'true' }), h('div', { class: 'findnav', id: 'findnav', 'aria-hidden': 'true' }), h('div', { class: 'pinbar', id: 'pinbar', hidden: true }), h('div', { class: 'msgs', id: 'msgs', onscroll: (e) => edgeLines(e.currentTarget) }), h('div', { class: 'winbar', id: 'winbar', role: 'status', hidden: true }), composer);
  main.replaceChildren(h('div', { class: 'chat' }, chatMain, h('aside', { class: 'info', id: 'info', hidden: !S.infoOpen })));
  renderHead(); renderMessages(true); renderInfo(); renderPending(); renderReplyBar(); renderFind(); renderOutbox(); markVoice(); flushOutbox();
}

/* ----- Find in the open conversation ----- */

function toggleFind(open = !S.find) {
  S.find = open ? (S.find || { q: '', hits: [], i: 0 }) : null;
  if (!open) { S.hl = ''; renderMessages(false); }
  renderFind();
  if (open) document.getElementById('findin')?.focus();
}
let findTimer = null;
function renderFind() {
  const bar = document.getElementById('findbar'), nav = document.getElementById('findnav');
  if (!bar) return;
  const open = !!S.find;
  for (const el of [bar, nav]) { el.classList.toggle('open', open); el.setAttribute('aria-hidden', open ? 'false' : 'true'); }
  if (!open) return;
  const f = S.find;
  const input = h('input', { id: 'findin', name: 'find', type: 'search', autocomplete: 'off', enterkeyhint: 'search', placeholder: tr('Tìm tin nhắn văn bản'), value: f.q,
    oninput: (e) => { f.q = e.target.value; clearTimeout(findTimer); findTimer = setTimeout(runFind, 220); },
    onkeydown: (e) => {
      if (e.key === 'Enter') { e.preventDefault(); stepFind(e.shiftKey ? 1 : -1); }
      else if (e.key === 'Escape') toggleFind(false);
    } });
  const step = (cls) => [
    h('button', { class: 'icon-btn ' + cls, title: tr('Kết quả cũ hơn (Enter)'), html: svg('chevron-up'), onclick: () => stepFind(1) }),
    h('button', { class: 'icon-btn ' + cls, title: tr('Kết quả mới hơn (Shift+Enter)'), html: svg('chevron-down'), onclick: () => stepFind(-1) })];
  bar.replaceChildren(
    h('button', { class: 'icon-btn fback', title: tr('Đóng tìm kiếm'), html: svg('chevron-left'), onclick: () => toggleFind(false) }),
    h('div', { class: 'search' }, icon('search'), input), h('span', { class: 'cnt findcnt' }), ...step('fdesk'));
  nav.replaceChildren(h('span', { class: 'cnt findcnt' }), h('span', { class: 'grow' }), ...step('fmob'));
  updateFindCount();
}
function updateFindCount() {
  const f = S.find;
  if (!f) return;
  const t = norm(f.q).trim().length < 2 ? '' : f.hits.length ? `${f.i + 1}/${f.hits.length}` : tr('Không có kết quả');
  document.querySelectorAll('.findcnt').forEach((el) => { el.textContent = t; });
}
async function runFind() {
  const f = S.find; if (!f) return;
  const q = f.q, conv = S.active;
  if (norm(q).trim().length < 2) { f.hits = []; S.hl = ''; renderMessages(false); updateFindCount(); return; }
  try {
    const r = await api(`/conversations/${conv}/search?q=${encodeURIComponent(q)}`);
    if (S.find !== f || f.q !== q || S.active !== conv) return;
    f.hits = r.messages; f.i = 0; S.hl = q; updateFindCount();
    if (f.hits.length) await gotoMsg(f.hits[0].id); else renderMessages(false);
    markCurrentHit();
  } catch (e) { fail(e); }
}
async function stepFind(d) {
  const f = S.find; if (!f || !f.hits.length) return;
  f.i = (f.i + d + f.hits.length) % f.hits.length;
  updateFindCount();
  await gotoMsg(f.hits[f.i].id);
  markCurrentHit();
}
function markCurrentHit() {
  document.querySelectorAll('.bubble-wrap.hit-cur').forEach((e) => e.classList.remove('hit-cur'));
  const id = S.find?.hits[S.find.i]?.id;
  if (id) document.querySelector(`.bubble-wrap[data-id="${id}"]`)?.classList.add('hit-cur');
}

function autosize(ta) {
  ta.style.height = 'auto';
  ta.style.height = Math.min(ta.scrollHeight, 140) + 'px';
  ta.style.overflowY = ta.scrollHeight > 140 ? 'auto' : 'hidden';
}

function updateSend() {
  const btn = document.getElementById('sendbtn'), ta = document.getElementById('ta');
  if (!btn || !ta) return;
  const uploading = S.pending.some((p) => p.uploading);
  btn.disabled = uploading || !(ta.value.trim() || S.pending.some((p) => p.id && !p.uploading));
  if (typeof linkWatch === 'function') linkWatch(ta.value);
}

let lastTyping = 0;
function sendTyping() {
  if (Date.now() - lastTyping < 2500) return;
  lastTyping = Date.now();
  wsSend({ type: 'typing' });
}

function renderHead() {
  const head = document.getElementById('head');
  const c = byId(S.active);
  if (!head || !c) return;
  const others = (S.presence[c.id] || []).filter((u) => u.id !== S.me.id);
  const typing = others.filter((u) => u.typing);
  const presence = typing.length ? h('span', { class: 'presence typing' }, icon('pen-line'), tr(` {v1} đang soạn tin…`, { v1: typing.map((u) => u.name).join(', ') }))
    : others.length ? h('span', { class: 'presence' }, icon('eye'), tr(` {v1} đang xem`, { v1: others.map((u) => u.name).join(', ') })) : null;
  head.replaceChildren(
    h('button', { class: 'icon-btn back', title: tr('Quay lại'), html: svg('chevron-left'), onclick: () => navBack(() => { S.active = null; wsSend({ type: 'view', id: null }); applyMobileClass(); renderList(); renderChat(); }) }),
    avatar(c, true),
    h('div', { class: 'who' }, h('b', {}, c.customer_name),
      h('span', {}, h('span', { class: 'sub-ch' }, `${CH_NAME[c.channel_type] || c.channel_type} · `), // phone: hidden, the avatar already carries the channel icon
        `${!c.assignee_name ? tr('Chưa có người phụ trách') : c.assignee_id === S.me.id ? tr('Bạn phụ trách') : tr('Phụ trách: {name}', { name: c.assignee_name })}${c.status === 'closed' ? ' · ' + tr('Đã đóng') : ''}`),
      presence),
    // At most 2 buttons on the right: Close/Reopen and the ⋯ menu
    h('button', { class: 'icon-btn', title: c.status === 'closed' ? tr('Mở lại hội thoại') : tr('Đóng hội thoại'), 'aria-label': c.status === 'closed' ? tr('Mở lại hội thoại') : tr('Đóng hội thoại'),
      html: svg(c.status === 'closed' ? 'rotate-ccw' : 'check'), onclick: () => patchConv(c, { status: c.status === 'closed' ? 'open' : 'closed' }) }),
    headMore(c));
  renderPinBar(); renderWindow();
}
/** Pinned bar under the chat header: shows the latest pin. With several pins a "+N pinned" button opens a FLOATING list over the chat (messages are not pushed down). */
function renderPinBar() {
  const bar = document.getElementById('pinbar'), c = byId(S.active);
  if (!bar) return;
  const pins = c?.pins || [];
  bar.hidden = !pins.length;
  if (!pins.length) { bar.replaceChildren(); S.pinsOpen = false; return; }
  if (pins.length < 2) S.pinsOpen = false;
  const menu = (p) => moreMenu(tr('Tùy chọn tin ghim'), [
    { label: tr('Mở bảng tin'), icon: 'layout-list', run: () => { S.pinsOpen = false; renderPinBar(); openBoard(); } },
    { label: tr('Đến tin nhắn'), icon: 'forward', run: () => { S.pinsOpen = false; renderPinBar(); gotoMsg(p.id); } },
    { label: tr('Bỏ ghim'), icon: 'pin', danger: true, run: () => patchConv(c, { unpin_message: p.id }) }]);
  const open = !!S.pinsOpen && pins.length > 1;
  const top = h('div', { class: 'pinrow' }, icon('pin'),
    h('button', { type: 'button', class: 'pintext', onclick: () => gotoMsg(pins[0].id) }, pins.length === 1 ? h('b', {}, tr('Tin nhắn đã ghim')) : null, h('span', {}, pins[0].text || tr('[Ảnh/Tệp]'))),
    pins.length > 1 ? h('button', { type: 'button', class: 'chip sm', 'aria-expanded': String(open), onclick: () => { S.pinsOpen = !S.pinsOpen; renderPinBar(); } }, tr(`+{n} ghim`, { n: pins.length - 1 }), icon(open ? 'chevron-up' : 'chevron-down')) : null,
    menu(pins[0]));
  const panel = open ? h('div', { class: 'pinpanel' },
    h('div', { class: 'pinphead' }, h('b', {}, tr(`Danh sách ghim ({length})`, { length: pins.length })), h('button', { type: 'button', class: 'linkbtn', onclick: () => { S.pinsOpen = false; renderPinBar(); } }, tr('Thu gọn'), icon('chevron-up'))),
    ...pins.map((p) => h('div', { class: 'pinrow' }, h('span', { class: 'pinsp' }),
      h('button', { type: 'button', class: 'pintext', onclick: () => { S.pinsOpen = false; renderPinBar(); gotoMsg(p.id); } }, h('b', {}, p.from === 'customer' ? c.customer_name : p.user_name || tr('Nhân viên')), h('span', {}, p.text || tr('[Ảnh/Tệp]'))), menu(p))),
    h('button', { type: 'button', class: 'pinall', onclick: () => { S.pinsOpen = false; renderPinBar(); openBoard(); } }, tr('Xem tất cả ở bảng tin'), icon('chevron-right'))) : null;
  bar.replaceChildren(top, ...(panel ? [panel] : []));
}

const fmtSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

function attNodes(list) {
  return list.map((a) => a.audio
    ? h('audio', { class: 'att-audio', controls: true, preload: 'metadata', src: a.url })
    : a.image
    ? h('img', { class: 'att-img', src: a.url, alt: a.name, loading: 'lazy', width: 240, height: 180, onclick: () => lightbox(a.url) })
    : h('a', { class: 'att-file', href: a.url, download: a.name, target: '_blank', rel: 'noopener' },
      icon('file'), h('span', { class: 'grow' }, h('b', {}, a.name), h('small', {}, fmtSize(a.size)))));
}

function lightbox(url) {
  const close = () => { box.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const box = h('div', { class: 'lightbox', onclick: close }, h('img', { src: url, alt: '' }),
    h('button', { class: 'icon-btn', title: tr('Đóng'), html: svg('x'), onclick: close }));
  document.addEventListener('keydown', onKey);
  document.body.append(box);
}

const REACTIONS = ['👍', '❤️', '😆', '😮', '😢', '😡'];
async function react(m, emoji) {
  try {
    const r = await api(`/messages/${m.id}/reaction`, { method: 'POST', body: { emoji } });
    S.msgs = S.msgs.map((x) => (x.id === r.message.id ? r.message : x)); renderMessages(false);
  } catch (x) { fail(x); }
}
/** Forward: pick a target conversation; the content is put into the composer so the agent can review it before sending. */
function forwardMenu(m, anchor) {
  const list = S.convs.filter((c) => c.id !== m.conversation_id).slice(0, 40);
  if (!list.length) return toast(tr('Chưa có hội thoại khác để chuyển tiếp'));
  openPopup(anchor, list.map((c) => ({ label: c.customer_name, icon: 'user' })), { onPick: async (i) => {
    closeDd(); await openConv(list[i].id);
    const ta = document.getElementById('ta'); if (!ta) return;
    ta.value = m.text; autosize(ta); updateSend(); ta.focus();
    toast(tr('Đã chép vào ô soạn tin, kiểm tra rồi bấm gửi'));
  } });
}
const ageMin = (m) => (Date.now() - m.created_at) / 60000;
/** Rights to edit / recall a message: website chat (customer has not received it) or Telegram, within the allowed time (set by the admin). */
function msgRights(m) {
  const conv = byId(S.active), L = S.me.limits || {};
  const base = m.direction === 'out' && !m.recalled_at && !m.seen_at && (conv?.channel_type === 'web' || (conv?.channel_type === 'telegram' && !!m.ext_ids)) && m.id > 0;
  const mine = m.user_id === S.me.id, mgr = S.me.role !== 'agent';
  return { edit: base && mine && L.edit_minutes > 0 && ageMin(m) < L.edit_minutes && !m.attachments?.length,
    recall: base && (mine || mgr) && L.recall_minutes > 0 && ageMin(m) < L.recall_minutes };
}
/** Shared dialog: title + close button, closes on backdrop click / Esc. */
function openModal(title, ...body) {
  const opener = document.activeElement;
  const close = () => { wrap.remove(); document.removeEventListener('keydown', esc, true); opener?.focus?.(); };
  const esc = (e) => {
    if ([...document.querySelectorAll('.modal')].pop() !== wrap) return; // only the topmost dialog
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key !== 'Tab') return;
    const items = [...wrap.querySelectorAll('button, [href], input, textarea, summary, [tabindex]:not([tabindex="-1"])')].filter((el) => !el.disabled && el.offsetParent);
    if (!items.length) return;
    const at = items.indexOf(document.activeElement), next = e.shiftKey ? at - 1 : at + 1;
    e.preventDefault(); // focus stays inside the dialog
    items[(next + items.length) % items.length].focus();
  };
  const wrap = h('div', { class: 'modal', onclick: (e) => { if (e.target === wrap) close(); } },
    h('div', { class: 'modal-box', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'modal-head' }, h('b', {}, title), h('button', { class: 'icon-btn', title: tr('Đóng'), html: svg('x'), onclick: close })),
      h('div', { class: 'modal-body' }, ...body)));
  document.addEventListener('keydown', esc, true);
  document.body.append(wrap);
  wrap.querySelector('button')?.focus();
  return close;
}
/** "Message info" like Zalo: the message, sender, time, and whether the customer received it. */
function msgDetails(m) {
  const conv = byId(S.active), mine = m.direction === 'out';
  const who = mine ? (m.user_name || tr('Tin tự động')) : (conv?.customer_name || tr('Khách'));
  const row = (k, v) => h('div', { class: 'drow' }, h('span', {}, k), h('b', {}, v));
  const status = !mine ? null : conv?.channel_type !== 'web' ? tr('Kênh này không báo đã đọc') : m.seen_at ? tr(`Đã nhận lúc {v1}`, { v1: fmtClock(m.seen_at) }) : tr('Chưa nhận (khách chưa mở khung chat)');
  openModal(tr('Thông tin tin nhắn'),
    h('div', { class: 'dmsg' }, mine ? null : initial(who), h('div', { class: 'bubble' + (mine ? ' out' : '') }, h('div', { class: 'dwho' }, who),
      h('div', { class: 'txt' }, m.recalled_at ? tr('Tin nhắn đã được thu hồi') : m.text || (m.attachments?.length ? tr('[Ảnh/Tệp]') : '')),
      h('div', { class: 'dtime' }, `${fmtDay(m.created_at)} • ${fmtClock(m.created_at)}`))),
    h('div', { class: 'dlist' }, row(tr('Kênh'), conv?.channel_name || ''), row(tr('Người gửi'), who), row(tr('Gửi lúc'), `${fmtClock(m.created_at)} · ${fmtDay(m.created_at)}`),
      status && row(tr('Trạng thái'), status), m.edited_at && row(tr('Đã sửa lúc'), fmtClock(m.edited_at))));
}
function startEdit(m) {
  S.editing = m; S.replyTo = null;
  const ta = document.getElementById('ta'); ta.value = m.text; autosize(ta); updateSend(); renderReplyBar(); ta.focus();
}
async function saveEdit(ta, text) {
  const m = S.editing; if (!text) return;
  try {
    const r = await api(`/messages/${m.id}/edit`, { method: 'POST', body: { text } });
    S.msgs = S.msgs.map((x) => (x.id === r.message.id ? r.message : x));
    S.editing = null; ta.value = ''; autosize(ta); renderReplyBar(); renderMessages(false); updateSend(); toast(tr('Đã sửa tin nhắn'));
  } catch (x) { fail(x); }
}
async function recallMsg(m) {
  if (!confirm(tr('Thu hồi tin nhắn này? Khách sẽ không còn thấy nó.'))) return;
  try { const r = await api(`/messages/${m.id}/recall`, { method: 'POST' }); S.msgs = S.msgs.map((x) => (x.id === r.message.id ? r.message : x)); renderMessages(false); toast(tr('Đã thu hồi')); } catch (x) { fail(x); }
}
async function reloadMsgs() {
  const r = await api(`/conversations/${S.active}/messages`); S.msgs = r.messages; renderMessages(true);
}
/** Actions menu for a message: right-click (desktop) or long-press (phone). */
function msgMenu(m, anchor) {
  const c = byId(S.active), rt = msgRights(m);
  const acts = [{ label: tr('Trả lời'), icon: 'reply', run: () => setReply(m) }];
  if (m.text) {
    acts.push({ label: tr('Chuyển tiếp'), icon: 'forward', run: () => setTimeout(() => forwardMenu(m, anchor), 0) });
    acts.push({ label: tr('Sao chép'), icon: 'copy', run: async () => { try { await navigator.clipboard.writeText(m.text); toast(tr('Đã sao chép')); } catch { toast(tr('Không sao chép được'), true); } } });
    const pinned = (c?.pins || []).some((p) => p.id === m.id);
    acts.push({ label: pinned ? tr('Bỏ ghim tin nhắn') : tr('Ghim tin nhắn'), icon: 'pin', sep: true, run: () => patchConv(c, pinned ? { unpin_message: m.id } : { pin_message: m.id }) });
    acts.push({ label: tr('Chuyển thành ghi chú nội bộ'), icon: 'sticky-note', run: async () => {
      try { await api(`/conversations/${m.conversation_id}/messages`, { method: 'POST', body: { text: m.text, note: true } }); toast(tr('Đã thêm vào ghi chú nội bộ')); } catch (x) { fail(x); }
    } });
  }
  acts.push({ label: tr('Xem chi tiết'), icon: 'info', sep: true, run: () => msgDetails(m) });
  if (rt.edit) acts.push({ label: tr('Sửa tin nhắn'), icon: 'pencil', sep: true, run: () => startEdit(m) });
  if (rt.recall) acts.push({ label: tr('Thu hồi tin nhắn'), icon: 'undo-2', danger: true, sep: !rt.edit, run: () => recallMsg(m) });
  openPopup(anchor, acts, { onPick: (i) => { closeDd(); acts[i].run(); } });
}
function emojiRow(m) {
  const mine = m.reactions?.[S.me.id];
  return h('div', { class: 'emoji-row', role: 'group', 'aria-label': tr('Cảm xúc') }, ...REACTIONS.map((e) => h('button', { type: 'button', class: 'emo' + (mine === e ? ' on' : ''), title: e, onclick: () => { closeDd(); react(m, e); } }, e)));
}
/** 👍 button beside a message (like Zalo): opens the reaction bar without long-pressing. */
function reactPill(m, anchor) { openPopup(anchor, [], { onPick: () => {}, head: emojiRow(m) }); }
function bindMsgMenu(el, m) {
  el.addEventListener('contextmenu', (e) => { if (e.target.closest('a, img')) return; e.preventDefault(); msgMenu(m, el); });
  let timer = null, x0 = 0, y0 = 0;
  const stop = () => { clearTimeout(timer); timer = null; };
  el.addEventListener('touchstart', (e) => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; stop(); timer = setTimeout(() => { timer = null; navigator.vibrate?.(8); msgMenu(m, el); }, 450); }, { passive: true });
  el.addEventListener('touchmove', (e) => { const t = e.touches[0]; if (Math.abs(t.clientX - x0) > 8 || Math.abs(t.clientY - y0) > 8) stop(); }, { passive: true });
  el.addEventListener('touchend', stop); el.addEventListener('touchcancel', stop);
}

/** When 2 or more staff have replied in a conversation: show the sender name on each message group (internal only, customers do not see it). */
function multiStaff() {
  if (S.staffKey !== S.msgs || S.staffN !== S.msgs.length) { S.staffKey = S.msgs; S.staffN = S.msgs.length; S.staffMulti = new Set(S.msgs.filter((x) => x.direction === 'out' && x.user_id).map((x) => x.user_id)).size > 1; }
  return S.staffMulti;
}
function msgNode(m, prev, next) {
  if (m.direction === 'system') return h('div', { class: 'sys' }, m.text);
  const cls = m.direction === 'in' ? 'in' : 'out';
  const same = (a, b) => a && b && a.direction === b.direction && a.user_id === b.user_id
    && Math.abs(a.created_at - b.created_at) < 120000 && new Date(a.created_at).toDateString() === new Date(b.created_at).toDateString();
  const groupedWithPrev = same(prev, m), groupedWithNext = same(m, next);
  const recalled = !!m.recalled_at;
  const hasText = !!m.text;
  const onlyImages = m.attachments?.length && !hasText && !m.reply && m.attachments.every((a) => a.image);
  const node = h('div', { class: `bubble-wrap ${cls}${groupedWithPrev ? ' g' : ''}`, 'data-id': m.id },
    h('div', { class: 'row-act' },
      h('div', { class: 'bubble' + (onlyImages ? ' media' : '') + (recalled ? ' recalled' : '') },
        m.reply && h('div', { class: 'quote', onclick: () => jumpTo(m.reply.id) },
          h('b', {}, m.reply.direction === 'in' ? byId(S.active)?.customer_name || tr('Khách') : (m.reply.user_name || tr('Nhân viên'))),
          h('span', {}, m.reply.text || '…')),
        m.attachments?.length ? h('div', { class: 'atts' }, ...attNodes(m.attachments)) : null,
        recalled && h('div', { class: 'txt' }, tr('Tin nhắn đã được thu hồi')),
        hasText && h('div', { class: 'txt' }, ...(S.hl ? hl(m.text, S.hl) : typeof linkNodes === 'function' ? linkNodes(m.text) : [m.text]))),
      !recalled && m.id > 0 && h('div', { class: 'acts' },
        h('button', { class: 'act', title: tr('Trả lời'), html: svg('reply'), onclick: () => setReply(m) }),
        hasText && h('button', { class: 'act', title: tr('Chuyển tiếp'), html: svg('forward'), onclick: (e) => forwardMenu(m, e.currentTarget) }),
        h('button', { class: 'act', title: tr('Khác'), html: svg('ellipsis'), onclick: (e) => { e.stopPropagation(); msgMenu(m, e.currentTarget); } }))),
    !groupedWithNext && h('div', { class: 'tm' + (m.status === 'failed' ? ' fail' : '') },
      h('span', { class: 'pillt' }, m.status === 'failed' ? tr(`{v1} · Gửi lỗi`, { v1: fmtClock(m.created_at) }) : fmtClock(m.created_at) + (m.edited_at && m.direction === 'out' ? tr(' · Đã sửa') : '')),
      null,
      m.direction === 'out' && m.user_name ? h('span', { class: 'pillt by' }, tr('Được gửi bởi '), h('b', {}, m.user_name)) : null));
  const bub = node.querySelector('.bubble');
  if (bub && m.id > 0 && !recalled) bindMsgMenu(bub, m);
  if (bub && hasText && !recalled && typeof bubblePreview === 'function') bubblePreview(bub, m.text);
  if (recalled) node.querySelector('.act')?.remove();
  const rc = {}; Object.values(m.reactions || {}).forEach((e) => { rc[e] = (rc[e] || 0) + 1; });
  const reactBtn = (cls) => h('button', { type: 'button', class: 'reactbtn ' + cls, title: tr('Thả cảm xúc'), html: svg('thumbs-up'), onclick: (e) => reactPill(m, e.currentTarget) });
  if (!recalled && m.id > 0) {
    if (Object.keys(rc).length) {
      const mineR = m.reactions?.[S.me.id];
      node.querySelector('.row-act')?.after(h('div', { class: 'reacts' }, ...Object.entries(rc).map(([e, n]) => h('button', { type: 'button', class: 'react' + (mineR === e ? ' on' : ''), title: tr('Bấm để thả/bỏ cảm xúc'), onclick: () => react(m, e) }, e, n > 1 ? String(n) : '')), reactBtn('inline')));
    } else bub?.append(reactBtn('hover'));
  }
  if (m.direction === 'in' && !groupedWithPrev) {
    const cv = byId(S.active);
    if (cv) node.append(h('div', { class: `avatar sm mav c${cv.avatar_color % 8}` }, initials(cv.customer_name)));
  }
  if (m.direction === 'in') node.classList.add('hasav');
  return node;
}

function jumpTo(id) {
  const el = document.querySelector(`.bubble-wrap[data-id="${id}"]`);
  if (!el) return toast(tr('Tin nhắn gốc nằm ở phần cũ hơn, hãy bấm "Xem tin nhắn cũ hơn"'));
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1400);
}

/* Thin lines at the top/bottom appear only while messages are scrolled out of view there */
/** "Jump to latest" button: shown only when scrolled far up, with the number of new customer messages meanwhile. */
function jumpBtn() {
  if (!S.jb) S.jb = h('button', { type: 'button', class: 'tolatest', title: tr('Xuống tin mới nhất'), hidden: true,
    onclick: () => { const b = document.getElementById('msgs'); S.newBelow = 0; b.scrollTo({ top: b.scrollHeight, behavior: 'smooth' }); } }, icon('chevron-down'), h('span', { class: 'nb' }));
  return S.jb;
}
function edgeLines(box) {
  const jb = S.jb;
  if (jb) {
    const far = box.scrollHeight - box.scrollTop - box.clientHeight > 240;
    if (!far) S.newBelow = 0;
    jb.hidden = !far;
    const nb = jb.querySelector('.nb'); nb.textContent = S.newBelow > 0 ? (S.newBelow > 99 ? '99+' : String(S.newBelow)) : ''; nb.hidden = !S.newBelow;
  }
  const chat = box.closest('.chat-main');
  if (!chat) return;
  chat.classList.toggle('cut-top', box.scrollTop > 2);
  chat.classList.toggle('cut-bottom', box.scrollHeight - box.scrollTop - box.clientHeight > 2);
}

/** Build the DOM nodes for shown[from..to] (including day separators and collapsed system lines). */
function buildRange(shown, from, to) {
  const frag = document.createDocumentFragment();
  let lastDay = '';
  for (let i = from; i <= to; i++) {
    const m = shown[i];
    const day = new Date(m.created_at).toDateString();
    if (day !== lastDay) { frag.append(h('div', { class: 'day' }, fmtDay(m.created_at))); lastDay = day; }
    if (m.direction === 'system') {
      let j = i; while (j + 1 <= to && shown[j + 1].direction === 'system') j++;
      const run = shown.slice(i, j + 1);
      if (run.length >= 3) {
        const key = run[0].id, open = S.sysOpen.has(key);
        const toggle = () => { open ? S.sysOpen.delete(key) : S.sysOpen.add(key); renderMessages(false); };
        if (open) { frag.append(...run.map((x) => h('div', { class: 'sys' }, x.text)), h('button', { type: 'button', class: 'sys sysbtn', onclick: toggle }, tr('Thu gọn'), icon('chevron-up'))); }
        else frag.append(h('button', { type: 'button', class: 'sys sysbtn', onclick: toggle }, tr(`{v1} · +{v2} hoạt động`, { v1: run[run.length - 1].text, v2: run.length - 1 }), icon('chevron-down')));
        i = j; continue;
      }
    }
    frag.append(msgNode(m, shown[i - 1], shown[i + 1]));
  }
  return frag;
}
const visibleMsgs = () => S.msgs.filter((x) => x.direction !== 'note');

/** Button/marker at the top of the list: shown while older messages exist; an observer loads them when it scrolls into view. */
function olderChip() {
  const chip = h('button', { class: 'chip olderchip', type: 'button', onclick: loadOlder }, tr('Xem tin nhắn cũ hơn'));
  const box = document.getElementById('msgs');
  if (S.ioBox !== box) { S.io?.disconnect(); S.ioBox = box; S.io = new IntersectionObserver((ents) => { if (ents.some((x) => x.isIntersecting)) scheduleOlder(); }, { root: box, rootMargin: '160px 0px 0px 0px' }); }
  S.io.disconnect(); S.io.observe(chip);
  return chip;
}
/** At least 400ms between two automatic loads so fast scrolling does not pile up requests. */
function scheduleOlder() {
  if (S.olderTimer || S.noMore || S.loadingOld) return;
  S.olderTimer = setTimeout(() => {
    S.olderTimer = 0;
    const chip = document.querySelector('#msgs .olderchip');
    if (chip && S.view === 'chats' && !S.noMore) loadOlder();
  }, Math.max(0, 400 - (Date.now() - (S.lastOlder || 0))));
}

function renderMessages(scroll) {
  const box = document.getElementById('msgs');
  if (!box) return;
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  const shown = visibleMsgs();
  S.lastOutId = [...shown].reverse().find((x) => x.direction === 'out')?.id;
  const frag = document.createDocumentFragment();
  if (!S.noMore && S.msgs.length) frag.append(olderChip());
  else S.io?.disconnect();
  if (shown.length) frag.append(buildRange(shown, 0, shown.length - 1));
  frag.append(jumpBtn());
  box.replaceChildren(frag);
  if (scroll && (nearBottom || S.msgs.length <= 60)) box.scrollTop = box.scrollHeight;
  edgeLines(box);
}

/** Prepend older messages WITHOUT rebuilding the list: drop only the head (up to the first normal message, since grouping/day separators may change) then build the new chunk + the dropped part. */
function prependOlder(older) {
  const box = document.getElementById('msgs');
  const oldShown = visibleMsgs();
  S.msgs = [...older, ...S.msgs];
  const all = visibleMsgs();
  const added = all.length - oldShown.length;
  let k = oldShown.findIndex((x) => x.direction !== 'system');
  if (k < 0) k = oldShown.length - 1;
  const to = added + k;
  const prevTop = box.scrollTop, prevH = box.scrollHeight;
  let removedBubble = false;
  while (box.firstChild && box.firstChild !== S.jb && !removedBubble) {
    removedBubble = box.firstChild.classList?.contains('bubble-wrap');
    box.firstChild.remove();
  }
  const frag = document.createDocumentFragment();
  if (!S.noMore) frag.append(olderChip()); else S.io?.disconnect();
  if (to >= 0) frag.append(buildRange(all, 0, to));
  box.insertBefore(frag, box.firstChild);
  // Browsers with scroll anchoring (Chrome/Firefox) keep the reading position; where it is missing (Safari) compensate by hand.
  if (Math.abs(box.scrollTop - prevTop) < 2) box.scrollTop = prevTop + (box.scrollHeight - prevH);
  edgeLines(box);
}
async function loadOlder() {
  if (!S.msgs.length || S.loadingOld) return;
  S.loadingOld = true; S.lastOlder = Date.now();
  const conv = S.active;
  try {
    const r = await api(`/conversations/${conv}/messages?before=${S.msgs[0].id}`);
    if (conv !== S.active) return;
    S.noMore = r.messages.length < 60;
    prependOlder(r.messages);
  } catch (e) { fail(e); } finally { S.loadingOld = false; S.lastOlder = Date.now(); }
}

/* ----- Quoted replies ----- */

function setReply(m) {
  S.replyTo = m; renderReplyBar();
  document.getElementById('ta')?.focus();
}

function renderReplyBar() {
  const bar = document.getElementById('replybar');
  if (!bar) return;
  if (S.editing) {
    bar.replaceChildren(h('div', { class: 'replybar' }, icon('pencil'), h('div', { class: 'grow' }, h('b', {}, tr('Đang sửa tin nhắn')), h('span', {}, S.editing.text)),
      h('button', { class: 'icon-btn', title: tr('Hủy sửa'), html: svg('x'), onclick: () => { S.editing = null; const t = document.getElementById('ta'); t.value = ''; autosize(t); renderReplyBar(); updateSend(); } })));
    return;
  }
  const m = S.replyTo;
  if (!m) { bar.replaceChildren(); return; }
  const who = m.direction === 'in' ? byId(S.active)?.customer_name || tr('Khách') : (m.user_name || tr('Nhân viên'));
  bar.replaceChildren(h('div', { class: 'replybar' },
    icon('reply'), h('div', { class: 'grow' }, h('b', {}, tr(`Trả lời {who}`, { who })), h('span', {}, m.text || (m.attachments?.length ? tr('[Ảnh/Tệp]') : ''))),
    h('button', { class: 'icon-btn', title: tr('Hủy'), html: svg('x'), onclick: () => { S.replyTo = null; renderReplyBar(); } })));
}

/* ----- Attachments ----- */

async function addFile(file) {
  if (file.size > 10 * 1024 * 1024) return toast(tr(`"{name}" lớn hơn 10 MB`, { name: file.name }), true);
  if (S.pending.length >= 5) return toast(tr('Mỗi tin nhắn tối đa 5 tệp'), true);
  const item = { name: file.name, uploading: true };
  S.pending.push(item);
  renderPending();
  try {
    const res = await fetch('/api/upload', { method: 'POST', credentials: 'same-origin',
      headers: { 'X-Filename': encodeURIComponent(file.name || 'anh.png'), 'Content-Type': 'application/octet-stream' }, body: file });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ? tr(data.error, data.params) : tr(`Lỗi {status}`, { status: res.status }));
    Object.assign(item, data.file, { uploading: false });
  } catch (e) {
    S.pending = S.pending.filter((p) => p !== item);
    fail(e);
  }
  renderPending();
}

function renderPending() {
  const box = document.getElementById('pending');
  if (!box) return;
  box.replaceChildren(...S.pending.map((p) => h('div', { class: 'pend' + (p.uploading ? ' up' : '') },
    p.image ? h('img', { src: p.url, alt: '' }) : icon('file'),
    h('span', { class: 'pn' }, p.uploading ? tr('Đang tải…') : p.name),
    h('button', { title: tr('Bỏ tệp'), onclick: () => { S.pending = S.pending.filter((x) => x !== p); renderPending(); }, html: svg('x') }))));
  updateSend();
}

let sending = false;
/** After sending, always scroll to the newest message (even if reading older ones). */
function toBottom() {
  const box = document.getElementById('msgs'); if (!box) return;
  S.newBelow = 0; box.scrollTop = box.scrollHeight;
  requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; edgeLines(box); }); // after images / link previews have rendered
}
/* Send queue: when the network drops or the server fails, the message is kept in the browser and resent in order.
   Each message has a client_id so a resend never creates a duplicate. */
const outKey = () => `omnichat_outbox_${S.me.id}`;
const outbox = () => { try { return JSON.parse(localStorage.getItem(outKey())) || []; } catch { return []; } };
const saveOutbox = (list) => { try { localStorage.setItem(outKey(), JSON.stringify(list)); } catch { /* ignore */ } renderOutbox(); };
const dropOut = (cid) => saveOutbox(outbox().filter((x) => x.cid !== cid));
const canRetry = (e) => !e.status || e.status === 401 || e.status === 429 || e.status >= 500;
let flushing = false;
async function deliver(u) {
  const r = await api(`/conversations/${u.conv}/messages`, { method: 'POST', body: { text: u.text, attachments: u.ids, reply_to: u.replyTo, client_id: u.cid } });
  if (S.active === u.conv) {
    if (!S.msgs.some((m) => m.id === r.message.id)) S.msgs.push(r.message);
    renderMessages(true); toBottom();
  }
  if (r.error) toast(tr('Không gửi được tới khách: {error}', { error: tr(r.error) }), true);
}
async function flushOutbox() {
  if (flushing || !S.me) return;
  flushing = true;
  try {
    for (let u = outbox()[0]; u; u = outbox()[0]) {
      try { await deliver(u); } catch (e) {
        if (canRetry(e)) { saveOutbox(outbox().map((x) => (x.cid === u.cid ? { ...x, waiting: true } : x))); break; }
        toast(tr('Không gửi được "{text}": {error}', { text: u.text.slice(0, 40), error: e.message }), true);
        const ta = document.getElementById('ta');
        if (S.active === u.conv && ta && !ta.value) { ta.value = u.text; autosize(ta); updateSend(); }
      }
      dropOut(u.cid);
    }
  } finally { flushing = false; }
}
function renderOutbox() {
  const box = document.getElementById('outbar');
  if (!box) return;
  const queue = outbox();
  box.replaceChildren(...(queue[0]?.waiting ? queue : []).filter((u) => u.conv === S.active).map((u) => h('div', { class: 'pend out-wait' }, icon('clock'),
    h('span', { class: 'pn' }, tr('Chờ mạng: {text}', { text: u.text || tr('[Ảnh/Tệp]') })),
    h('button', { title: tr('Bỏ tin này'), 'aria-label': tr('Bỏ tin này'), onclick: () => dropOut(u.cid), html: svg('x') }))));
}
async function postOut(u) {
  saveOutbox([...outbox(), u]);
  await flushOutbox();
}
window.addEventListener('online', () => flushOutbox());
setInterval(() => { if (S.me && outbox().length) flushOutbox(); }, 15000);

/* Voice messages: tap to record, tap again to stop; the recording goes to the attachment tray and is sent only when Send is pressed. */
let voice = null, voiceAsking = false;
function markVoice() {
  const b = document.getElementById('voicebtn');
  if (!b) return;
  b.classList.toggle('recording', !!voice); b.innerHTML = svg(voice ? 'square' : 'mic');
  b.title = voice ? tr('Dừng ghi âm') : tr('Ghi âm tin thoại');
}
function stopVoice(discard = false) {
  if (!voice) return;
  if (discard) voice.discard = true;
  voice.rec.stop();
}
async function toggleVoice() {
  if (voice) return stopVoice();
  if (voiceAsking) return;
  const type = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => window.MediaRecorder?.isTypeSupported(t));
  if (!type || !navigator.mediaDevices) return toast(tr('Thiết bị này không ghi âm được (cần HTTPS và quyền dùng micro)'), true);
  let stream;
  const conv = S.active;
  voiceAsking = true;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast(tr('Chưa được phép dùng micro'), true); } finally { voiceAsking = false; }
  if (S.active !== conv || S.view !== 'chats' || !S.me) return stream.getTracks().forEach((t) => t.stop()); // left while waiting for permission
  const rec = new MediaRecorder(stream, { mimeType: type }), chunks = [];
  const mine = (voice = { rec, discard: false });
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    clearTimeout(limit); voice = null; markVoice();
    if (mine.discard || S.active !== conv) return;
    const ext = type === 'audio/mp4' ? 'm4a' : type.split('/')[1];
    addFile(new File(chunks, `${tr('tin-thoai')}.${ext}`, { type }));
  };
  const limit = setTimeout(() => stopVoice(), 180e3);
  rec.start(); markVoice();
}
function send() {
  const ta = document.getElementById('ta');
  const text = ta.value.trim();
  const ready = S.pending.filter((p) => p.id && !p.uploading);
  if ((!text && !ready.length) || !S.active || S.pending.some((p) => p.uploading)) return;
  if (S.editing) { saveEdit(ta, text); return; }
  const u = { cid: Date.now().toString(36) + Math.random().toString(36).slice(2, 10), conv: S.active, text, ids: ready.map((p) => p.id), replyTo: S.replyTo?.id };
  ta.value = ''; autosize(ta); S.pending = []; S.replyTo = null;
  renderPending(); renderReplyBar(); updateSend(); ta.focus();
  toBottom();
  postOut(u);
}

/* ----- Templates and emoji ----- */

function closePops() {
  TPL.mode = null;
  document.getElementById('tplpop')?.setAttribute('hidden', '');
  document.getElementById('emojipop')?.setAttribute('hidden', '');
}

function insertText(t) {
  const ta = document.getElementById('ta');
  const s = ta.selectionStart ?? ta.value.length, e = ta.selectionEnd ?? ta.value.length;
  ta.value = ta.value.slice(0, s) + t + ta.value.slice(e);
  ta.selectionStart = ta.selectionEnd = s + t.length;
  autosize(ta); updateSend(); ta.focus();
}

/* Type "/" at the start of the composer to pick a template quickly (arrows + Enter/Tab, or tap). */
const TPL = { mode: null, list: [], sel: 0 };

function pickTemplate(t) {
  closePops();
  const ta = document.getElementById('ta');
  ta.value = typeof fillTpl === 'function' ? fillTpl(t.text, byId(S.active)) : t.text; autosize(ta); updateSend(); ta.focus();
}

function showTplMenu(list, mode) {
  const pop = document.getElementById('tplpop');
  TPL.list = list; TPL.mode = mode; TPL.sel = Math.min(TPL.sel, Math.max(list.length - 1, 0));
  pop.replaceChildren(...list.map((t, i) => h('button', { class: i === TPL.sel ? 'on' : '', onmousedown: (e) => e.preventDefault(), onclick: () => pickTemplate(t) },
    h('b', {}, t.shortcut ? h('span', { class: 'sc' }, '/' + t.shortcut) : null, t.title), h('span', {}, t.text))));
  pop.hidden = !list.length;
  pop.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}

function slashCheck() {
  const ta = document.getElementById('ta');
  const m = ta && /^\/(\S*)$/.exec(ta.value);
  if (!m) { if (TPL.mode === 'slash') closePops(); return; }
  const q = norm(m[1]);
  const scored = S.templates.map((t) => ({ t, s: norm(t.shortcut).startsWith(q) ? 0 : norm(t.shortcut + ' ' + t.title).includes(q) ? 1 : 9 }))
    .filter((x) => x.s < 9).sort((a, b) => a.s - b.s).map((x) => x.t);
  if (TPL.mode !== 'slash') TPL.sel = 0;
  showTplMenu(scored, 'slash');
}

function slashKey(e) {
  const pop = document.getElementById('tplpop');
  if (TPL.mode !== 'slash' || !pop || pop.hidden || e.isComposing) return false;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    TPL.sel = (TPL.sel + (e.key === 'ArrowDown' ? 1 : TPL.list.length - 1)) % TPL.list.length;
    showTplMenu(TPL.list, 'slash'); return true;
  }
  if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickTemplate(TPL.list[TPL.sel]); return true; }
  if (e.key === 'Escape') { e.preventDefault(); closePops(); return true; }
  return false;
}

function toggleTemplates() {
  const pop = document.getElementById('tplpop');
  const wasHidden = pop.hidden;
  closePops();
  if (!wasHidden) return;
  if (!S.templates.length) { toast(tr('Chưa có tin nhắn mẫu. Thêm trong Cài đặt.')); return; }
  TPL.sel = -1;
  showTplMenu(S.templates, 'button');
}

const EMOJIS = '😀 😁 😂 🤣 😊 😍 🥰 😘 😉 😎 🤗 🤔 😅 😭 😢 😡 😴 🙄 😇 🥳 👍 👎 👏 🙏 💪 🤝 👌 ✌️ 🙌 👋 ❤️ 💙 💛 💚 💔 🔥 ✨ 🎉 🎁 ⭐ ✅ ❌ ⚠️ 📞 📍 💰 🕒 🏝️ ⛵ ✈️ 🚗 🏨 🍜 ☀️ 🌊'.split(' ');

function toggleEmoji() {
  const pop = document.getElementById('emojipop');
  const wasHidden = pop.hidden;
  closePops();
  if (!wasHidden) return;
  pop.replaceChildren(...EMOJIS.map((em) => h('button', { onclick: () => insertText(em) }, em)));
  pop.hidden = false;
}

document.addEventListener('click', (e) => {
  if (!e.target.closest?.('.compose-row')) closePops();
});

/* ---------- Customer info ---------- */

const NOTES_PREVIEW = 3;

function noteRow(m) {
  const mine = m.user_id === S.me.id || S.me.role !== 'agent';
  const meta = `${m.user_name || tr('Nhân viên')} · ${fmtDay(m.created_at)} ${fmtClock(m.created_at)}${m.edited_at ? tr(' · đã sửa') : ''}`;
  if (S.editNote === m.id) {
    const ta = h('textarea', { autocomplete: 'off', name: `note${m.id}_text`, rows: 3, value: m.text, maxLength: 2000 });
    const save = async () => {
      try {
        const r = await api(`/messages/${m.id}`, { method: 'PATCH', body: { text: ta.value } });
        S.msgs = S.msgs.map((x) => (x.id === m.id ? r.message : x)); S.editNote = null; renderInfo(); toast(tr('Đã lưu ghi chú'));
      } catch (x) { fail(x); }
    };
    return h('div', { class: 'srow notesrow' }, h('span', { class: 'sico' }, icon('sticky-note')),
      h('div', { class: 'grow stack' }, ta, h('div', { class: 'btn-row' },
        h('button', { class: 'btn', onclick: save }, tr('Lưu')),
        h('button', { class: 'btn ghost', onclick: () => { S.editNote = null; renderInfo(); } }, tr('Hủy')))));
  }
  return h('div', { class: 'srow notesrow' }, h('span', { class: 'sico' }, icon('sticky-note')),
    h('div', { class: 'grow' }, h('div', { class: 'st nt' }, m.text), h('div', { class: 'ss' }, meta)),
    mine ? h('div', { class: 'row-tools' }, moreMenu(tr('Tùy chọn ghi chú'), [
      { label: tr('Sửa ghi chú'), icon: 'pencil', run: () => { S.editNote = m.id; renderInfo(); } },
      { label: tr('Xóa ghi chú'), icon: 'trash-2', danger: true, run: async () => {
        if (!confirm(tr('Xóa ghi chú này?'))) return;
        try { await api(`/messages/${m.id}`, { method: 'DELETE' }); S.msgs = S.msgs.filter((x) => x.id !== m.id); renderInfo(); toast(tr('Đã xóa ghi chú')); } catch (x) { fail(x); }
      } }])) : null);
}

function notesSection(c) {
  const notes = S.msgs.filter((m) => m.direction === 'note').reverse();
  const ta = h('textarea', { autocomplete: 'off', id: 'note-new', name: 'internal_note', rows: 2, placeholder: tr('Ghi chú chỉ nhân viên thấy (khách không thấy)…') });
  const add = async () => {
    const text = ta.value.trim(); if (!text) return;
    try {
      const r = await api(`/conversations/${c.id}/messages`, { method: 'POST', body: { text, note: true } });
      if (!S.msgs.some((m) => m.id === r.message.id)) S.msgs.push(r.message);
      renderInfo(); toast(tr('Đã thêm ghi chú'));
    } catch (x) { fail(x); }
  };
  return section(tr(`Ghi chú nội bộ ({length})`, { length: notes.length }),
    ...(S.notesAll ? notes : notes.slice(0, NOTES_PREVIEW)).map((m) => noteRow(m)),
    notes.length > NOTES_PREVIEW ? h('button', { class: 'srow link more', onclick: () => { S.notesAll = !S.notesAll; renderInfo(); } },
      h('div', { class: 'grow st' }, S.notesAll ? tr('Thu gọn') : tr(`Xem tất cả {length} ghi chú`, { length: notes.length })), icon(S.notesAll ? 'chevron-down' : 'chevron-right', 'chev' + (S.notesAll ? ' up' : ''))) : null,
    h('div', { class: 'fold-body stack pad' }, ta, h('div', { class: 'btn-row' }, h('button', { class: 'btn ghost', onclick: add }, icon('plus'), tr('Thêm ghi chú')))));
}

function renderInfo() {
  const box = document.getElementById('info');
  const c = byId(S.active);
  if (!box || box.hidden || !c) return;
  const name = h('input', { autocomplete: 'off', id: 'cu-name', name: 'customer_name', value: c.customer_name });
  const phone = h('input', { autocomplete: 'off', id: 'cu-phone', name: 'phone', value: c.phone, type: 'tel' });
  const email = h('input', { autocomplete: 'off', id: 'cu-email', name: 'email', value: c.email || '', type: 'email' });
  const note = h('textarea', { autocomplete: 'off', id: 'cu-note', name: 'note', rows: 3, value: c.note });
  const assignee = dropdown({ id: 'cu-assignee', name: 'assignee', value: c.assignee_id ?? '',
    options: [['', tr('— Chưa giao —')], ...S.users.filter((u) => u.active !== false).map((u) => [String(u.id), `${u.name}${u.id === S.me.id ? tr(' (tôi)') : ''}`])],
    onchange: async (e) => {
      try {
        const v = e.target.value;
        const r = await api(`/conversations/${c.id}/assign`, { method: 'POST', body: { user_id: v ? Number(v) : null } });
        mergeConv(r.conversation); renderList(); renderHead(); toast(tr('Đã cập nhật người phụ trách'));
      } catch (x) { fail(x); renderInfo(); }
    } });
  const tagInput = h('input', { autocomplete: 'off', id: 'cu-tag', name: 'tag', placeholder: tr('Thêm nhãn rồi nhấn Enter'),
    onkeydown: async (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const v = tagInput.value.trim(); if (!v) return;
      await saveTags([...c.tags, v]);
    } });
  const saveTags = async (tags) => {
    try { mergeConv((await api(`/conversations/${c.id}`, { method: 'PATCH', body: { tags } })).conversation); renderInfo(); renderList(); } catch (x) { fail(x); }
  };
  // The first screen lists the groups; tapping one opens its detail (S.infoSub).
  const sub = S.infoSub || null;
  const titles = { profile: tr('Thông tin khách'), sort: tr('Phân loại'), trip: tr('Giai đoạn & chuyến đi'), booking: 'Booking', rem: tr('Nhắc việc'), notes: tr('Ghi chú nội bộ') };
  const closeBtn = navBar(sub ? titles[sub] : tr('Thông tin khách'), () => {
    if (S.infoSub) { if (history.state?.sub) return history.back(); S.infoSub = null; renderInfo(); return; }
    if (S.fromContact === c.id && !history.state?.chat) return history.back(); // came from contacts: go back to contacts
    S.infoOpen = false; box.hidden = true;
  });
  const group = (key, node) => { node.dataset.g = key; node.hidden = key !== (sub || 'root'); return node; };
  const entry = (key, ico, summary) => h('button', { type: 'button', class: 'srow link', onclick: () => {
    if (matchMedia('(max-width: 860px)').matches) history.pushState({ ...history.state, nav: 1, sub: 1 }, '', location.pathname);
    S.infoSub = key; renderInfo(); box.scrollTop = 0; } },
    h('span', { class: 'sico' }, icon(ico)), h('div', { class: 'grow' }, h('div', { class: 'st' }, titles[key]), h('div', { class: 'ss', 'data-sum': key }, summary)), icon('chevron-right', 'chev'));
  const noteCount = S.msgs.filter((m) => m.direction === 'note').length;
  const menu = section(null,
    entry('profile', 'user', [c.phone, c.email].filter(Boolean).join(' · ') || tr('Chưa có số điện thoại')),
    entry('sort', 'funnel', [c.assignee_name || tr('Chưa giao'), ...c.tags].join(' · ')),
    entry('trip', 'globe', [stageName(c.stage || 'new'), (c.fields || {}).destination].filter(Boolean).join(' · ')),
    entry('booking', 'file-text', '…'),
    entry('rem', 'alarm-clock', '…'),
    entry('notes', 'sticky-note', tr(`{n} ghi chú`, { n: noteCount })));
  const tagsField = h('div', { class: 'field' }, h('span', {}, tr('Nhãn')),
    c.tags.length ? h('div', { class: 'tags' }, ...c.tags.map((t) => h('span', { class: 'tag' }, t,
      h('button', { title: tr('Xóa nhãn'), onclick: (ev) => { ev.preventDefault(); saveTags(c.tags.filter((x) => x !== t)); } }, '×')))) : null,
    tagInput);
  const closed = c.status === 'closed';
  const isec = (title, ...kids) => h('div', { class: 'sgroup' }, h('h2', { class: 'stitle' }, title), h('div', { class: 'isec stack' }, ...kids));
  box.classList.toggle('detail', !!sub);
  box.replaceChildren(
    closeBtn,
    group('root', h('div', { class: 'profile' }, avatar(c), h('div', { class: 'pname' }, c.customer_name),
      h('div', { class: 'ss' }, CH_NAME[c.channel_type] || '', ' · ', c.channel_name),
      h('span', { class: 'pill ' + (closed ? 'off' : 'agent') }, closed ? tr('Đã đóng') : tr('Đang mở')))),
    group('root', menu),
    group('profile', isec(tr('Thông tin khách'),
      h('label', { class: 'field' }, h('span', {}, tr('Tên khách')), name),
      h('label', { class: 'field' }, h('span', {}, tr('Số điện thoại')), phone),
      ...(c.phone_self ? [h('p', { class: 'note' }, tr('Số này do khách tự nhập trên website, chưa xác minh.')),
        h('button', { type: 'button', class: 'btn ghost full', onclick: async () => {
          try { mergeConv((await api(`/customers/${c.customer_id}`, { method: 'PATCH', body: { name: c.customer_name, phone: c.phone, note: c.note, phone_verified: true } })).conversation); renderInfo(); } catch (x) { fail(x); }
        } }, icon('check'), tr('Xác nhận số đúng'))] : []),
      h('label', { class: 'field' }, h('span', {}, 'Email'), email),
      h('label', { class: 'field' }, h('span', {}, tr('Ghi chú về khách')), note),
      h('button', { class: 'btn full', onclick: async () => {
        if (!email.value.includes('•') && !email.reportValidity()) return;
        try { mergeConv((await api(`/customers/${c.customer_id}`, { method: 'PATCH', body: { name: name.value, phone: phone.value, email: email.value, note: note.value } })).conversation); renderList(); renderHead(); renderInfo(); toast(tr('Đã lưu')); } catch (x) { fail(x); }
      } }, icon('check'), tr('Lưu thông tin')))),
    group('sort', isec(tr('Phân loại'),
      h('label', { class: 'field' }, h('span', {}, tr('Người phụ trách')), assignee),
      tagsField)),
    group('notes', notesSection(c)),
    group('root', h('div', { class: 'stack info-actions' },
      S.fromContact === c.id ? h('button', { type: 'button', class: 'btn full', onclick: viewChat }, icon('message-circle'), tr('Xem hội thoại')) : null,
      h('button', { class: 'btn ghost full', onclick: async () => {
      try { mergeConv((await api(`/conversations/${c.id}`, { method: 'PATCH', body: { status: closed ? 'open' : 'closed' } })).conversation); renderList(); renderHead(); renderInfo(); } catch (x) { fail(x); }
    } }, icon(closed ? 'rotate-ccw' : 'check'), closed ? tr('Mở lại hội thoại') : tr('Đóng hội thoại')))));
  if (typeof infoExtras === 'function') infoExtras(box, c);
}

/* ---------- Contacts ---------- */

/** Tap a customer in contacts: open the conversation with the customer info panel. */
function openContact(k) {
  S.view = 'chats'; S.active = null; S.filter = 'all'; S.q = ''; S.infoOpen = true;
  S.peek = k.snoozed ? k.id : null; // a snoozed customer must still be openable
  S.fromContact = k.id;
  render();
  history.replaceState(history.state, '', `/chat/${k.id}`);
  loadConvs().catch(() => {}).then(() => openConv(k.id)); // reload the list with the filter just reset
}

/** From customer info (opened via contacts) to the chat: add a history step so Back returns to the info page. */
function viewChat() {
  history.pushState({ nav: 1, chat: 1 }, '', location.pathname);
  S.infoOpen = false;
  document.getElementById('info').hidden = true;
}

async function renderContacts() {
  const body = h('div', { class: 'contacts' });
  let timer = null, seq = 0;
  const load = async (q) => {
    const mine = ++seq;
    let list;
    try { list = (await api('/contacts?q=' + encodeURIComponent(q))).contacts; } catch (e) { return fail(e); }
    if (mine !== seq) return;
    list.sort((a, b) => a.customer_name.localeCompare(b.customer_name, 'vi'));
    const groups = new Map(); // by first letter, diacritics removed
    for (const k of list) {
      const letter = norm(k.customer_name).trim().charAt(0).toUpperCase();
      const key = /[A-Z]/.test(letter) ? letter : '#';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(k);
    }
    if (!list.length) return body.replaceChildren(h('p', { class: 'note' }, q ? tr('Không tìm thấy kết quả') : tr('Chưa có khách nào')));
    body.replaceChildren(h('div', { class: 'muted small' }, tr(`{n} khách`, { n: list.length })),
      ...[...groups].sort(([a], [b]) => a.localeCompare(b)).map(([letter, items]) => section(letter, ...items.map((k) =>
        h('button', { type: 'button', class: 'srow link', onclick: () => openContact(k) }, avatar(k, true),
          h('div', { class: 'grow' }, h('div', { class: 'st' }, k.customer_name),
            h('div', { class: 'ss' }, [k.phone || k.email || tr('Chưa có số điện thoại'), stageName(k.stage || 'new'), k.channel_name].join(' · '))),
          icon('chevron-right', 'chev'))))));
  };
  const input = h('input', { autocomplete: 'off', id: 'contact-search', name: 'contact_search', type: 'search', placeholder: tr('Tìm tên, số điện thoại…'),
    oninput: (e) => { clearTimeout(timer); timer = setTimeout(() => load(e.target.value.trim()), 250); } });
  pageShell(tr('Danh bạ'), body);

  // Top bar: title + search button; pressing it turns the whole bar into a search box, the arrow closes it and clears the query.
  const bar = document.querySelector('#main .navbar');
  const title = [...bar.childNodes];
  const findBtn = h('button', { type: 'button', class: 'icon-btn', title: tr('Tìm khách'), 'aria-label': tr('Tìm khách'), html: svg('search'), onclick: () => openSearch() });
  const closeSearch = () => {
    clearTimeout(timer); input.value = '';
    bar.classList.remove('searching'); bar.replaceChildren(...title, findBtn); load('');
  };
  const openSearch = () => {
    bar.classList.add('searching');
    bar.replaceChildren(h('button', { type: 'button', class: 'navback', title: tr('Đóng tìm kiếm'), 'aria-label': tr('Đóng tìm kiếm'), onclick: closeSearch }, icon('chevron-left')),
      h('div', { class: 'search' }, icon('search'), input));
    input.focus();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSearch(); });
  bar.classList.add('has-act'); bar.append(findBtn);
  await load('');
}

/* ---------- Dashboard ---------- */

function fmtDuration(ms) {
  if (ms == null) return '—';
  const m = Math.round(ms / 60000);
  if (m < 1) return tr('dưới 1 phút');
  if (m < 60) return tr(`{m} phút`, { m });
  const hh = Math.floor(m / 60), mm = m % 60;
  const days = Math.floor(hh / 24), rest = hh % 24;
  if (days) return rest ? tr(`{n} ngày {hh} giờ`, { n: days, hh: rest }) : tr(`{n} ngày`, { n: days });
  return mm ? tr(`{hh} giờ {mm} phút`, { hh, mm }) : tr(`{hh} giờ`, { hh });
}

function niceMax(v) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 5, 10].map((k) => k * p).find((x) => x >= v);
}

const WEEKDAY = LANG === 'en' ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] : ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

async function renderDash() {
  let st;
  try { st = S.stats = await api('/stats'); } catch (e) { return fail(e); }
  if (S.view !== 'dash') return;
  const mine = st.scope === 'mine';
  const tile = (label, value, sub, tone) => h('div', { class: 'tile ' + (tone || '') },
    h('div', { class: 'tl' }, label), h('div', { class: 'tv' }, value), sub ? h('div', { class: 'ts' }, sub) : null);

  const max = niceMax(Math.max(...st.days.map((d) => d.inbound), 0));
  const tip = h('div', { class: 'viz-tip', hidden: true });
  const cols = h('div', { class: 'cols' },
    ...[0, 0.5, 1].map((f) => h('div', { class: 'gl', style: `bottom:calc(32px + ${f} * (100% - 32px))` }, h('span', {}, String(Math.round(max * f))))),
    ...st.days.map((d, i) => {
      const dt = new Date(d.day);
      const label = `${WEEKDAY[dt.getDay()]} ${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}`;
      const isLast = i === st.days.length - 1;
      return h('div', { class: 'col', tabindex: 0, 'aria-label': tr(`{label}: {inbound} tin khách gửi`, { label, inbound: d.inbound }),
        onmouseenter: (e) => { tip.textContent = tr(`{label} · {inbound} tin khách gửi, {outbound} tin đã trả lời`, { label, inbound: d.inbound, outbound: d.outbound }); tip.hidden = false; const r = e.currentTarget.getBoundingClientRect(), p = cols.getBoundingClientRect(); tip.style.left = Math.min(Math.max(r.left - p.left + r.width / 2, 90), p.width - 90) + 'px'; },
        onmouseleave: () => { tip.hidden = true; }, onfocus: (e) => e.currentTarget.dispatchEvent(new Event('mouseenter')), onblur: () => { tip.hidden = true; } },
      h('div', { class: 'bar' + (isLast ? ' now' : ''), style: `height:${(d.inbound / max) * 100}%` },
        d.inbound && (isLast || d.inbound === Math.max(...st.days.map((x) => x.inbound))) ? h('span', { class: 'bv' }, String(d.inbound)) : null),
      h('div', { class: 'xl' }, h('span', {}, WEEKDAY[dt.getDay()]), h('span', {}, `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}`)));
    }), tip);

  const table = h('table', { class: 'tbl', hidden: true },
    h('thead', {}, h('tr', {}, ...[tr('Ngày'), tr('Khách gửi'), tr('Đã trả lời')].map((t) => h('th', {}, t)))),
    h('tbody', {}, ...st.days.map((d) => { const dt = new Date(d.day); return h('tr', {}, h('td', {}, `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}`), h('td', {}, String(d.inbound)), h('td', {}, String(d.outbound))); })));
  const toggle = h('button', { class: 'btn ghost sm', onclick: () => { table.hidden = !table.hidden; cols.hidden = !table.hidden; toggle.textContent = table.hidden ? tr('Xem dạng bảng') : tr('Xem dạng biểu đồ'); } }, tr('Xem dạng bảng'));

  const chMax = Math.max(1, ...st.channels.map((c) => c.count));
  const channels = st.channels.length
    ? h('div', { class: 'hbars' }, ...st.channels.map((c) => h('div', { class: 'hrow' }, h('span', { class: 'hl' }, c.name),
      h('div', { class: 'ht' }, h('div', { class: 'hf', style: `width:${(c.count / chMax) * 100}%` })), h('span', { class: 'hv' }, String(c.count)))))
    : h('div', { class: 'muted small' }, tr('Chưa có tin nhắn trong 7 ngày qua'));

  const agents = h('div', { class: 'slist flush' }, ...st.agents.sort((a, b) => b.replies7d - a.replies7d).map((a) => h('div', { class: 'srow' },
    initial(a.name),
    h('div', { class: 'grow' }, h('div', { class: 'st' }, a.name),
      h('div', { class: 'ss' }, tr(`Phụ trách {open} · `, { open: a.open }), a.waiting ? h('b', { class: 'warn-text' }, tr(`chờ {waiting}`, { waiting: a.waiting })) : tr('chờ 0'), tr(` · đã trả lời {replies7d} (7 ngày)`, { replies7d: a.replies7d }))),
    h('span', { class: `pill ${a.role}` }, ROLE_NAME[a.role]))));

  pageShell(mine ? tr('Tổng quan của bạn') : tr('Tổng quan'),
    h('div', { class: 'tiles' },
      tile(tr('Đang mở'), st.open, tr('hội thoại')),
      tile(tr('Cần trả lời'), st.waiting, tr('khách đang chờ'), st.waiting ? 'tone-warn' : ''),
      tile(tr('Chưa giao'), st.unassigned, tr('cần người nhận'), st.unassigned ? 'tone-info' : ''),
      tile(tr('Hôm nay'), st.inToday, tr(`khách gửi · {outToday} đã trả lời`, { outToday: st.outToday })),
      tile(tr('Khách mới hôm nay'), st.newToday),
      tile(tr('Phản hồi đầu tiên'), fmtDuration(st.medianFirstReplyMs), st.repliedCount ? tr(`trung vị · {repliedCount} hội thoại / 7 ngày`, { repliedCount: st.repliedCount }) : tr('chưa đủ dữ liệu')),
      tile(tr('Hài lòng'), st.ratingCount ? `${st.ratingAvg}/5` : '—', st.ratingCount ? tr(`{n} đánh giá / 30 ngày`, { n: st.ratingCount }) : tr('chưa đủ dữ liệu')),
      tile(tr('Khách chờ mỗi lượt'), fmtDuration(st.medianReplyMs), st.turnCount ? tr(`trung vị · {turnCount} lượt / 7 ngày`, { turnCount: st.turnCount }) : tr('chưa đủ dữ liệu'))),
    h('div', { class: 'card' }, h('div', { class: 'row sb' }, h('h2', { style: 'margin:0' }, tr('Tin nhắn khách gửi, 7 ngày qua')), toggle), cols, table),
    h('div', { class: 'card' }, h('h2', {}, tr('Theo kênh (tin khách gửi, 7 ngày)')), channels),
    section(mine ? tr('Công việc của bạn') : tr('Theo nhân viên'), agents),
    typeof reportCard === 'function' ? reportCard() : null);
}

setInterval(() => { if (S.me && S.view === 'chats' && document.visibilityState === 'visible') { renderList(); renderWindow(); } }, 30000);

/* ---------- Staff ---------- */

function navBar(title, onBack) {
  return h('div', { class: 'navbar' + (onBack ? '' : ' root') },
    onBack ? h('button', { class: 'navback', title: tr('Quay lại'), 'aria-label': tr('Quay lại'), onclick: onBack }, icon('chevron-left')) : null,
    h('h1', { class: 'navtitle' }, title));
}

function pageShell(title, ...cards) {
  const main = document.getElementById('main');
  const sub = S.view === 'settings' && S.sub;
  // Every page has a fixed top bar; only sub-pages have a back button.
  main.replaceChildren(h('div', { class: 'page' }, navBar(title, sub ? () => navBack(() => { S.sub = null; renderSettings(); }) : null),
    h('div', { class: 'page-inner' }, ...cards)));
}

async function renderTeam() {
  try { await Promise.all([loadUsers(), loadChannels()]); } catch (e) { return fail(e); }
  const isAdmin = S.me.role === 'admin';
  const chName = (id) => S.channels.find((c) => c.id === id)?.name || '';
  const list = S.users.map((u) => {
    const pill = h('span', { class: `pill ${u.active ? u.role : 'off'}` }, u.active ? ROLE_NAME[u.role] : tr('Đã khóa'));
    if (S.me.role === 'agent') return h('div', { class: 'srow' }, initial(u.name), h('div', { class: 'grow st' }, u.name), pill);
    const role = dropdown({ name: `role-${u.id}`, value: u.role, disabled: !isAdmin || u.id === S.me.id, options: ['agent', 'manager', 'admin'].map((r) => [r, ROLE_NAME[r]]),
      onchange: (e) => patchUser(u.id, { role: e.target.value }) });
    const checks = h('div', { class: 'checks' }, ...S.channels.map((ch) => h('label', {},
      h('input', { type: 'checkbox', name: `u${u.id}-ch${ch.id}`, checked: u.channel_ids.includes(ch.id), disabled: !isAdmin || u.role !== 'agent',
        onchange: () => {
          const boxes = [...checks.querySelectorAll('input')];
          patchUser(u.id, { channel_ids: S.channels.filter((_, i) => boxes[i].checked).map((c) => c.id) });
        } }), ch.name)));
    return frow(initial(u.name), u.name, '@' + u.username, pill, [
      isAdmin && h('label', { class: 'field' }, h('span', {}, tr('Vai trò')), role),
      isAdmin && u.role === 'agent' && h('label', { class: 'field' }, h('span', {}, tr('Số hội thoại đang mở tối đa (0 = không giới hạn)')),
        h('input', { type: 'number', min: 0, max: 500, name: `u${u.id}-maxload`, value: u.max_load || 0, autocomplete: 'off', inputMode: 'numeric', onchange: (e) => patchUser(u.id, { max_load: e.target.value }) })),
      u.role === 'agent' && h('div', { class: 'ss' }, tr(`Trạng thái: {v1}`, { v1: ({ ready: tr('Sẵn sàng'), busy: tr('Bận'), off: tr('Nghỉ') })[u.status] || tr('Sẵn sàng') })),
      u.role === 'agent' && h('div', { class: 'field' }, h('span', {}, tr('Kênh được xử lý hội thoại chưa giao') + (isAdmin ? '' : `: ${u.channel_ids.map(chName).join(', ') || tr('chưa có')}`)), isAdmin ? checks : null),
      isAdmin && u.id !== S.me.id && h('div', { class: 'btn-row' },
        h('button', { class: 'btn ghost', onclick: () => resetPassword(u) }, tr('Đặt lại mật khẩu')),
        h('button', { class: 'btn ' + (u.active ? 'danger' : 'ghost'), onclick: () => patchUser(u.id, { active: !u.active }) }, u.active ? tr('Khóa') : tr('Mở khóa')))]);
  });
  const cards = [section(tr(`Đội ngũ ({length})`, { length: S.users.length }), ...list)];
  if (isAdmin) cards.push(newUserCard());
  cards.push(h('p', { class: 'note' },
    h('b', {}, tr('Phân quyền: ')),
    tr('Quản trị viên: toàn quyền. Quản lý: xem tất cả hội thoại, giao việc, soạn tin nhắn mẫu. '),
    tr('Nhân viên: chỉ thấy hội thoại được giao cho mình hoặc hội thoại chưa giao thuộc kênh được cấp quyền.')));
  pageShell(tr('Nhân viên'), ...cards);
}

async function patchUser(id, body) {
  try { await api(`/users/${id}`, { method: 'PATCH', body }); toast(tr('Đã cập nhật')); renderTeam(); } catch (e) { fail(e); renderTeam(); }
}
function resetPassword(u) {
  const pw = prompt(tr(`Nhập mật khẩu mới cho {name} (tối thiểu 8 ký tự):`, { name: u.name }));
  if (pw) patchUser(u.id, { password: pw });
}

function newUserCard() {
  const f = { name: h('input', { autocomplete: 'off', name: 'new_name', required: true }), username: h('input', { autocomplete: 'off', name: 'new_username', required: true, autocapitalize: 'none' }),
    password: h('input', { name: 'new_password', type: 'password', required: true, minLength: 8, autocomplete: 'new-password' }),
    role: dropdown({ name: 'new_role', value: 'agent', options: ['agent', 'manager', 'admin'].map((r) => [r, ROLE_NAME[r]]) }) };
  const checks = h('div', { class: 'checks' }, ...S.channels.map((ch) => h('label', {}, h('input', { type: 'checkbox', name: `new-ch-${ch.id}`, value: ch.id }), ch.name)));
  return h('form', { class: 'sgroup', onsubmit: async (e) => {
    e.preventDefault();
    try {
      await api('/users', { method: 'POST', body: { name: f.name.value, username: f.username.value, password: f.password.value, role: f.role.value,
        channel_ids: [...checks.querySelectorAll('input:checked')].map((i) => Number(i.value)) } });
      toast(tr('Đã thêm nhân viên')); renderTeam();
    } catch (x) { fail(x); }
  } },
  addFold('user', tr('Thêm nhân viên'),
    h('label', { class: 'field' }, h('span', {}, tr('Họ tên')), f.name),
    h('label', { class: 'field' }, h('span', {}, tr('Tên đăng nhập (chữ thường, không dấu)')), f.username),
    h('label', { class: 'field' }, h('span', {}, tr('Mật khẩu (tối thiểu 8 ký tự)')), f.password),
    h('label', { class: 'field' }, h('span', {}, tr('Vai trò')), f.role),
    h('div', { class: 'field' }, h('span', {}, tr('Kênh được xử lý (cho Nhân viên)')), checks),
    h('button', { class: 'btn', type: 'submit' }, tr('Thêm nhân viên'))));
}

/* ---------- Settings ---------- */

const SUBS = {
  account: [tr('Tài khoản & thông báo'), 'bell', () => accountCard()],
  appearance: [tr('Giao diện'), 'palette', () => appearanceCard()],
  channels: [tr('Kênh kết nối'), 'plug', () => channelsCard()],
  templates: [tr('Tin nhắn mẫu'), 'message-square-text', () => templatesCard()],
};

async function renderSettings() {
  syncUrl();
  if (S.sub === 'team') return renderTeam();
  try { await Promise.all([loadChannels(), loadTemplates()]); } catch (e) { return fail(e); }
  if (S.sub && SUBS[S.sub]) return pageShell(SUBS[S.sub][0], SUBS[S.sub][2]());
  const go = (key) => { S.sub = key; renderSettings(); };
  const link = (key, ico, title, sub) => h('button', { class: 'srow link', onclick: () => go(key) },
    h('span', { class: 'sico' }, icon(ico)), h('div', { class: 'grow' }, h('div', { class: 'st' }, title), h('div', { class: 'ss' }, sub)), icon('chevron-right', 'chev'));
  const admin = S.me.role === 'admin';
  pageShell(tr('Cài đặt'),
    h('div', { class: 'profile' },
      h('div', { class: 'avatar big' }, (S.me.name || '?').trim().charAt(0).toUpperCase()),
      h('div', { class: 'grow' }, h('div', { class: 'pname' }, S.me.name), h('span', { class: `pill ${S.me.role}` }, ROLE_NAME[S.me.role]))),
    h('div', { class: 'slist' },
      link('account', 'bell', SUBS.account[0], tr('Thông báo, âm báo, mật khẩu, bảo mật')),
      link('appearance', 'palette', SUBS.appearance[0], tr('Sáng/tối, màu chủ đạo, hình nền chat, phông chữ, ngôn ngữ')),
      link('team', 'users', tr('Nhân viên & phân quyền'), admin ? tr('Thêm, khóa nhân viên, cấp quyền theo kênh') : tr('Danh sách đội ngũ')),
      admin && link('channels', 'plug', SUBS.channels[0], tr(`{length} kênh · Facebook, Zalo OA, chat website`, { length: S.channels.length })),
      link('templates', 'message-square-text', SUBS.templates[0], tr(`{length} mẫu trả lời nhanh`, { length: S.templates.length })),
      ...(typeof settingsLinks === 'function' ? settingsLinks(link) : [])),
    h('button', { class: 'logout', onclick: async () => { await api('/logout', { method: 'POST' }).catch(() => {}); S.view = 'chats'; S.sub = null; S.active = null; history.replaceState(null, '', '/'); showLogin(); } }, icon('log-out'), tr('Đăng xuất')));
}

function srow(ico, title, sub, control) {
  return h('div', { class: 'srow' + (control?.classList?.contains('dd') ? ' wide' : '') }, h('span', { class: 'sico' }, icon(ico)),
    h('div', { class: 'grow' }, h('div', { class: 'st' }, title), sub ? h('div', { class: 'ss' }, sub) : null), control);
}

/* Shared components for Staff / Settings: group, row, expandable row, add button */
function section(title, ...kids) {
  return h('div', { class: 'sgroup' }, title ? h('h2', { class: 'stitle' }, title) : null, h('div', { class: 'slist' }, ...kids.filter(Boolean)));
}
function frow(lead, title, sub, badge, body) {
  return h('details', { class: 'fold' },
    h('summary', { class: 'srow' }, lead, h('div', { class: 'grow' }, h('div', { class: 'st' }, title), sub ? h('div', { class: 'ss' }, sub) : null), badge, icon('chevron-right', 'chev')),
    h('div', { class: 'fold-body stack' }, ...body.filter(Boolean)));
}
function addFold(ico, label, ...body) {
  return h('details', { class: 'fold plain' }, h('summary', { class: 'btn ghost' }, icon(ico), label), h('div', { class: 'fold-body stack' }, ...body));
}
const initial = (s) => h('div', { class: 'avatar sm lead' }, (s || '?').trim().charAt(0).toUpperCase());

/* "Appearance" page: each section has its own preview and "Apply" button; choosing only changes the preview, "Apply" changes the whole app. */
function appearanceCard() {
  const store = (key, v, def) => { if (v === def) localStorage.removeItem(key); else localStorage.setItem(key, v); };
  const KEYS = { theme: THEME_KEY, accent: ACCENT_KEY, wall: WALL_KEY, font: FONT_KEY };
  const DEF = { theme: 'auto', accent: 'blue', wall: 'none', font: 'system' };
  const saved = () => ({ theme: localStorage.getItem(THEME_KEY) || 'auto', accent: localStorage.getItem(ACCENT_KEY) || 'blue', wall: localStorage.getItem(WALL_KEY) || 'none', font: localStorage.getItem(FONT_KEY) || 'system', lang: LANG });
  const draft = saved();

  // One section: control + (preview) + status row with Undo/Apply. `build(changed)` creates the control and calls changed() on every choice.
  const block = (key, title, build, { preview = true } = {}) => {
    const pv = preview ? h('div', { class: 'pvbox' },
      h('div', { class: 'pv-in' }, tr('Tour Đà Nẵng 3N2Đ còn chỗ không ạ?')),
      h('div', { class: 'pv-out' }, tr('Dạ còn chỗ ạ, em gửi anh/chị báo giá ngay nhé.')),
      h('button', { type: 'button', class: 'btn sm', tabindex: -1 }, tr('Gửi báo giá')),
      h('small', {}, tr('Xin chào, Đà Nẵng 2026!') + ' · The quick brown fox 0123456789')) : null;
    const state = h('span', { class: 'dirty' });
    const applyBtn = h('button', { type: 'button', class: 'btn', onclick: () => {
      if (key === 'lang') return setLang(draft.lang); // changing language requires a page reload
      store(KEYS[key], draft[key], DEF[key]); applyTheme(); applyLook(); applyFont();
      toast(tr('Đã áp dụng giao diện')); paint();
    } }, tr('Áp dụng'));
    const undoBtn = h('button', { type: 'button', class: 'btn ghost', onclick: () => { draft[key] = saved()[key]; renderSettings(); } }, tr('Hoàn tác'));
    const paint = () => {
      const d = draft[key] !== saved()[key];
      if (pv) { // preview = current appearance + this section's draft
        const eff = { ...saved(), [key]: draft[key] };
        const dark = eff.theme === 'dark' || (eff.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
        Object.assign(pv.dataset, { theme: dark ? 'dark' : 'light', accent: eff.accent, wall: eff.wall, font: eff.font });
      }
      applyBtn.disabled = undoBtn.disabled = !d;
      state.textContent = d ? tr('Có thay đổi chưa áp dụng') : tr('Đang dùng giao diện này');
    };
    paint();
    return section(title, build(paint), pv && h('div', { class: 'pvwrap' }, pv), h('div', { class: 'pvactions' }, state, undoBtn, applyBtn));
  };

  const pick = (cls, items, key, paint, build) => {
    const els = items.map((it) => { const b = build(it, () => { draft[key] = it[0]; paint(); els.forEach((x, i) => { x.classList.toggle('on', items[i][0] === it[0]); x.setAttribute('aria-pressed', String(items[i][0] === it[0])); }); }); b.classList.toggle('on', it[0] === draft[key]); b.setAttribute('aria-pressed', String(it[0] === draft[key])); return b; });
    return h('div', { class: 'apad' }, h('div', { class: `optrow ${cls}s`, role: 'group' }, ...els));
  };
  const thumb = (kind, extra = '') => h('div', { class: `thumb th-${kind} ${extra}`, 'aria-hidden': 'true' },
    h('div', { class: 't-rail' }), h('div', { class: 't-list' }, h('i'), h('i'), h('i')), h('div', { class: 't-chat' }, h('b', { class: 'in' }), h('b', { class: 'out' })));
  const theme = [['auto', tr('Tự động')], ['light', tr('Sáng')], ['dark', tr('Tối')]];

  return h('div', { class: 'sgroup' },
    block('theme', tr('Chế độ hiển thị'), (paint) => pick('opt', theme, 'theme', paint, ([v, label], click) => h('button', { type: 'button', class: 'opt', onclick: click },
      v === 'auto' ? h('div', { class: 'thumbwrap' }, thumb('light'), thumb('dark', 'half')) : thumb(v), h('span', {}, label)))),
    block('accent', tr('Màu chủ đạo'), (paint) => pick('dot', ACCENTS, 'accent', paint, ([, label, color], click) => h('button', { type: 'button', class: 'dotb', title: label, onclick: click },
      h('span', { class: 'circle', style: `background:${color}` }, icon('check')), h('span', {}, label)))),
    block('wall', tr('Hình nền khung chat'), (paint) => pick('wall', WALLS, 'wall', paint, ([v, label], click) => h('button', { type: 'button', class: 'wtile', onclick: click },
      h('div', { class: `wprev wp-${v}`, 'aria-hidden': 'true' }, h('b', { class: 'in' }), h('b', { class: 'out' })), h('span', {}, label)))),
    block('font', tr('Phông chữ'), (paint) => srow('type', tr('Phông chữ'), tr('Chọn kiểu chữ dễ đọc nhất với bạn'),
      dropdown({ id: 'font', name: 'font', value: draft.font, options: FONTS, onchange: (e) => { draft.font = e.target.value; paint(); } }))),
    block('lang', 'Ngôn ngữ / Language', (paint) => srow('globe', 'Ngôn ngữ / Language', null, // i18n-ok: fixed bilingual label so anyone can find it
      dropdown({ id: 'lang', name: 'lang', value: draft.lang, options: LANGS, onchange: (e) => { draft.lang = e.target.value; paint(); } })), { preview: false }),
    section(null, srow('rotate-ccw', tr('Khôi phục mặc định'), tr('Đưa chế độ, màu, hình nền và phông chữ về ban đầu'),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => {
        for (const k of Object.values(KEYS)) localStorage.removeItem(k);
        applyTheme(); applyLook(); applyFont(); toast(tr('Đã khôi phục giao diện mặc định')); renderSettings();
      } }, tr('Đặt lại')))));
}

function accountCard() {
  const oldP = h('input', { name: 'old_password', type: 'password', autocomplete: 'current-password' });
  const newP = h('input', { name: 'change_password', type: 'password', autocomplete: 'new-password', minLength: 8 });
  const pushSub = h('span', {}, tr('Báo khi có tin mới, kể cả lúc đóng ứng dụng'));
  const sw = h('input', { type: 'checkbox', name: 'push', onchange: async (e) => {
    try { await setPush(e.target.checked); } catch (x) { e.target.checked = !e.target.checked; fail(x); }
  } });
  isPushOn().then((on) => { sw.checked = on; });
  const noPush = !('serviceWorker' in navigator) || !('PushManager' in window);
  if (noPush) { pushSub.textContent = tr('Trình duyệt này chưa hỗ trợ. Trên iPhone: thêm ứng dụng vào Màn hình chính trước.'); sw.disabled = true; }
  return h('div', { class: 'sgroup' },
    h('div', { class: 'slist' },
      srow('bell', tr('Thông báo tin nhắn mới'), pushSub, h('label', { class: 'switch' }, sw, h('i'))),
      srow('volume-2', tr('Âm báo tin nhắn mới'), tr('Phát tiếng "ting" khi khách nhắn'), h('label', { class: 'switch' }, h('input', { type: 'checkbox', name: 'sound', checked: S.sound, onchange: (e) => {
        S.sound = e.target.checked; localStorage.setItem('omnichat_sound', S.sound ? '1' : '0'); if (S.sound) beep();
      } }), h('i'))),
      h('details', { class: 'fold' },
        h('summary', { class: 'srow' }, h('span', { class: 'sico' }, icon('shield-check')), h('div', { class: 'grow' }, h('div', { class: 'st' }, tr('Đổi mật khẩu'))), icon('chevron-right', 'chev')),
        h('form', { class: 'fold-body', onsubmit: async (e) => {
          e.preventDefault();
          try { await api('/me/password', { method: 'POST', body: { old_password: oldP.value, new_password: newP.value } }); oldP.value = newP.value = ''; toast(tr('Đã đổi mật khẩu')); } catch (x) { fail(x); }
        } },
        h('label', { class: 'field' }, h('span', {}, tr('Mật khẩu hiện tại')), oldP),
        h('label', { class: 'field' }, h('span', {}, tr('Mật khẩu mới (tối thiểu 8 ký tự)')), newP),
        h('button', { class: 'btn', type: 'submit' }, tr('Lưu mật khẩu'))))));
}

const CFG_FIELDS = {
  facebook: [['page_token', 'Page Access Token'], ['app_secret', tr('App Secret (xác thực webhook)')], ['verify_token', tr('Verify Token (tự đặt, dán vào Facebook)')]],
  zalo: [['access_token', 'OA Access Token'], ['app_id', 'App ID'], ['oa_secret', tr('OA Secret Key (xác thực webhook)')]],
  telegram: [],
  web: [],
};

function channelsCard() {
  const copy = (text) => navigator.clipboard?.writeText(text).then(() => toast(tr('Đã sao chép'))).catch(() => toast(text));
  const items = S.channels.map((c) => {
    const inputs = Object.fromEntries((CFG_FIELDS[c.type] || []).map(([k]) => [k, h('input', { name: `ch${c.id}-${k}`, value: c.config?.[k] || '', autocomplete: 'off' })]));
    const lead = h('div', { class: `avatar sm ch-${c.type}` }, icon(CH_ICON[c.type] || 'message-circle'));
    const manual = !c.connected && c.type !== 'web' && c.type !== 'telegram';
    return frow(lead, c.name, c.type === 'web' ? tr('Chat trên website') : c.type === 'facebook' ? 'Facebook Messenger' : c.type === 'zalo' ? 'Zalo OA' : 'Telegram',
      c.active ? null : h('span', { class: 'pill off' }, tr('Tắt')), [
      c.connected ? h('p', { class: 'note' }, tr('Đã kết nối bằng đăng nhập. Tin nhắn tự về hộp thư, không cần dán gì thêm.')) : null,
      c.type === 'web' || manual ? h('div', { class: 'field' }, h('span', {}, c.type === 'web' ? tr('Liên kết khung chat (gắn vào website bằng iframe hoặc gửi cho khách)') : tr('Kênh nhập tay: dán URL này vào phần Webhook của ứng dụng')),
        h('div', { class: 'copy', onclick: () => copy(c.url) }, c.url)) : null,
      ...(manual ? (CFG_FIELDS[c.type] || []) : []).map(([k, label]) => h('label', { class: 'field' }, h('span', {}, label), inputs[k])),
      h('div', { class: 'btn-row' },
        manual && CFG_FIELDS[c.type]?.length ? h('button', { class: 'btn', onclick: async () => {
          try { await api(`/channels/${c.id}`, { method: 'PATCH', body: { config: Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value])) } }); toast(tr('Đã lưu cấu hình')); renderSettings(); } catch (x) { fail(x); }
        } }, tr('Lưu cấu hình')) : null,
        h('button', { class: 'btn ghost', onclick: async () => { try { await api(`/channels/${c.id}`, { method: 'PATCH', body: { active: !c.active } }); renderSettings(); } catch (x) { fail(x); } } }, c.active ? tr('Tắt kênh') : tr('Bật kênh')),
        h('button', { class: 'btn danger', onclick: async () => { if (confirm(tr(`Xóa kênh "{name}" và toàn bộ hội thoại của kênh?`, { name: c.name }))) { try { await api(`/channels/${c.id}`, { method: 'DELETE' }); await loadConvs(); renderSettings(); } catch (x) { fail(x); } } } }, tr('Xóa kênh')))]);
  });
  return h('div', { class: 'sgroup' }, section(tr('Kênh kết nối'), ...items),
    h('button', { class: 'btn ghost', onclick: addChannelModal }, icon('plus'), tr('Thêm kênh')),
    h('p', { class: 'note' }, tr('Chỉ hỗ trợ kết nối chính thức (Facebook Page, Zalo OA, Telegram bot, khung chat website) để tài khoản không bị khóa.')));
}

/* ----- Add channel: pick platform → sign in → pick Page/OA (like Bizfly) ----- */
/** Dialog with inner padding (openModal leaves spacing to the content). */
const padModal = (title, ...body) => openModal(title, h('div', { class: 'mpad stack' }, ...body));

const PLATFORMS = [
  ['facebook', 'Facebook Messenger', tr('Đăng nhập Facebook, chọn Trang')],
  ['zalo', 'Zalo OA', tr('Đăng nhập Zalo, chọn Official Account')],
  ['telegram', 'Telegram', tr('Dán token bot lấy từ @BotFather')],
  ['web', 'Website / Landing page', tr('Khung chat nhúng vào website')],
];
const copyText = (text) => navigator.clipboard?.writeText(text).then(() => toast(tr('Đã sao chép'))).catch(() => toast(text));

function addChannelModal() {
  const close = padModal(tr('Chọn nền tảng'),
    h('p', { class: 'note' }, tr('Chọn nơi khách nhắn tin cho bạn.')),
    h('div', { class: 'plat-grid' }, ...PLATFORMS.map(([t, name, sub]) => h('button', { type: 'button', class: 'plat', onclick: () => { close(); connectStep(t); } },
      h('span', { class: `avatar sm ch-${t}` }, icon(CH_ICON[t])), h('span', { class: 'grow' }, h('b', {}, name), h('small', {}, sub))))),
    h('p', { class: 'note' }, tr('Chưa hỗ trợ: Instagram, WhatsApp, TikTok, Lazada, LINE, WeChat, Discord.')));
}

async function connectStep(type) {
  const name = PLATFORMS.find((p) => p[0] === type)[1];
  if (type === 'web') {
    const input = h('input', { name: 'channel_name', autocomplete: 'off', placeholder: tr('Tên kênh, ví dụ: Website công ty') });
    const close = padModal(name, h('label', { class: 'field' }, h('span', {}, tr('Tên kênh')), input),
      h('button', { class: 'btn', onclick: async () => {
        if (!input.value.trim()) return toast(tr('Nhập tên kênh'), true);
        try { await api('/channels', { method: 'POST', body: { type: 'web', name: input.value } }); close(); renderSettings(); } catch (x) { fail(x); }
      } }, tr('Thêm kênh')));
    return;
  }
  if (type === 'telegram') {
    const token = h('input', { name: 'bot_token', autocomplete: 'off', placeholder: '123456789:AAH…' });
    const go = h('button', { class: 'btn', onclick: async () => {
      go.disabled = true;
      try { await api('/connect/telegram', { method: 'POST', body: { token: token.value } }); close(); toast(tr('Đã kết nối Telegram')); renderSettings(); } catch (x) { fail(x); go.disabled = false; }
    } }, tr('Kết nối'));
    const close = padModal(name,
      h('p', { class: 'note' }, tr('Mở Telegram, nhắn @BotFather → /newbot để tạo bot, rồi dán token vào đây. App tự đăng ký nhận tin.')),
      h('label', { class: 'field' }, h('span', {}, tr('Token của bot')), token), go);
    return;
  }
  let P;
  try { P = (await api('/platforms')).platforms[type]; } catch (x) { return fail(x); }
  const label = type === 'facebook' ? 'Facebook' : 'Zalo';
  const copyRow = (title, value) => h('div', { class: 'field' }, h('span', {}, title), h('div', { class: 'copy', onclick: () => copyText(value) }, value));
  const appId = h('input', { name: 'app_id', autocomplete: 'off', value: P.app_id });
  const secret = h('input', { name: 'app_secret', autocomplete: 'off', value: P.app_secret });
  const oaSecret = type === 'zalo' ? h('input', { name: 'oa_secret', autocomplete: 'off', value: P.oa_secret }) : null;
  const save = h('button', { class: 'btn ghost', onclick: async () => {
    try {
      await api(`/platforms/${type}`, { method: 'PUT', body: { app_id: appId.value, app_secret: secret.value, ...(oaSecret ? { oa_secret: oaSecret.value } : {}) } });
      close(); connectStep(type);
    } catch (x) { fail(x); }
  } }, tr('Lưu thông tin ứng dụng'));
  const setup = h('details', { class: 'fold plain', open: !P.ready },
    h('summary', { class: 'btn ghost' }, icon('settings'), P.ready ? tr('Thông tin ứng dụng') : tr(`Thiết lập một lần: tạo ứng dụng {label}`, { label })),
    h('div', { class: 'fold-body stack' },
      h('p', { class: 'note' }, type === 'facebook'
        ? tr('Tạo ứng dụng loại "Business" tại developers.facebook.com, thêm sản phẩm Messenger và "Đăng nhập Facebook cho doanh nghiệp", rồi dán các giá trị dưới đây vào ứng dụng đó. Ứng dụng ở chế độ phát triển dùng được ngay cho tài khoản quản trị của chính ứng dụng; cho người ngoài dùng thì phải gửi Meta duyệt.')
        : tr('Tạo ứng dụng tại developers.zalo.me, bật Official Account API, rồi dán các giá trị dưới đây vào ứng dụng đó. Liên kết OA với ứng dụng trong mục Official Account.')),
      !P.https ? h('p', { class: 'note' }, tr('Địa chỉ hiện tại chưa phải HTTPS công khai nên nền tảng sẽ không cho đăng nhập. Hãy triển khai HTTPS và đặt BASE_URL trước.')) : null,
      copyRow(type === 'facebook' ? tr('URL gọi lại OAuth hợp lệ (Valid OAuth Redirect URI)') : 'Callback URL', P.redirect_uri),
      copyRow('Webhook URL', P.webhook_url),
      type === 'facebook' ? copyRow('Verify Token', P.verify_token || tr('(lưu thông tin ứng dụng để tạo)')) : null,
      h('label', { class: 'field' }, h('span', {}, 'App ID'), appId),
      h('label', { class: 'field' }, h('span', {}, type === 'facebook' ? 'App Secret' : tr('Secret Key của ứng dụng')), secret),
      oaSecret ? h('label', { class: 'field' }, h('span', {}, tr('OA Secret Key (xác thực webhook, có thể bỏ trống)')), oaSecret) : null,
      save));
  const go = h('button', { class: 'btn', disabled: !P.ready, onclick: async () => {
    go.disabled = true;
    try { location.href = (await api(`/connect/${type}/start`, { method: 'POST' })).url; } catch (x) { fail(x); go.disabled = false; }
  } }, tr(`Tiếp tục với {label}`, { label }));
  const close = padModal(name,
    h('p', { class: 'note' }, tr(`Bạn sẽ được chuyển sang {label} để đăng nhập và đồng ý chia sẻ, sau đó quay lại đây để chọn {v1}.`, { label, v1: type === 'facebook' ? 'Trang' : 'Official Account' })),
    go, setup);
}

/** After returning from Facebook/Zalo: pick the Pages/OAs to receive messages from. */
async function pickConnectItems(id) {
  let data;
  try { data = await api(`/connect/pending/${encodeURIComponent(id)}`); } catch (x) { return fail(x); }
  const boxes = data.items.map((i) => h('input', { type: 'checkbox', name: `pick-${i.id}`, value: i.id, checked: true }));
  const go = h('button', { class: 'btn', onclick: async () => {
    const ids = boxes.filter((b) => b.checked).map((b) => b.value);
    if (!ids.length) return toast(tr('Chọn ít nhất một mục'), true);
    go.disabled = true;
    try {
      const { results } = await api(`/connect/pending/${encodeURIComponent(id)}`, { method: 'POST', body: { ids } });
      close();
      const warn = results.find((r) => r.warn);
      if (warn) toast(tr(`Đã thêm, nhưng chưa đăng ký nhận tin cho "{name}": {warn}`, { name: warn.name, warn: warn.warn }), true); else toast(tr(`Đã kết nối {length} kênh`, { length: results.length }));
      renderSettings();
    } catch (x) { fail(x); go.disabled = false; }
  } }, tr('Kết nối'));
  const close = padModal(data.type === 'facebook' ? tr('Chọn Trang Facebook') : tr('Chọn Zalo OA'),
    h('div', { class: 'stack' }, ...data.items.map((i, n) => h('label', { class: 'plat' }, boxes[n],
      h('span', { class: 'grow' }, h('b', {}, i.name), i.connected ? h('small', {}, tr('Đã kết nối, sẽ được cập nhật lại')) : null)))), go);
}

function tplEditRow(t) {
  const title = h('input', { autocomplete: 'off', name: `tpl${t.id}_title`, value: t.title, maxLength: 60 });
  const shortcut = h('input', { autocomplete: 'off', name: `tpl${t.id}_shortcut`, value: t.shortcut, autocapitalize: 'none', maxLength: 20 });
  const text = h('textarea', { autocomplete: 'off', name: `tpl${t.id}_text`, rows: 4, value: t.text, maxLength: 2000 });
  return frow(h('span', { class: 'sico' }, icon('message-square-text')), t.title, t.text, h('span', { class: 'pill off' }, '/' + t.shortcut), [
    h('label', { class: 'field' }, h('span', {}, tr('Tiêu đề')), title),
    h('label', { class: 'field' }, h('span', {}, tr('Phím tắt: gõ / rồi tên này trong ô soạn tin')), shortcut),
    h('label', { class: 'field' }, h('span', {}, tr('Nội dung')), text),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn', onclick: async () => {
        try { await api(`/templates/${t.id}`, { method: 'PATCH', body: { title: title.value, text: text.value, shortcut: shortcut.value } }); toast(tr('Đã lưu mẫu')); renderSettings(); } catch (x) { fail(x); }
      } }, tr('Lưu thay đổi')),
      h('button', { class: 'btn danger', onclick: async () => { if (confirm(tr(`Xóa mẫu "{title}"?`, { title: t.title }))) { try { await api(`/templates/${t.id}`, { method: 'DELETE' }); renderSettings(); } catch (x) { fail(x); } } } }, tr('Xóa mẫu')))]);
}

function templatesCard() {
  const canEdit = S.me.role !== 'agent';
  const title = h('input', { autocomplete: 'off', name: 'tpl_title', placeholder: tr('Tiêu đề (ví dụ: Chào khách)') });
  const shortcut = h('input', { autocomplete: 'off', name: 'tpl_shortcut', autocapitalize: 'none', maxLength: 20, placeholder: tr('chao (để trống = tự đặt theo tiêu đề)') });
  const text = h('textarea', { autocomplete: 'off', name: 'tpl_text', rows: 3, placeholder: tr('Nội dung tin nhắn mẫu') });
  const rows = S.templates.map((t) => canEdit
    ? tplEditRow(t)
    : srow('message-square-text', t.title, t.text, null));
  return h('div', { class: 'sgroup' }, section(tr('Tin nhắn mẫu'), ...rows),
    canEdit && addFold('message-square-text', tr('Thêm tin nhắn mẫu'),
      h('label', { class: 'field' }, h('span', {}, tr('Tiêu đề')), title),
      h('label', { class: 'field' }, h('span', {}, tr('Phím tắt: gõ / rồi tên này trong ô soạn tin')), shortcut),
      h('label', { class: 'field' }, h('span', {}, tr('Nội dung')), text),
      h('button', { class: 'btn', onclick: async () => { try { await api('/templates', { method: 'POST', body: { title: title.value, text: text.value, shortcut: shortcut.value } }); renderSettings(); } catch (x) { fail(x); } } }, tr('Thêm mẫu'))));
}

/* ---------- Push notifications ---------- */

const b64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));

async function isPushOn() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false;
  const reg = await navigator.serviceWorker.getRegistration();
  return !!(reg && (await reg.pushManager.getSubscription()) && Notification.permission === 'granted');
}

async function setPush(on) {
  const reg = await navigator.serviceWorker.ready;
  if (!on) {
    const sub = await reg.pushManager.getSubscription();
    if (sub) { await api('/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }); await sub.unsubscribe(); }
    return;
  }
  if ((await Notification.requestPermission()) !== 'granted') throw new Error(tr('Bạn chưa cho phép thông báo trong trình duyệt'));
  const { key } = await api('/push/key');
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
  await api('/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
  toast(tr('Đã bật thông báo'));
}

/* ---------- Start ---------- */

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'open-conv' && S.me) openConv(e.data.id);
  });
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.me) refreshAll(); });
window.addEventListener('online', () => { if (S.me && S.wsOk === false) openWs(); });
boot();

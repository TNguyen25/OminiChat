'use strict';
/* OminiChat PWA - giao diện nhân viên. Không dùng innerHTML với dữ liệu người dùng (tránh XSS). */

const $root = document.getElementById('root');
const $toasts = document.getElementById('toasts');

/* ---------- Giao diện sáng / tối (mặc định theo cài đặt của điện thoại) ---------- */

const THEME_KEY = 'omnichat_theme';
function applyTheme() {
  const pref = localStorage.getItem(THEME_KEY) || 'auto';
  const dark = pref === 'dark' || (pref === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#1c1c1e' : '#ffffff');
}
applyTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

/* Icon: CHỈ dùng bộ Lucide (ISC) sinh tự động trong icon-set.js, xem scripts/build-icons.js. Không tự vẽ icon. */
const svg = (name) => {
  const body = window.ICONS && window.ICONS[name];
  if (!body) { console.error('Thiếu icon: ' + name); return ''; }
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
};

/* ---------- Tiện ích ---------- */

let fieldSeq = 0;
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v; // chỉ dùng với chuỗi SVG cố định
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

/* Dropdown dùng chung của app (thay ô chọn gốc của trình duyệt).
   Desktop: danh sách xổ ngay dưới ô. Mobile: bảng trượt từ đáy. Hỗ trợ bàn phím: ↑ ↓ Home End Enter Esc, gõ chữ để nhảy tới mục. */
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

/* Danh sách xổ dùng chung: dropdown() và menu "⋯" đều gọi hàm này.
   entries: [{ label, icon?, danger? }]; current: chỉ số mục đang chọn (-1 nếu là menu thao tác). */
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
    if (current >= 0) menu.style.minWidth = Math.max(r.width, 160) + 'px'; else menu.style.width = '296px'; // menu thao tác: cố định, không giãn theo độ dài tin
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

function dropdown({ id, name, value = '', options, disabled = false, onchange, placeholder = 'Chọn…' }) {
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

/* Nút "⋯": gom nhiều thao tác vào một menu xổ ra. actions: [{ label, icon, danger?, run }] */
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
  try { data = await res.json(); } catch { /* không có nội dung */ }
  if (res.status === 401 && path !== '/login') { showLogin(); throw new Error('Phiên đăng nhập đã hết hạn'); }
  if (!res.ok) { const err = new Error(data.error || `Lỗi ${res.status}`); err.data = data; throw err; }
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
  if (d.toDateString() === y.toDateString()) return 'Hôm qua';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}
const fmtClock = (ts) => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
function fmtDay(ts) {
  const d = new Date(ts), n = new Date();
  if (d.toDateString() === n.toDateString()) return 'Hôm nay';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
const initials = (name) => {
  const parts = String(name).trim().split(/\s+/);
  return (parts.length > 1 ? parts[parts.length - 1][0] : parts[0].slice(0, 2)) || '?';
};
const CH_ICON = { facebook: 'messages-square', zalo: 'message-square', web: 'globe' };
const CH_NAME = { facebook: 'Facebook', zalo: 'Zalo OA', web: 'Website' };
const ROLE_NAME = { admin: 'Quản trị viên', manager: 'Quản lý', agent: 'Nhân viên' };

function avatar(conv, small = false) {
  return h('div', { class: `avatar c${conv.avatar_color % 8}${small ? ' sm' : ''}` },
    initials(conv.customer_name),
    conv.channel_type && h('span', { class: `ch ch-${conv.channel_type}` }, icon(CH_ICON[conv.channel_type] || 'message-circle')));
}

/* ---------- Trạng thái ---------- */

const S = {
  me: null, view: 'chats', filter: 'all', q: '',
  hits: [],
  find: null, hl: '', sysOpen: new Set(), jb: null, newBelow: 0,
  convs: [], active: null, msgs: [], noMore: false,
  users: [], channels: [], templates: [],
  infoOpen: false, ws: null, wsOk: true,
  pending: [], replyTo: null, presence: {}, stats: null,
  sound: localStorage.getItem('omnichat_sound') !== '0',
};
const byId = (id) => S.convs.find((c) => c.id === id);
const unreadTotal = () => S.convs.reduce((n, c) => n + (c.unread ? 1 : 0), 0);

/* ---------- Đăng nhập ---------- */

function showLogin(message = '') {
  closeWs();
  S.me = null;
  const err = h('div', { class: 'err' }, message);
  const user = h('input', { id: 'login-user', name: 'username', type: 'text', autocomplete: 'username', autocapitalize: 'none', required: true });
  const pass = h('input', { id: 'login-pass', name: 'password', type: 'password', autocomplete: 'current-password', required: true });
  const code = h('input', { id: 'login-code', name: 'code', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 6, placeholder: '6 số' });
  const codeRow = h('label', { class: 'field', hidden: true }, h('span', {}, 'Mã xác thực 2 lớp'), code);
  const btn = h('button', { class: 'btn block', type: 'submit' }, 'Đăng nhập');
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      btn.disabled = true; err.textContent = '';
      try {
        await api('/login', { method: 'POST', body: { username: user.value, password: pass.value, code: code.value } });
        await boot();
      } catch (ex) { err.textContent = ex.message; btn.disabled = false; if (ex.data?.need_code) { codeRow.hidden = false; code.focus(); } }
    },
  },
  h('label', { class: 'field' }, h('span', {}, 'Tên đăng nhập'), user),
  h('label', { class: 'field' }, h('span', {}, 'Mật khẩu'), pass), codeRow, err, btn);
  $root.replaceChildren(h('div', { class: 'login' }, h('div', { class: 'login-card' },
    h('img', { src: '/icons/icon-192.png', alt: '' }),
    h('h1', {}, 'OminiChat'),
    h('p', {}, 'Hộp thư chung cho mọi kênh chat'), form)));
  user.focus();
}

/* ---------- Khởi động ---------- */

async function boot() {
  try {
    const { user, channel_ids, limits } = await api('/me');
    S.me = { ...user, channel_ids, limits };
  } catch { return showLogin(); }
  await Promise.all([loadChannels(), loadUsers(), loadTemplates(), loadConvs()]);
  openWs();
  render();
  const c = Number(new URLSearchParams(location.search).get('c'));
  if (c) { history.replaceState(null, '', '/'); openConv(c); }
}

/* ----- Tìm kiếm: chuẩn hóa không dấu, tô sáng, lọc ----- */
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
/** Tô sáng mọi chỗ khớp (không phân biệt dấu). snip: cắt quanh chỗ khớp đầu tiên cho vừa một dòng. */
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
  S.convs = (await api(`/conversations?${convQuery()}`)).conversations;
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
  } catch { /* bỏ qua: danh sách hội thoại vẫn dùng được */ }
}
/** Mở hội thoại chứa tin nhắn tìm thấy rồi cuộn tới đúng tin (nạp thêm tin cũ nếu cần). */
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
  };
  ws.onmessage = (ev) => { try { onEvent(JSON.parse(ev.data)); } catch { /* bỏ qua */ } };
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
  } catch { /* sẽ thử lại lần sau */ }
}
function renderConn() {
  document.querySelector('.conn')?.remove();
  if (!S.wsOk) document.body.append(h('div', { class: 'conn' }, 'Mất kết nối, đang kết nối lại…'));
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
function mergeConv(conv) {
  const i = S.convs.findIndex((c) => c.id === conv.id);
  if (conv.snooze_until > Date.now()) { if (i >= 0) S.convs.splice(i, 1); return; } // đang hoãn: ẩn khỏi danh sách
  const visible = matchesFilter(conv) && matchesQuery(conv);
  if (i >= 0) S.convs[i] = conv; else if (visible) S.convs.push(conv);
  else return;
  S.convs.sort((a, b) => (b.pinned - a.pinned) || (b.last_message_at - a.last_message_at));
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
      if (!wasActive || document.visibilityState !== 'visible') beep();
      if (!wasActive && document.visibilityState === 'visible') {
        toast(`${ev.conversation.customer_name}: ${(ev.message.text || (ev.message.attachments?.length ? '[Ảnh/Tệp]' : '')).slice(0, 60)}`);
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

/* ---------- Khung giao diện ---------- */

/** Âm báo ngắn khi có tin mới (WebAudio, không cần tệp âm thanh). */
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
  } catch { /* trình duyệt chặn âm thanh khi chưa tương tác */ }
}

function render() {
  if (!S.me) return;
  const isPage = S.view !== 'chats';
  wsSend({ type: 'view', id: isPage ? null : S.active });
  const app = h('div', { class: `app${isPage ? ' page-view' : ''}${S.active && !isPage ? ' show-main hide-rail' : ''}` },
    renderRail(),
    isPage ? null : h('section', { class: 'listcol', id: 'listcol' }),
    h('main', { class: 'main', id: 'main' }));
  $root.replaceChildren(app);
  if (S.view === 'chats') { renderList(); renderChat(); }
  else if (S.view === 'dash') renderDash();
  else renderSettings();
  updateBadge();
  renderConn();
}

function renderRail() {
  const btn = (view, ic, label, badge) => h('button', {
    class: 'rail-btn' + (S.view === view ? ' on' : ''), title: label,
    onclick: () => { S.view = view; S.sub = null; render(); },
  }, icon(ic), h('span', { class: 'label' }, label), badge && h('span', { class: 'dot-badge', 'data-unread': '', hidden: true }, '0'));
  return h('nav', { class: 'rail' },
    h('img', { class: 'me', src: '/icons/icon-192.png', alt: '' }),
    btn('chats', 'message-circle', 'Tin nhắn', true),
    btn('dash', 'chart-column', 'Tổng quan'),
    h('div', { class: 'spacer' }),
    btn('settings', 'settings', 'Cài đặt'));
}

/* ---------- Danh sách hội thoại ---------- */

const FILTERS = [['all', 'Tất cả'], ['waiting', 'Cần trả lời'], ['unread', 'Chưa đọc'], ['mine', 'Của tôi'], ['unassigned', 'Chưa giao'], ['closed', 'Đã đóng']];

/** Khách đang chờ nhân viên trả lời bao lâu (chỉ khi tin cuối là của khách). */
function waitInfo(c) {
  if (c.status !== 'open' || c.last_dir !== 'in') return null;
  const m = Math.floor((Date.now() - c.last_message_at) / 60000);
  const text = m < 1 ? 'Vừa nhắn' : m < 60 ? `Chờ ${m} phút` : m < 1440 ? `Chờ ${Math.floor(m / 60)} giờ` : `Chờ ${Math.floor(m / 1440)} ngày`;
  const sla = S.me?.limits?.sla_minutes || 15;
  return { text, level: m >= sla ? 'bad' : m >= Math.max(1, Math.ceil(sla / 3)) ? 'warn' : 'ok' };
}
let searchTimer = null;

const patchConv = async (c, body) => { try { mergeConv((await api(`/conversations/${c.id}`, { method: 'PATCH', body })).conversation); updateBadge(); renderList(); if (S.active === c.id) { renderHead(); renderInfo(); } } catch (x) { fail(x); } };
function snoozeChoices() {
  const h1 = 3600e3, d = new Date(); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0);
  return [['1 giờ nữa', Date.now() + h1], ['3 giờ nữa', Date.now() + 3 * h1], ['Sáng mai 8:00', d.getTime()], ['3 ngày nữa', Date.now() + 72 * h1]];
}
function snoozeMenu(c, anchor) {
  const ch = snoozeChoices();
  openPopup(anchor, ch.map(([label]) => ({ label, icon: 'alarm-clock' })), { onPick: (i) => { closeDd(); patchConv(c, { snooze_until: ch[i][1] }); toast(`Sẽ hiện lại lúc ${fmtClock(ch[i][1])}`); } });
}
/** Các thao tác nhanh trên một hội thoại ở danh sách: dùng cho menu (chuột phải / nhấn giữ) và vuốt. */
function convActions(c, anchor) {
  const acts = [
    { label: c.pinned ? 'Bỏ ghim' : 'Ghim lên đầu', icon: 'pin', run: () => patchConv(c, { pinned: !c.pinned }) },
    { label: 'Hoãn…', icon: 'alarm-clock', run: () => setTimeout(() => snoozeMenu(c, anchor), 0) },
    c.status === 'closed' ? { label: 'Mở lại', icon: 'check', run: () => patchConv(c, { status: 'open' }) }
      : { label: 'Đóng hội thoại', icon: 'check', run: () => patchConv(c, { status: 'closed' }) },
  ];
  if (!c.unread) acts.push({ label: 'Đánh dấu chưa đọc', icon: 'mail', run: () => patchConv(c, { mark_unread: true }) });
  if (c.assignee_id !== S.me.id) acts.push({ label: 'Nhận hội thoại này', icon: 'user', run: async () => { try { mergeConv((await api(`/conversations/${c.id}/assign`, { method: 'POST', body: { user_id: S.me.id } })).conversation); renderList(); } catch (x) { fail(x); } } });
  return acts;
}
function convMenu(c, anchor) {
  const acts = convActions(c, anchor);
  openPopup(anchor, acts, { onPick: (i) => { closeDd(); acts[i].run(); } });
}
/** Bọc một dòng hội thoại: chuột phải / nhấn giữ mở menu, vuốt trái hiện 3 nút Ghim - Hoãn - Đóng (cảm ứng). */
function rowWrap(c, row) {
  const wrap = h('div', { class: 'swrap' }), W = 192;
  const acts = h('div', { class: 'swact' },
    h('button', { type: 'button', class: 'sw pin', onclick: () => { wrap.classList.remove('open'); row.style.transform = ''; patchConv(c, { pinned: !c.pinned }); } }, icon('pin'), c.pinned ? 'Bỏ ghim' : 'Ghim'),
    h('button', { type: 'button', class: 'sw snz', onclick: () => { wrap.classList.remove('open'); row.style.transform = ''; snoozeMenu(c, row); } }, icon('alarm-clock'), 'Hoãn'),
    h('button', { type: 'button', class: 'sw cls', onclick: () => { wrap.classList.remove('open'); row.style.transform = ''; patchConv(c, { status: c.status === 'closed' ? 'open' : 'closed' }); } }, icon('check'), c.status === 'closed' ? 'Mở lại' : 'Đóng'));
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
    const input = h('input', { autocomplete: 'off', id: 'search', name: 'search', type: 'search', placeholder: 'Tìm khách hàng, số điện thoại…', value: S.q,
      oninput: (e) => {
        S.q = e.target.value;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(async () => { try { await loadConvs(); renderList(); } catch (x) { fail(x); } }, 250);
      } });
    head = h('div', { class: 'list-head' }, h('div', { class: 'search' }, icon('search'), input));
    col.replaceChildren(head, h('div', { class: 'chips', id: 'chips' }), h('div', { class: 'convs', id: 'convs' }));
  }
  const chips = document.getElementById('chips');
  chips.replaceChildren(...FILTERS.map(([k, label]) => h('button', {
    class: 'chip' + (S.filter === k ? ' on' : ''),
    onclick: async () => { S.filter = k; try { await loadConvs(); renderList(); } catch (x) { fail(x); } },
  }, label)));
  const box = document.getElementById('convs');
  const hitRows = S.hits.length ? [h('div', { class: 'stitle hits-title' }, `Tin nhắn có "${S.q.trim()}" (${S.hits.length}${S.hits.length >= 40 ? '+' : ''})`),
    ...S.hits.map((m) => h('div', { class: 'conv hit', onclick: () => openHit(m, S.q) }, avatar(m),
      h('div', { class: 'meta' },
        h('div', { class: 'top' }, h('span', { class: 'name' }, m.customer_name), h('span', { class: 'time' }, fmtTime(m.created_at))),
        h('div', { class: 'bot' }, h('span', { class: 'last' }, m.direction === 'out' ? 'Bạn: ' : '', ...hl(m.text, S.q, true))))))] : [];
  if (!S.convs.length && !hitRows.length) {
    box.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'big' }, icon('message-circle')),
      S.q ? 'Không tìm thấy kết quả' : 'Chưa có tin nhắn nào',
      h('div', { class: 'small' }, S.q ? 'Thử đổi từ khóa khác' : 'Khi khách nhắn tin, hội thoại sẽ xuất hiện ở đây')));
    return;
  }
  if (S.q && S.convs.length) box.replaceChildren(h('div', { class: 'stitle hits-title' }, `Hội thoại (${S.convs.length})`));
  else box.replaceChildren();
  box.append(...S.convs.map((c) => rowWrap(c, h('div', {
    class: `conv${c.id === S.active ? ' on' : ''}${c.unread ? ' unread' : ''}`, onclick: () => openConv(c.id),
  }, avatar(c),
  h('div', { class: 'meta' },
    h('div', { class: 'top' }, h('span', { class: 'name' }, c.customer_name), h('span', { class: 'time' }, fmtTime(c.last_message_at))),
    h('div', { class: 'bot' }, h('span', { class: 'last' }, c.last_text || '…'),
      c.pinned ? icon('pin', 'pinico') : null,
      c.unread ? h('span', { class: 'badge' }, c.unread > 99 ? '99+' : c.unread) : null),
    (() => {
      const w = waitInfo(c);
      const tags = [c.assignee_name ? h('span', { class: 'mini' }, icon('user'), ' ' + c.assignee_name) : (c.status === 'open' ? h('span', { class: 'mini warn' }, 'Chưa giao') : null)];
      if (w) tags.unshift(h('span', { class: `mini ${w.level}` }, icon('clock'), ' ' + w.text));
      return h('div', { class: 'minis' }, ...tags);
    })())))), ...hitRows);
}


/* ---------- Khung chat ---------- */

async function openConv(id) {
  S.view = 'chats'; S.active = id; S.msgs = []; S.noMore = false; S.notesAll = false; S.editNote = null; S.editing = null; S.find = null; S.hl = ''; S.sysOpen = new Set(); S.newBelow = 0;
  S.pending = []; S.replyTo = null;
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
    main.replaceChildren(h('div', { class: 'nochat' }, h('div', {},
      h('img', { src: '/icons/icon-192.png', alt: '' }),
      h('h2', {}, 'Chào mừng đến với OminiChat'),
      h('div', {}, 'Chọn một cuộc trò chuyện để bắt đầu trả lời khách hàng'))));
    return;
  }
  const ta = h('textarea', { autocomplete: 'off', rows: 1, placeholder: 'Tin nhắn (gõ / để chọn mẫu)', id: 'ta', name: 'message',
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
  const sendBtn = h('button', { class: 'send', id: 'sendbtn', title: 'Gửi', disabled: true, onclick: send, html: svg('send') });
  const composer = h('div', { class: 'composer', id: 'composer' },
    h('div', { id: 'replybar' }), h('div', { id: 'linkbar' }), h('div', { id: 'pending', class: 'pending' }),
    h('div', { class: 'compose-row' },
      h('div', { class: 'popover', id: 'tplpop', hidden: true }), h('div', { class: 'popover emoji', id: 'emojipop', hidden: true }),
      h('div', { class: 'ctools' },
        h('button', { class: 'icon-btn c-emoji', title: 'Biểu tượng cảm xúc', onclick: toggleEmoji, html: svg('smile') }),
        h('button', { class: 'icon-btn c-image', title: 'Gửi ảnh', onclick: () => { fileInput.accept = 'image/*'; fileInput.click(); fileInput.accept = FILE_ACCEPT; }, html: svg('image') }),
        h('button', { class: 'icon-btn c-file', title: 'Đính kèm ảnh/tệp', onclick: () => fileInput.click(), html: svg('paperclip') }),
        h('button', { class: 'icon-btn c-tpl', title: 'Tin nhắn mẫu (hoặc gõ /)', onclick: toggleTemplates, html: svg('file-text') })),
      h('div', { class: 'cinput' }, ta, sendBtn), fileInput));
  const chatMain = h('div', { class: 'chat-main',
    ondragover: (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); chatMain.classList.add('drop'); } },
    ondragleave: (e) => { if (e.target === chatMain) chatMain.classList.remove('drop'); },
    ondrop: (e) => { e.preventDefault(); chatMain.classList.remove('drop'); [...(e.dataTransfer?.files || [])].forEach(addFile); } },
  h('div', { class: 'chat-head', id: 'head' }), h('div', { class: 'findbar', id: 'findbar', 'aria-hidden': 'true' }), h('div', { class: 'findnav', id: 'findnav', 'aria-hidden': 'true' }), h('div', { class: 'pinbar', id: 'pinbar', hidden: true }), h('div', { class: 'msgs', id: 'msgs', onscroll: (e) => edgeLines(e.currentTarget) }), composer);
  main.replaceChildren(h('div', { class: 'chat' }, chatMain, h('aside', { class: 'info', id: 'info', hidden: !S.infoOpen })));
  renderHead(); renderMessages(true); renderInfo(); renderPending(); renderReplyBar(); renderFind(); 
}

/* ----- Tìm trong hội thoại đang mở ----- */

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
  const input = h('input', { id: 'findin', name: 'find', type: 'search', autocomplete: 'off', enterkeyhint: 'search', placeholder: 'Tìm tin nhắn văn bản', value: f.q,
    oninput: (e) => { f.q = e.target.value; clearTimeout(findTimer); findTimer = setTimeout(runFind, 220); },
    onkeydown: (e) => {
      if (e.key === 'Enter') { e.preventDefault(); stepFind(e.shiftKey ? 1 : -1); }
      else if (e.key === 'Escape') toggleFind(false);
    } });
  const step = (cls) => [
    h('button', { class: 'icon-btn ' + cls, title: 'Kết quả cũ hơn (Enter)', html: svg('chevron-up'), onclick: () => stepFind(1) }),
    h('button', { class: 'icon-btn ' + cls, title: 'Kết quả mới hơn (Shift+Enter)', html: svg('chevron-down'), onclick: () => stepFind(-1) })];
  bar.replaceChildren(
    h('button', { class: 'icon-btn fback', title: 'Đóng tìm kiếm', html: svg('chevron-left'), onclick: () => toggleFind(false) }),
    input, h('span', { class: 'cnt findcnt' }), ...step('fdesk'),
    h('button', { class: 'icon-btn fdesk', title: 'Đóng tìm kiếm', html: svg('x'), onclick: () => toggleFind(false) }));
  nav.replaceChildren(h('span', { class: 'cnt findcnt' }), h('span', { class: 'grow' }), ...step('fmob'));
  updateFindCount();
}
function updateFindCount() {
  const f = S.find;
  if (!f) return;
  const t = norm(f.q).trim().length < 2 ? '' : f.hits.length ? `${f.i + 1}/${f.hits.length}` : 'Không có kết quả';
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
  const presence = typing.length ? h('span', { class: 'presence typing' }, icon('pen-line'), ` ${typing.map((u) => u.name).join(', ')} đang soạn tin…`)
    : others.length ? h('span', { class: 'presence' }, icon('eye'), ` ${others.map((u) => u.name).join(', ')} đang xem`) : null;
  head.replaceChildren(
    h('button', { class: 'icon-btn back', title: 'Quay lại', html: svg('chevron-left'), onclick: () => { S.active = null; wsSend({ type: 'view', id: null }); applyMobileClass(); renderList(); renderChat(); } }),
    avatar(c, true),
    h('div', { class: 'who' }, h('b', {}, c.customer_name),
      h('span', {}, `${CH_NAME[c.channel_type] || c.channel_type} · ${c.assignee_name ? 'Phụ trách: ' + c.assignee_name : 'Chưa có người phụ trách'}${c.status === 'closed' ? ' · Đã đóng' : ''}`),
      presence),
    h('button', { class: 'icon-btn', title: 'Tìm trong hội thoại', html: svg('search'), onclick: () => toggleFind() }),
    h('button', { class: 'icon-btn', title: 'Thông tin khách & ghi chú nội bộ', html: svg('info'),
      onclick: () => { S.infoOpen = !S.infoOpen; document.getElementById('info').hidden = !S.infoOpen; renderInfo(); } }));
  renderPinBar();
}
/** Thanh tin ghim dưới tiêu đề chat: hiện tin ghim mới nhất. Nhiều tin thì có nút "+N ghim" mở danh sách NỔI phía trên khung chat (không đẩy tin nhắn xuống). */
function renderPinBar() {
  const bar = document.getElementById('pinbar'), c = byId(S.active);
  if (!bar) return;
  const pins = c?.pins || [];
  bar.hidden = !pins.length;
  if (!pins.length) { bar.replaceChildren(); S.pinsOpen = false; return; }
  if (pins.length < 2) S.pinsOpen = false;
  const menu = (p) => moreMenu('Tùy chọn tin ghim', [
    { label: 'Mở bảng tin', icon: 'layout-list', run: () => { S.pinsOpen = false; renderPinBar(); openBoard(); } },
    { label: 'Đến tin nhắn', icon: 'forward', run: () => { S.pinsOpen = false; renderPinBar(); gotoMsg(p.id); } },
    { label: 'Bỏ ghim', icon: 'pin', danger: true, run: () => patchConv(c, { unpin_message: p.id }) }]);
  const open = !!S.pinsOpen && pins.length > 1;
  const top = h('div', { class: 'pinrow' }, icon('pin'),
    h('button', { type: 'button', class: 'pintext', onclick: () => gotoMsg(pins[0].id) }, pins.length === 1 ? h('b', {}, 'Tin nhắn đã ghim') : null, h('span', {}, pins[0].text || '[Ảnh/Tệp]')),
    pins.length > 1 ? h('button', { type: 'button', class: 'chip sm', 'aria-expanded': String(open), onclick: () => { S.pinsOpen = !S.pinsOpen; renderPinBar(); } }, `+${pins.length - 1} ghim`, icon(open ? 'chevron-up' : 'chevron-down')) : null,
    menu(pins[0]));
  const panel = open ? h('div', { class: 'pinpanel' },
    h('div', { class: 'pinphead' }, h('b', {}, `Danh sách ghim (${pins.length})`), h('button', { type: 'button', class: 'linkbtn', onclick: () => { S.pinsOpen = false; renderPinBar(); } }, 'Thu gọn', icon('chevron-up'))),
    ...pins.map((p) => h('div', { class: 'pinrow' }, h('span', { class: 'pinsp' }),
      h('button', { type: 'button', class: 'pintext', onclick: () => { S.pinsOpen = false; renderPinBar(); gotoMsg(p.id); } }, h('b', {}, p.from === 'customer' ? c.customer_name : p.user_name || 'Nhân viên'), h('span', {}, p.text || '[Ảnh/Tệp]')), menu(p))),
    h('button', { type: 'button', class: 'pinall', onclick: () => { S.pinsOpen = false; renderPinBar(); openBoard(); } }, 'Xem tất cả ở bảng tin', icon('chevron-right'))) : null;
  bar.replaceChildren(top, ...(panel ? [panel] : []));
}

const fmtSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

function attNodes(list) {
  return list.map((a) => a.image
    ? h('img', { class: 'att-img', src: a.url, alt: a.name, loading: 'lazy', width: 240, height: 180, onclick: () => lightbox(a.url) })
    : h('a', { class: 'att-file', href: a.url, download: a.name, target: '_blank', rel: 'noopener' },
      icon('file'), h('span', { class: 'grow' }, h('b', {}, a.name), h('small', {}, fmtSize(a.size)))));
}

function lightbox(url) {
  const close = () => { box.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const box = h('div', { class: 'lightbox', onclick: close }, h('img', { src: url, alt: '' }),
    h('button', { class: 'icon-btn', title: 'Đóng', html: svg('x'), onclick: close }));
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
/** Chuyển tiếp: chọn hội thoại đích, nội dung được đưa vào ô soạn tin để nhân viên xem lại rồi mới gửi. */
function forwardMenu(m, anchor) {
  const list = S.convs.filter((c) => c.id !== m.conversation_id).slice(0, 40);
  if (!list.length) return toast('Chưa có hội thoại khác để chuyển tiếp');
  openPopup(anchor, list.map((c) => ({ label: c.customer_name, icon: 'user' })), { onPick: async (i) => {
    closeDd(); await openConv(list[i].id);
    const ta = document.getElementById('ta'); if (!ta) return;
    ta.value = m.text; autosize(ta); updateSend(); ta.focus();
    toast('Đã chép vào ô soạn tin, kiểm tra rồi bấm gửi');
  } });
}
const ageMin = (m) => (Date.now() - m.created_at) / 60000;
/** Quyền sửa / thu hồi một tin: chỉ kênh website, khách chưa nhận, trong thời gian cho phép (cài đặt do admin đặt). */
function msgRights(m) {
  const conv = byId(S.active), L = S.me.limits || {};
  const base = m.direction === 'out' && !m.recalled_at && !m.seen_at && conv?.channel_type === 'web' && m.id > 0;
  const mine = m.user_id === S.me.id, mgr = S.me.role !== 'agent';
  return { edit: base && mine && L.edit_minutes > 0 && ageMin(m) < L.edit_minutes && !m.attachments?.length,
    recall: base && (mine || mgr) && L.recall_minutes > 0 && ageMin(m) < L.recall_minutes };
}
/** Hộp thoại dùng chung: tiêu đề + nút đóng, bấm nền / Esc để đóng. */
function openModal(title, ...body) {
  const close = () => { wrap.remove(); document.removeEventListener('keydown', esc, true); };
  const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const wrap = h('div', { class: 'modal', onclick: (e) => { if (e.target === wrap) close(); } },
    h('div', { class: 'modal-box', role: 'dialog', 'aria-label': title },
      h('div', { class: 'modal-head' }, h('b', {}, title), h('button', { class: 'icon-btn', title: 'Đóng', html: svg('x'), onclick: close })),
      h('div', { class: 'modal-body' }, ...body)));
  document.addEventListener('keydown', esc, true);
  document.body.append(wrap);
  return close;
}
/** "Thông tin tin nhắn" như Zalo: xem lại tin, người gửi, giờ gửi, khách đã nhận chưa. */
function msgDetails(m) {
  const conv = byId(S.active), mine = m.direction === 'out';
  const who = mine ? (m.user_name || 'Tin tự động') : (conv?.customer_name || 'Khách');
  const row = (k, v) => h('div', { class: 'drow' }, h('span', {}, k), h('b', {}, v));
  const status = !mine ? null : conv?.channel_type !== 'web' ? 'Kênh này không báo đã đọc' : m.seen_at ? `Đã nhận lúc ${fmtClock(m.seen_at)}` : 'Chưa nhận (khách chưa mở khung chat)';
  openModal('Thông tin tin nhắn',
    h('div', { class: 'dmsg' }, mine ? null : initial(who), h('div', { class: 'bubble' + (mine ? ' out' : '') }, h('div', { class: 'dwho' }, who),
      h('div', { class: 'txt' }, m.recalled_at ? 'Tin nhắn đã được thu hồi' : m.text || (m.attachments?.length ? '[Ảnh/Tệp]' : '')),
      h('div', { class: 'dtime' }, `${fmtDay(m.created_at)} • ${fmtClock(m.created_at)}`))),
    h('div', { class: 'dlist' }, row('Kênh', conv?.channel_name || ''), row('Người gửi', who), row('Gửi lúc', `${fmtClock(m.created_at)} · ${fmtDay(m.created_at)}`),
      status && row('Trạng thái', status), m.edited_at && row('Đã sửa lúc', fmtClock(m.edited_at))));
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
    S.editing = null; ta.value = ''; autosize(ta); renderReplyBar(); renderMessages(false); updateSend(); toast('Đã sửa tin nhắn');
  } catch (x) { fail(x); }
}
async function recallMsg(m) {
  if (!confirm('Thu hồi tin nhắn này? Khách sẽ không còn thấy nó.')) return;
  try { const r = await api(`/messages/${m.id}/recall`, { method: 'POST' }); S.msgs = S.msgs.map((x) => (x.id === r.message.id ? r.message : x)); renderMessages(false); toast('Đã thu hồi'); } catch (x) { fail(x); }
}
async function reloadMsgs() {
  const r = await api(`/conversations/${S.active}/messages`); S.msgs = r.messages; renderMessages(true);
}
/** Menu thao tác trên một tin nhắn: nhấp chuột phải (máy tính) hoặc nhấn giữ (điện thoại). */
function msgMenu(m, anchor) {
  const c = byId(S.active), rt = msgRights(m);
  const acts = [{ label: 'Trả lời', icon: 'reply', run: () => setReply(m) }];
  if (m.text) {
    acts.push({ label: 'Chuyển tiếp', icon: 'forward', run: () => setTimeout(() => forwardMenu(m, anchor), 0) });
    acts.push({ label: 'Sao chép', icon: 'copy', run: async () => { try { await navigator.clipboard.writeText(m.text); toast('Đã sao chép'); } catch { toast('Không sao chép được', true); } } });
    const pinned = (c?.pins || []).some((p) => p.id === m.id);
    acts.push({ label: pinned ? 'Bỏ ghim tin nhắn' : 'Ghim tin nhắn', icon: 'pin', sep: true, run: () => patchConv(c, pinned ? { unpin_message: m.id } : { pin_message: m.id }) });
    acts.push({ label: 'Chuyển thành ghi chú nội bộ', icon: 'sticky-note', run: async () => {
      try { await api(`/conversations/${m.conversation_id}/messages`, { method: 'POST', body: { text: m.text, note: true } }); toast('Đã thêm vào ghi chú nội bộ'); } catch (x) { fail(x); }
    } });
  }
  acts.push({ label: 'Xem chi tiết', icon: 'info', sep: true, run: () => msgDetails(m) });
  if (rt.edit) acts.push({ label: 'Sửa tin nhắn', icon: 'pencil', sep: true, run: () => startEdit(m) });
  if (rt.recall) acts.push({ label: 'Thu hồi tin nhắn', icon: 'undo-2', danger: true, sep: !rt.edit, run: () => recallMsg(m) });
  openPopup(anchor, acts, { onPick: (i) => { closeDd(); acts[i].run(); } });
}
function emojiRow(m) {
  const mine = m.reactions?.[S.me.id];
  return h('div', { class: 'emoji-row', role: 'group', 'aria-label': 'Cảm xúc' }, ...REACTIONS.map((e) => h('button', { type: 'button', class: 'emo' + (mine === e ? ' on' : ''), title: e, onclick: () => { closeDd(); react(m, e); } }, e)));
}
/** Nút 👍 cạnh tin nhắn (như Zalo): bấm ra thanh cảm xúc, không cần nhấn giữ. */
function reactPill(m, anchor) { openPopup(anchor, [], { onPick: () => {}, head: emojiRow(m) }); }
function bindMsgMenu(el, m) {
  el.addEventListener('contextmenu', (e) => { if (e.target.closest('a, img')) return; e.preventDefault(); msgMenu(m, el); });
  let timer = null, x0 = 0, y0 = 0;
  const stop = () => { clearTimeout(timer); timer = null; };
  el.addEventListener('touchstart', (e) => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; stop(); timer = setTimeout(() => { timer = null; navigator.vibrate?.(8); msgMenu(m, el); }, 450); }, { passive: true });
  el.addEventListener('touchmove', (e) => { const t = e.touches[0]; if (Math.abs(t.clientX - x0) > 8 || Math.abs(t.clientY - y0) > 8) stop(); }, { passive: true });
  el.addEventListener('touchend', stop); el.addEventListener('touchcancel', stop);
}

/** Hội thoại có từ 2 nhân viên trở lên đã trả lời: hiện tên người gửi trên mỗi cụm tin (chỉ nội bộ, khách không thấy). */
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
          h('b', {}, m.reply.direction === 'in' ? byId(S.active)?.customer_name || 'Khách' : (m.reply.user_name || 'Nhân viên')),
          h('span', {}, m.reply.text || '…')),
        m.attachments?.length ? h('div', { class: 'atts' }, ...attNodes(m.attachments)) : null,
        recalled && h('div', { class: 'txt' }, 'Tin nhắn đã được thu hồi'),
        hasText && h('div', { class: 'txt' }, ...(S.hl ? hl(m.text, S.hl) : typeof linkNodes === 'function' ? linkNodes(m.text) : [m.text]))),
      !recalled && m.id > 0 && h('div', { class: 'acts' },
        h('button', { class: 'act', title: 'Trả lời', html: svg('reply'), onclick: () => setReply(m) }),
        hasText && h('button', { class: 'act', title: 'Chuyển tiếp', html: svg('forward'), onclick: (e) => forwardMenu(m, e.currentTarget) }),
        h('button', { class: 'act', title: 'Khác', html: svg('ellipsis'), onclick: (e) => { e.stopPropagation(); msgMenu(m, e.currentTarget); } }))),
    !groupedWithNext && h('div', { class: 'tm' + (m.status === 'failed' ? ' fail' : '') },
      h('span', { class: 'pillt' }, m.status === 'failed' ? `${fmtClock(m.created_at)} · Gửi lỗi` : fmtClock(m.created_at) + (m.edited_at && m.direction === 'out' ? ' · Đã sửa' : '')),
      null,
      m.direction === 'out' && m.user_name ? h('span', { class: 'pillt by' }, 'Được gửi bởi ', h('b', {}, m.user_name)) : null));
  const bub = node.querySelector('.bubble');
  if (bub && m.id > 0 && !recalled) bindMsgMenu(bub, m);
  if (bub && hasText && !recalled && typeof bubblePreview === 'function') bubblePreview(bub, m.text);
  if (recalled) node.querySelector('.act')?.remove();
  const rc = {}; Object.values(m.reactions || {}).forEach((e) => { rc[e] = (rc[e] || 0) + 1; });
  const reactBtn = (cls) => h('button', { type: 'button', class: 'reactbtn ' + cls, title: 'Thả cảm xúc', html: svg('thumbs-up'), onclick: (e) => reactPill(m, e.currentTarget) });
  if (!recalled && m.id > 0) {
    if (Object.keys(rc).length) {
      const mineR = m.reactions?.[S.me.id];
      node.querySelector('.row-act')?.after(h('div', { class: 'reacts' }, ...Object.entries(rc).map(([e, n]) => h('button', { type: 'button', class: 'react' + (mineR === e ? ' on' : ''), title: 'Bấm để thả/bỏ cảm xúc', onclick: () => react(m, e) }, e, n > 1 ? String(n) : '')), reactBtn('inline')));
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
  if (!el) return toast('Tin nhắn gốc nằm ở phần cũ hơn, hãy bấm "Xem tin nhắn cũ hơn"');
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1400);
}

/* Đường kẻ mảnh ở đầu/chân chỉ hiện khi còn tin nhắn bị cuộn khuất phía sau */
/** Nút "xuống tin mới nhất": chỉ hiện khi đang cuộn lên xa, kèm số tin khách mới đến trong lúc đó. */
function jumpBtn() {
  if (!S.jb) S.jb = h('button', { type: 'button', class: 'tolatest', title: 'Xuống tin mới nhất', hidden: true,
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

/** Dựng các nút DOM cho shown[from..to] (gồm vạch ngày và cụm dòng hệ thống gộp). */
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
        if (open) { frag.append(...run.map((x) => h('div', { class: 'sys' }, x.text)), h('button', { type: 'button', class: 'sys sysbtn', onclick: toggle }, 'Thu gọn', icon('chevron-up'))); }
        else frag.append(h('button', { type: 'button', class: 'sys sysbtn', onclick: toggle }, `${run[run.length - 1].text} · +${run.length - 1} hoạt động`, icon('chevron-down')));
        i = j; continue;
      }
    }
    frag.append(msgNode(m, shown[i - 1], shown[i + 1]));
  }
  return frag;
}
const visibleMsgs = () => S.msgs.filter((x) => x.direction !== 'note');

/** Nút/mốc đầu danh sách: hiện khi còn tin cũ; trình quan sát tự tải khi mốc này lọt vào tầm nhìn. */
function olderChip() {
  const chip = h('button', { class: 'chip olderchip', type: 'button', onclick: loadOlder }, 'Xem tin nhắn cũ hơn');
  const box = document.getElementById('msgs');
  if (S.ioBox !== box) { S.io?.disconnect(); S.ioBox = box; S.io = new IntersectionObserver((ents) => { if (ents.some((x) => x.isIntersecting)) scheduleOlder(); }, { root: box, rootMargin: '160px 0px 0px 0px' }); }
  S.io.disconnect(); S.io.observe(chip);
  return chip;
}
/** Giãn cách tối thiểu 400ms giữa hai lần tự tải để kéo nhanh không dồn yêu cầu. */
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

/** Thêm tin cũ lên đầu mà KHÔNG dựng lại cả danh sách: chỉ bỏ phần đầu (đến tin thường đầu tiên, vì nhóm tin/vạch ngày có thể đổi) rồi dựng đoạn mới + phần bỏ đó. */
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
  // Trình duyệt có neo cuộn (Chrome/Firefox) tự giữ vị trí đọc; nơi không có (Safari) thì bù tay.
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

/* ----- Trả lời trích dẫn ----- */

function setReply(m) {
  S.replyTo = m; renderReplyBar();
  document.getElementById('ta')?.focus();
}

function renderReplyBar() {
  const bar = document.getElementById('replybar');
  if (!bar) return;
  if (S.editing) {
    bar.replaceChildren(h('div', { class: 'replybar' }, icon('pencil'), h('div', { class: 'grow' }, h('b', {}, 'Đang sửa tin nhắn'), h('span', {}, S.editing.text)),
      h('button', { class: 'icon-btn', title: 'Hủy sửa', html: svg('x'), onclick: () => { S.editing = null; const t = document.getElementById('ta'); t.value = ''; autosize(t); renderReplyBar(); updateSend(); } })));
    return;
  }
  const m = S.replyTo;
  if (!m) { bar.replaceChildren(); return; }
  const who = m.direction === 'in' ? byId(S.active)?.customer_name || 'Khách' : (m.user_name || 'Nhân viên');
  bar.replaceChildren(h('div', { class: 'replybar' },
    icon('reply'), h('div', { class: 'grow' }, h('b', {}, `Trả lời ${who}`), h('span', {}, m.text || (m.attachments?.length ? '[Ảnh/Tệp]' : ''))),
    h('button', { class: 'icon-btn', title: 'Hủy', html: svg('x'), onclick: () => { S.replyTo = null; renderReplyBar(); } })));
}

/* ----- Tệp đính kèm ----- */

async function addFile(file) {
  if (file.size > 10 * 1024 * 1024) return toast(`"${file.name}" lớn hơn 10 MB`, true);
  if (S.pending.length >= 5) return toast('Mỗi tin nhắn tối đa 5 tệp', true);
  const item = { name: file.name, uploading: true };
  S.pending.push(item);
  renderPending();
  try {
    const res = await fetch('/api/upload', { method: 'POST', credentials: 'same-origin',
      headers: { 'X-Filename': encodeURIComponent(file.name || 'anh.png'), 'Content-Type': 'application/octet-stream' }, body: file });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Lỗi ${res.status}`);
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
    h('span', { class: 'pn' }, p.uploading ? 'Đang tải…' : p.name),
    h('button', { title: 'Bỏ tệp', onclick: () => { S.pending = S.pending.filter((x) => x !== p); renderPending(); }, html: svg('x') }))));
  updateSend();
}

let sending = false;
/** Gửi tin xong luôn cuộn xuống tin mới nhất (kể cả đang đọc tin cũ ở trên). */
function toBottom() {
  const box = document.getElementById('msgs'); if (!box) return;
  S.newBelow = 0; box.scrollTop = box.scrollHeight;
  requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; edgeLines(box); }); // sau khi ảnh/xem trước link dựng xong
}
async function postOut(u) {
  try {
    const r = await api(`/conversations/${u.conv}/messages`, { method: 'POST', body: { text: u.text, attachments: u.ids, reply_to: u.replyTo?.id } });
    if (S.active === u.conv && !S.msgs.some((m) => m.id === r.message.id)) S.msgs.push(r.message);
    if (S.active === u.conv) { renderMessages(true); toBottom(); }
    if (r.error) toast('Không gửi được tới khách: ' + r.error, true);
  } catch (e) {
    fail(e);
    const ta = document.getElementById('ta');
    if (S.active === u.conv && ta && !ta.value) { ta.value = u.text; autosize(ta); updateSend(); }
  }
}
function send() {
  const ta = document.getElementById('ta');
  const text = ta.value.trim();
  const ready = S.pending.filter((p) => p.id && !p.uploading);
  if ((!text && !ready.length) || !S.active || S.pending.some((p) => p.uploading)) return;
  if (S.editing) { saveEdit(ta, text); return; }
  const u = { conv: S.active, text, ids: ready.map((p) => p.id), replyTo: S.replyTo };
  ta.value = ''; autosize(ta); S.pending = []; S.replyTo = null;
  renderPending(); renderReplyBar(); updateSend(); ta.focus();
  toBottom();
  postOut(u);
}

/* ----- Tin nhắn mẫu & emoji ----- */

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

/* Gõ "/" ở đầu ô soạn để chọn nhanh tin nhắn mẫu (mũi tên + Enter/Tab, hoặc chạm). */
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
  if (!S.templates.length) { toast('Chưa có tin nhắn mẫu. Thêm trong Cài đặt.'); return; }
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

/* ---------- Thông tin khách hàng ---------- */

const NOTES_PREVIEW = 3;

function noteRow(m) {
  const mine = m.user_id === S.me.id || S.me.role !== 'agent';
  const meta = `${m.user_name || 'Nhân viên'} · ${fmtDay(m.created_at)} ${fmtClock(m.created_at)}${m.edited_at ? ' · đã sửa' : ''}`;
  if (S.editNote === m.id) {
    const ta = h('textarea', { autocomplete: 'off', name: `note${m.id}_text`, rows: 3, value: m.text, maxLength: 2000 });
    const save = async () => {
      try {
        const r = await api(`/messages/${m.id}`, { method: 'PATCH', body: { text: ta.value } });
        S.msgs = S.msgs.map((x) => (x.id === m.id ? r.message : x)); S.editNote = null; renderInfo(); toast('Đã lưu ghi chú');
      } catch (x) { fail(x); }
    };
    return h('div', { class: 'srow notesrow' }, h('span', { class: 'sico' }, icon('sticky-note')),
      h('div', { class: 'grow stack' }, ta, h('div', { class: 'btn-row' },
        h('button', { class: 'btn', onclick: save }, 'Lưu'),
        h('button', { class: 'btn ghost', onclick: () => { S.editNote = null; renderInfo(); } }, 'Hủy'))));
  }
  return h('div', { class: 'srow notesrow' }, h('span', { class: 'sico' }, icon('sticky-note')),
    h('div', { class: 'grow' }, h('div', { class: 'st nt' }, m.text), h('div', { class: 'ss' }, meta)),
    mine ? h('div', { class: 'row-tools' }, moreMenu('Tùy chọn ghi chú', [
      { label: 'Sửa ghi chú', icon: 'pencil', run: () => { S.editNote = m.id; renderInfo(); } },
      { label: 'Xóa ghi chú', icon: 'trash-2', danger: true, run: async () => {
        if (!confirm('Xóa ghi chú này?')) return;
        try { await api(`/messages/${m.id}`, { method: 'DELETE' }); S.msgs = S.msgs.filter((x) => x.id !== m.id); renderInfo(); toast('Đã xóa ghi chú'); } catch (x) { fail(x); }
      } }])) : null);
}

function notesSection(c) {
  const notes = S.msgs.filter((m) => m.direction === 'note').reverse();
  const ta = h('textarea', { autocomplete: 'off', id: 'note-new', name: 'internal_note', rows: 2, placeholder: 'Ghi chú chỉ nhân viên thấy (khách không thấy)…' });
  const add = async () => {
    const text = ta.value.trim(); if (!text) return;
    try {
      const r = await api(`/conversations/${c.id}/messages`, { method: 'POST', body: { text, note: true } });
      if (!S.msgs.some((m) => m.id === r.message.id)) S.msgs.push(r.message);
      renderInfo(); toast('Đã thêm ghi chú');
    } catch (x) { fail(x); }
  };
  return section(`Ghi chú nội bộ (${notes.length})`,
    ...(S.notesAll ? notes : notes.slice(0, NOTES_PREVIEW)).map((m) => noteRow(m)),
    notes.length > NOTES_PREVIEW ? h('button', { class: 'srow link more', onclick: () => { S.notesAll = !S.notesAll; renderInfo(); } },
      h('div', { class: 'grow st' }, S.notesAll ? 'Thu gọn' : `Xem tất cả ${notes.length} ghi chú`), icon(S.notesAll ? 'chevron-down' : 'chevron-right', 'chev' + (S.notesAll ? ' up' : ''))) : null,
    h('div', { class: 'fold-body stack pad' }, ta, h('div', { class: 'btn-row' }, h('button', { class: 'btn ghost', onclick: add }, 'Thêm ghi chú'))));
}

function renderInfo() {
  const box = document.getElementById('info');
  const c = byId(S.active);
  if (!box || box.hidden || !c) return;
  const name = h('input', { autocomplete: 'off', id: 'cu-name', name: 'customer_name', value: c.customer_name });
  const phone = h('input', { autocomplete: 'off', id: 'cu-phone', name: 'phone', value: c.phone, type: 'tel' });
  const note = h('textarea', { autocomplete: 'off', id: 'cu-note', name: 'note', rows: 3, value: c.note });
  const assignee = dropdown({ id: 'cu-assignee', name: 'assignee', value: c.assignee_id ?? '',
    options: [['', '— Chưa giao —'], ...S.users.filter((u) => u.active !== false).map((u) => [String(u.id), `${u.name}${u.id === S.me.id ? ' (tôi)' : ''}`])],
    onchange: async (e) => {
      try {
        const v = e.target.value;
        const r = await api(`/conversations/${c.id}/assign`, { method: 'POST', body: { user_id: v ? Number(v) : null } });
        mergeConv(r.conversation); renderList(); renderHead(); toast('Đã cập nhật người phụ trách');
      } catch (x) { fail(x); renderInfo(); }
    } });
  const tagInput = h('input', { autocomplete: 'off', id: 'cu-tag', name: 'tag', placeholder: 'Thêm nhãn rồi nhấn Enter',
    onkeydown: async (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const v = tagInput.value.trim(); if (!v) return;
      await saveTags([...c.tags, v]);
    } });
  const saveTags = async (tags) => {
    try { mergeConv((await api(`/conversations/${c.id}`, { method: 'PATCH', body: { tags } })).conversation); renderInfo(); renderList(); } catch (x) { fail(x); }
  };
  const closeBtn = navBar('Thông tin khách', () => { S.infoOpen = false; box.hidden = true; });
  const tagsField = h('div', { class: 'field' }, h('span', {}, 'Nhãn'),
    c.tags.length ? h('div', { class: 'tags' }, ...c.tags.map((t) => h('span', { class: 'tag' }, t,
      h('button', { title: 'Xóa nhãn', onclick: (ev) => { ev.preventDefault(); saveTags(c.tags.filter((x) => x !== t)); } }, '×')))) : null,
    tagInput);
  const closed = c.status === 'closed';
  const isec = (title, ...kids) => h('div', { class: 'sgroup' }, h('h2', { class: 'stitle' }, title), h('div', { class: 'isec stack' }, ...kids));
  box.replaceChildren(
    closeBtn,
    h('div', { class: 'profile' }, avatar(c), h('div', { class: 'pname' }, c.customer_name),
      h('div', { class: 'ss' }, CH_NAME[c.channel_type] || '', ' · ', c.channel_name),
      h('span', { class: 'pill ' + (closed ? 'off' : 'agent') }, closed ? 'Đã đóng' : 'Đang mở')),
    isec('Thông tin khách',
      h('label', { class: 'field' }, h('span', {}, 'Tên khách'), name),
      h('label', { class: 'field' }, h('span', {}, 'Số điện thoại'), phone),
      h('label', { class: 'field' }, h('span', {}, 'Ghi chú về khách'), note),
      h('button', { class: 'btn full', onclick: async () => {
        try { mergeConv((await api(`/customers/${c.customer_id}`, { method: 'PATCH', body: { name: name.value, phone: phone.value, note: note.value } })).conversation); renderList(); renderHead(); renderInfo(); toast('Đã lưu'); } catch (x) { fail(x); }
      } }, 'Lưu thông tin')),
    isec('Phân loại',
      h('label', { class: 'field' }, h('span', {}, 'Người phụ trách'), assignee),
      tagsField),
    notesSection(c),
    h('button', { class: 'btn ghost full', onclick: async () => {
      try { mergeConv((await api(`/conversations/${c.id}`, { method: 'PATCH', body: { status: closed ? 'open' : 'closed' } })).conversation); renderList(); renderHead(); renderInfo(); } catch (x) { fail(x); }
    } }, closed ? 'Mở lại hội thoại' : 'Đóng hội thoại'));
  if (typeof infoExtras === 'function') infoExtras(box, c);
}

/* ---------- Tổng quan ---------- */

function fmtDuration(ms) {
  if (ms == null) return '—';
  const m = Math.round(ms / 60000);
  if (m < 1) return 'dưới 1 phút';
  if (m < 60) return `${m} phút`;
  const hh = Math.floor(m / 60), mm = m % 60;
  return hh >= 24 ? `${Math.round(hh / 24)} ngày` : `${hh} giờ${mm ? ' ' + mm + ' phút' : ''}`;
}

function niceMax(v) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 5, 10].map((k) => k * p).find((x) => x >= v);
}

const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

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
      return h('div', { class: 'col', tabindex: 0, 'aria-label': `${label}: ${d.inbound} tin khách gửi`,
        onmouseenter: (e) => { tip.textContent = `${label} · ${d.inbound} tin khách gửi, ${d.outbound} tin đã trả lời`; tip.hidden = false; const r = e.currentTarget.getBoundingClientRect(), p = cols.getBoundingClientRect(); tip.style.left = Math.min(Math.max(r.left - p.left + r.width / 2, 90), p.width - 90) + 'px'; },
        onmouseleave: () => { tip.hidden = true; }, onfocus: (e) => e.currentTarget.dispatchEvent(new Event('mouseenter')), onblur: () => { tip.hidden = true; } },
      h('div', { class: 'bar' + (isLast ? ' now' : ''), style: `height:${(d.inbound / max) * 100}%` },
        d.inbound && (isLast || d.inbound === Math.max(...st.days.map((x) => x.inbound))) ? h('span', { class: 'bv' }, String(d.inbound)) : null),
      h('div', { class: 'xl' }, h('span', {}, WEEKDAY[dt.getDay()]), h('span', {}, `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}`)));
    }), tip);

  const table = h('table', { class: 'tbl', hidden: true },
    h('thead', {}, h('tr', {}, ...['Ngày', 'Khách gửi', 'Đã trả lời'].map((t) => h('th', {}, t)))),
    h('tbody', {}, ...st.days.map((d) => { const dt = new Date(d.day); return h('tr', {}, h('td', {}, `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}`), h('td', {}, String(d.inbound)), h('td', {}, String(d.outbound))); })));
  const toggle = h('button', { class: 'btn ghost sm', onclick: () => { table.hidden = !table.hidden; cols.hidden = !table.hidden; toggle.textContent = table.hidden ? 'Xem dạng bảng' : 'Xem dạng biểu đồ'; } }, 'Xem dạng bảng');

  const chMax = Math.max(1, ...st.channels.map((c) => c.count));
  const channels = st.channels.length
    ? h('div', { class: 'hbars' }, ...st.channels.map((c) => h('div', { class: 'hrow' }, h('span', { class: 'hl' }, c.name),
      h('div', { class: 'ht' }, h('div', { class: 'hf', style: `width:${(c.count / chMax) * 100}%` })), h('span', { class: 'hv' }, String(c.count)))))
    : h('div', { class: 'muted small' }, 'Chưa có tin nhắn trong 7 ngày qua');

  const agents = h('div', { class: 'slist flush' }, ...st.agents.sort((a, b) => b.replies7d - a.replies7d).map((a) => h('div', { class: 'srow' },
    initial(a.name),
    h('div', { class: 'grow' }, h('div', { class: 'st' }, a.name),
      h('div', { class: 'ss' }, `Phụ trách ${a.open} · `, a.waiting ? h('b', { class: 'warn-text' }, `chờ ${a.waiting}`) : 'chờ 0', ` · đã trả lời ${a.replies7d} (7 ngày)`)),
    h('span', { class: `pill ${a.role}` }, ROLE_NAME[a.role]))));

  pageShell(mine ? 'Tổng quan của bạn' : 'Tổng quan',
    h('div', { class: 'tiles' },
      tile('Đang mở', st.open, 'hội thoại'),
      tile('Cần trả lời', st.waiting, 'khách đang chờ', st.waiting ? 'tone-warn' : ''),
      tile('Chưa giao', st.unassigned, 'chưa có người phụ trách', st.unassigned ? 'tone-info' : ''),
      tile('Hôm nay', st.inToday, `khách gửi · ${st.outToday} đã trả lời`),
      tile('Khách mới hôm nay', st.newToday),
      tile('Phản hồi đầu tiên', fmtDuration(st.medianFirstReplyMs), st.repliedCount ? `trung vị · ${st.repliedCount} hội thoại / 7 ngày` : 'chưa đủ dữ liệu')),
    h('div', { class: 'card' }, h('div', { class: 'row sb' }, h('h2', { style: 'margin:0' }, 'Tin nhắn khách gửi, 7 ngày qua'), toggle), cols, table),
    h('div', { class: 'card' }, h('h2', {}, 'Theo kênh (tin khách gửi, 7 ngày)'), channels),
    section(mine ? 'Công việc của bạn' : 'Theo nhân viên', agents),
    typeof reportCard === 'function' ? reportCard() : null);
}

setInterval(() => { if (S.me && S.view === 'chats' && document.visibilityState === 'visible') renderList(); }, 30000);

/* ---------- Nhân viên ---------- */

function navBar(title, onBack) {
  return h('div', { class: 'navbar' },
    h('button', { class: 'navback', title: 'Quay lại', 'aria-label': 'Quay lại', onclick: onBack }, icon('chevron-left')),
    h('div', { class: 'navtitle' }, title));
}

function pageShell(title, ...cards) {
  const main = document.getElementById('main');
  const sub = S.view === 'settings' && S.sub;
  main.replaceChildren(h('div', { class: 'page' }, sub ? navBar(title, () => { S.sub = null; renderSettings(); }) : null,
    h('div', { class: 'page-inner' }, sub ? null : h('h1', { class: 'ptitle' }, title), ...cards)));
}

async function renderTeam() {
  try { await Promise.all([loadUsers(), loadChannels()]); } catch (e) { return fail(e); }
  const isAdmin = S.me.role === 'admin';
  const chName = (id) => S.channels.find((c) => c.id === id)?.name || '';
  const list = S.users.map((u) => {
    const pill = h('span', { class: `pill ${u.active ? u.role : 'off'}` }, u.active ? ROLE_NAME[u.role] : 'Đã khóa');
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
      isAdmin && h('label', { class: 'field' }, h('span', {}, 'Vai trò'), role),
      isAdmin && u.role === 'agent' && h('label', { class: 'field' }, h('span', {}, 'Số hội thoại đang mở tối đa (0 = không giới hạn)'),
        h('input', { type: 'number', min: 0, max: 500, name: `u${u.id}-maxload`, value: u.max_load || 0, autocomplete: 'off', inputMode: 'numeric', onchange: (e) => patchUser(u.id, { max_load: e.target.value }) })),
      u.role === 'agent' && h('div', { class: 'ss' }, `Trạng thái: ${({ ready: 'Sẵn sàng', busy: 'Bận', off: 'Nghỉ' })[u.status] || 'Sẵn sàng'}`),
      u.role === 'agent' && h('div', { class: 'field' }, h('span', {}, 'Kênh được xử lý hội thoại chưa giao' + (isAdmin ? '' : `: ${u.channel_ids.map(chName).join(', ') || 'chưa có'}`)), isAdmin ? checks : null),
      isAdmin && u.id !== S.me.id && h('div', { class: 'btn-row' },
        h('button', { class: 'btn ghost', onclick: () => resetPassword(u) }, 'Đặt lại mật khẩu'),
        h('button', { class: 'btn ' + (u.active ? 'danger' : 'ghost'), onclick: () => patchUser(u.id, { active: !u.active }) }, u.active ? 'Khóa' : 'Mở khóa'))]);
  });
  const cards = [section(`Đội ngũ (${S.users.length})`, ...list)];
  if (isAdmin) cards.push(newUserCard());
  cards.push(h('p', { class: 'note' },
    h('b', {}, 'Phân quyền: '),
    'Quản trị viên: toàn quyền. Quản lý: xem tất cả hội thoại, giao việc, soạn tin nhắn mẫu. ',
    'Nhân viên: chỉ thấy hội thoại được giao cho mình hoặc hội thoại chưa giao thuộc kênh được cấp quyền.'));
  pageShell('Nhân viên', ...cards);
}

async function patchUser(id, body) {
  try { await api(`/users/${id}`, { method: 'PATCH', body }); toast('Đã cập nhật'); renderTeam(); } catch (e) { fail(e); renderTeam(); }
}
function resetPassword(u) {
  const pw = prompt(`Nhập mật khẩu mới cho ${u.name} (tối thiểu 8 ký tự):`);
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
      toast('Đã thêm nhân viên'); renderTeam();
    } catch (x) { fail(x); }
  } },
  addFold('user', 'Thêm nhân viên',
    h('label', { class: 'field' }, h('span', {}, 'Họ tên'), f.name),
    h('label', { class: 'field' }, h('span', {}, 'Tên đăng nhập (chữ thường, không dấu)'), f.username),
    h('label', { class: 'field' }, h('span', {}, 'Mật khẩu (tối thiểu 8 ký tự)'), f.password),
    h('label', { class: 'field' }, h('span', {}, 'Vai trò'), f.role),
    h('div', { class: 'field' }, h('span', {}, 'Kênh được xử lý (cho Nhân viên)'), checks),
    h('button', { class: 'btn', type: 'submit' }, 'Thêm nhân viên')));
}

/* ---------- Cài đặt ---------- */

const SUBS = {
  account: ['Tài khoản & thông báo', 'bell', () => accountCard()],
  channels: ['Kênh kết nối', 'plug', () => channelsCard()],
  templates: ['Tin nhắn mẫu', 'message-square-text', () => templatesCard()],
};

async function renderSettings() {
  if (S.sub === 'team') return renderTeam();
  try { await Promise.all([loadChannels(), loadTemplates()]); } catch (e) { return fail(e); }
  if (S.sub && SUBS[S.sub]) return pageShell(SUBS[S.sub][0], SUBS[S.sub][2]());
  const go = (key) => { S.sub = key; renderSettings(); };
  const link = (key, ico, title, sub) => h('button', { class: 'srow link', onclick: () => go(key) },
    h('span', { class: 'sico' }, icon(ico)), h('div', { class: 'grow' }, h('div', { class: 'st' }, title), h('div', { class: 'ss' }, sub)), icon('chevron-right', 'chev'));
  const admin = S.me.role === 'admin';
  pageShell('Cài đặt',
    h('div', { class: 'profile' },
      h('div', { class: 'avatar big' }, (S.me.name || '?').trim().charAt(0).toUpperCase()),
      h('div', { class: 'grow' }, h('div', { class: 'pname' }, S.me.name), h('span', { class: `pill ${S.me.role}` }, ROLE_NAME[S.me.role]))),
    h('div', { class: 'slist' },
      link('account', 'bell', SUBS.account[0], 'Thông báo, âm báo, giao diện, mật khẩu'),
      link('team', 'users', 'Nhân viên & phân quyền', admin ? 'Thêm, khóa nhân viên, cấp quyền theo kênh' : 'Danh sách đội ngũ'),
      admin && link('channels', 'plug', SUBS.channels[0], `${S.channels.length} kênh · Facebook, Zalo OA, chat website`),
      link('templates', 'message-square-text', SUBS.templates[0], `${S.templates.length} mẫu trả lời nhanh`),
      ...(typeof settingsLinks === 'function' ? settingsLinks(link) : [])),
    h('button', { class: 'logout', onclick: async () => { await api('/logout', { method: 'POST' }).catch(() => {}); showLogin(); } }, icon('log-out'), 'Đăng xuất'));
}

function srow(ico, title, sub, control) {
  return h('div', { class: 'srow' + (control?.classList?.contains('dd') ? ' wide' : '') }, h('span', { class: 'sico' }, icon(ico)),
    h('div', { class: 'grow' }, h('div', { class: 'st' }, title), sub ? h('div', { class: 'ss' }, sub) : null), control);
}

/* Bộ thành phần dùng chung cho Nhân viên / Cài đặt: nhóm, dòng, dòng mở rộng, nút thêm */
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

function accountCard() {
  const oldP = h('input', { name: 'old_password', type: 'password', autocomplete: 'current-password' });
  const newP = h('input', { name: 'change_password', type: 'password', autocomplete: 'new-password', minLength: 8 });
  const pushSub = h('span', {}, 'Báo khi có tin mới, kể cả lúc đóng ứng dụng');
  const sw = h('input', { type: 'checkbox', name: 'push', onchange: async (e) => {
    try { await setPush(e.target.checked); } catch (x) { e.target.checked = !e.target.checked; fail(x); }
  } });
  isPushOn().then((on) => { sw.checked = on; });
  const noPush = !('serviceWorker' in navigator) || !('PushManager' in window);
  if (noPush) { pushSub.textContent = 'Trình duyệt này chưa hỗ trợ. Trên iPhone: thêm ứng dụng vào Màn hình chính trước.'; sw.disabled = true; }
  return h('div', { class: 'sgroup' },
    h('div', { class: 'slist' },
      srow('bell', 'Thông báo tin nhắn mới', pushSub, h('label', { class: 'switch' }, sw, h('i'))),
      srow('volume-2', 'Âm báo tin nhắn mới', 'Phát tiếng "ting" khi khách nhắn', h('label', { class: 'switch' }, h('input', { type: 'checkbox', name: 'sound', checked: S.sound, onchange: (e) => {
        S.sound = e.target.checked; localStorage.setItem('omnichat_sound', S.sound ? '1' : '0'); if (S.sound) beep();
      } }), h('i'))),
      srow('palette', 'Giao diện', null,
        dropdown({ id: 'theme', name: 'theme', value: localStorage.getItem(THEME_KEY) || 'auto', options: [['auto', 'Tự động'], ['light', 'Sáng'], ['dark', 'Tối']],
          onchange: (e) => { localStorage.setItem(THEME_KEY, e.target.value); applyTheme(); } })),
      h('details', { class: 'fold' },
        h('summary', { class: 'srow' }, h('span', { class: 'sico' }, icon('shield-check')), h('div', { class: 'grow' }, h('div', { class: 'st' }, 'Đổi mật khẩu')), icon('chevron-right', 'chev')),
        h('form', { class: 'fold-body', onsubmit: async (e) => {
          e.preventDefault();
          try { await api('/me/password', { method: 'POST', body: { old_password: oldP.value, new_password: newP.value } }); oldP.value = newP.value = ''; toast('Đã đổi mật khẩu'); } catch (x) { fail(x); }
        } },
        h('label', { class: 'field' }, h('span', {}, 'Mật khẩu hiện tại'), oldP),
        h('label', { class: 'field' }, h('span', {}, 'Mật khẩu mới (tối thiểu 8 ký tự)'), newP),
        h('button', { class: 'btn', type: 'submit' }, 'Lưu mật khẩu')))));
}

const CFG_FIELDS = {
  facebook: [['page_token', 'Page Access Token'], ['app_secret', 'App Secret (xác thực webhook)'], ['verify_token', 'Verify Token (tự đặt, dán vào Facebook)']],
  zalo: [['access_token', 'OA Access Token'], ['app_id', 'App ID'], ['oa_secret', 'OA Secret Key (xác thực webhook)']],
  web: [],
};

function channelsCard() {
  const copy = (text) => navigator.clipboard?.writeText(text).then(() => toast('Đã sao chép')).catch(() => toast(text));
  const items = S.channels.map((c) => {
    const inputs = Object.fromEntries((CFG_FIELDS[c.type] || []).map(([k]) => [k, h('input', { name: `ch${c.id}-${k}`, value: c.config?.[k] || '', autocomplete: 'off' })]));
    const lead = h('div', { class: `avatar sm ch-${c.type}` }, icon(CH_ICON[c.type] || 'message-circle'));
    return frow(lead, c.name, c.type === 'web' ? 'Chat trên website' : c.type === 'facebook' ? 'Facebook Messenger' : 'Zalo OA',
      c.active ? null : h('span', { class: 'pill off' }, 'Tắt'), [
      h('div', { class: 'field' }, h('span', {}, c.type === 'web' ? 'Liên kết khung chat (gắn vào website bằng iframe hoặc gửi cho khách)' : 'Dán URL này vào phần Webhook của ứng dụng'),
        h('div', { class: 'copy', onclick: () => copy(c.url) }, c.url)),
      ...(CFG_FIELDS[c.type] || []).map(([k, label]) => h('label', { class: 'field' }, h('span', {}, label), inputs[k])),
      h('div', { class: 'btn-row' },
        CFG_FIELDS[c.type]?.length ? h('button', { class: 'btn', onclick: async () => {
          try { await api(`/channels/${c.id}`, { method: 'PATCH', body: { config: Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value])) } }); toast('Đã lưu cấu hình'); renderSettings(); } catch (x) { fail(x); }
        } }, 'Lưu cấu hình') : null,
        h('button', { class: 'btn ghost', onclick: async () => { try { await api(`/channels/${c.id}`, { method: 'PATCH', body: { active: !c.active } }); renderSettings(); } catch (x) { fail(x); } } }, c.active ? 'Tắt kênh' : 'Bật kênh'),
        h('button', { class: 'btn danger', onclick: async () => { if (confirm(`Xóa kênh "${c.name}" và toàn bộ hội thoại của kênh?`)) { try { await api(`/channels/${c.id}`, { method: 'DELETE' }); await loadConvs(); renderSettings(); } catch (x) { fail(x); } } } }, 'Xóa kênh'))]);
  });
  const type = dropdown({ name: 'channel_type', value: 'facebook', options: [['facebook', 'Facebook Messenger (Page)'], ['zalo', 'Zalo OA'], ['web', 'Chat trên website']] });
  const name = h('input', { autocomplete: 'off', name: 'channel_name', placeholder: 'Tên kênh, ví dụ: Fanpage bán hàng' });
  return h('div', { class: 'sgroup' }, section('Kênh kết nối', ...items),
    addFold('plug', 'Thêm kênh mới',
      h('label', { class: 'field' }, h('span', {}, 'Loại kênh'), type),
      h('label', { class: 'field' }, h('span', {}, 'Tên kênh'), name),
      h('button', { class: 'btn', onclick: async () => {
        if (!name.value.trim()) return toast('Nhập tên kênh', true);
        try { await api('/channels', { method: 'POST', body: { type: type.value, name: name.value } }); renderSettings(); } catch (x) { fail(x); }
      } }, 'Thêm kênh')),
    h('p', { class: 'note' }, 'Chỉ hỗ trợ kết nối chính thức (Facebook Page, Zalo OA, khung chat website) để tài khoản không bị khóa.'));
}

function tplEditRow(t) {
  const title = h('input', { autocomplete: 'off', name: `tpl${t.id}_title`, value: t.title, maxLength: 60 });
  const shortcut = h('input', { autocomplete: 'off', name: `tpl${t.id}_shortcut`, value: t.shortcut, autocapitalize: 'none', maxLength: 20 });
  const text = h('textarea', { autocomplete: 'off', name: `tpl${t.id}_text`, rows: 4, value: t.text, maxLength: 2000 });
  return frow(h('span', { class: 'sico' }, icon('message-square-text')), t.title, t.text, h('span', { class: 'pill off' }, '/' + t.shortcut), [
    h('label', { class: 'field' }, h('span', {}, 'Tiêu đề'), title),
    h('label', { class: 'field' }, h('span', {}, 'Phím tắt: gõ / rồi tên này trong ô soạn tin'), shortcut),
    h('label', { class: 'field' }, h('span', {}, 'Nội dung'), text),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn', onclick: async () => {
        try { await api(`/templates/${t.id}`, { method: 'PATCH', body: { title: title.value, text: text.value, shortcut: shortcut.value } }); toast('Đã lưu mẫu'); renderSettings(); } catch (x) { fail(x); }
      } }, 'Lưu thay đổi'),
      h('button', { class: 'btn danger', onclick: async () => { if (confirm(`Xóa mẫu "${t.title}"?`)) { try { await api(`/templates/${t.id}`, { method: 'DELETE' }); renderSettings(); } catch (x) { fail(x); } } } }, 'Xóa mẫu'))]);
}

function templatesCard() {
  const canEdit = S.me.role !== 'agent';
  const title = h('input', { autocomplete: 'off', name: 'tpl_title', placeholder: 'Tiêu đề (ví dụ: Chào khách)' });
  const shortcut = h('input', { autocomplete: 'off', name: 'tpl_shortcut', autocapitalize: 'none', maxLength: 20, placeholder: 'chao (để trống = tự đặt theo tiêu đề)' });
  const text = h('textarea', { autocomplete: 'off', name: 'tpl_text', rows: 3, placeholder: 'Nội dung tin nhắn mẫu' });
  const rows = S.templates.map((t) => canEdit
    ? tplEditRow(t)
    : srow('message-square-text', t.title, t.text, null));
  return h('div', { class: 'sgroup' }, section('Tin nhắn mẫu', ...rows),
    canEdit && addFold('message-square-text', 'Thêm tin nhắn mẫu',
      h('label', { class: 'field' }, h('span', {}, 'Tiêu đề'), title),
      h('label', { class: 'field' }, h('span', {}, 'Phím tắt: gõ / rồi tên này trong ô soạn tin'), shortcut),
      h('label', { class: 'field' }, h('span', {}, 'Nội dung'), text),
      h('button', { class: 'btn', onclick: async () => { try { await api('/templates', { method: 'POST', body: { title: title.value, text: text.value, shortcut: shortcut.value } }); renderSettings(); } catch (x) { fail(x); } } }, 'Thêm mẫu')));
}

/* ---------- Thông báo đẩy ---------- */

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
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Bạn chưa cho phép thông báo trong trình duyệt');
  const { key } = await api('/push/key');
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
  await api('/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
  toast('Đã bật thông báo');
}

/* ---------- Khởi chạy ---------- */

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'open-conv' && S.me) openConv(e.data.id);
  });
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.me) refreshAll(); });
window.addEventListener('online', () => { if (S.me && S.wsOk === false) openWs(); });
boot();

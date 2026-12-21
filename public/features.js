'use strict';
/* Giao diện các tính năng nghiệp vụ. Dùng lại thành phần của app.js (h, api, section, srow, frow, dropdown, pageShell...).
   Nạp sau app.js; app.js gọi vào các hàm ở đây qua typeof-check. */

const STAGES = [['new', 'Mới'], ['quote', 'Đã báo giá'], ['deposit', 'Đã cọc'], ['won', 'Đã chốt'], ['lost', 'Không chốt']];
const BOOKING_ST = [['hold', 'Giữ chỗ'], ['deposit', 'Đã cọc'], ['paid', 'Đã thanh toán'], ['cancelled', 'Đã hủy']];
const money = (n) => `${new Intl.NumberFormat('vi-VN').format(n || 0)} đ`;
const stageName = (k) => (STAGES.find(([x]) => x === k) || [, 'Mới'])[1];

/** Điền biến trong tin mẫu: {tên khách} {tên} {sđt} {nhân viên}. Biến lạ giữ nguyên. */
function fillTpl(text, c) {
  const first = String(c?.customer_name || '').trim().split(/\s+/).slice(-1)[0] || '';
  const map = { 'tên khách': c?.customer_name || '', 'tên': first, 'sđt': c?.phone || '', 'nhân viên': S.me?.name || '' };
  return String(text).replace(/\{([^{}]{1,20})\}/g, (m, k) => (k.toLowerCase() in map ? map[k.toLowerCase()] : m));
}

const text = (name, value = '', ph = '', extra = {}) => h('input', { autocomplete: 'off', name: name, value: value, placeholder: ph, ...extra });
const sw = (name, on, onchange) => h('label', { class: 'switch' }, h('input', { type: 'checkbox', name: name, checked: !!on, onchange }), h('i'));
const hhmm = (name, v) => h('input', { type: 'time', name: name, value: v, autocomplete: 'off', class: 'timein' });

/* ---------- Cài đặt: Tự động hóa (admin) ---------- */

function automationCard() {
  const box = h('div', { class: 'stack' }, h('p', { class: 'note' }, 'Đang tải…'));
  api('/settings').then(({ settings: s }) => {
    const auto = sw('auto_assign', s.auto_assign.on);
    const gOn = sw('greeting_on', s.greeting.on), gText = h('textarea', { autocomplete: 'off', name: 'greeting_text', rows: 3, value: s.greeting.text, maxLength: 500 });
    const aOn = sw('after_on', s.after_hours.on), aText = h('textarea', { autocomplete: 'off', name: 'after_text', rows: 3, value: s.after_hours.text, maxLength: 500 });
    const aStart = hhmm('after_start', s.after_hours.start), aEnd = hhmm('after_end', s.after_hours.end);
    const sla = text('sla_minutes', s.sla_minutes, '15', { type: 'number', min: 1, max: 1440, inputMode: 'numeric' });
    const edit = text('edit_minutes', s.edit_minutes, '15', { type: 'number', min: 0, max: 1440, inputMode: 'numeric' });
    const recall = text('recall_minutes', s.recall_minutes, '10', { type: 'number', min: 0, max: 1440, inputMode: 'numeric' });
    const hide = ['manager', 'agent'].map((r) => [r, h('input', { type: 'checkbox', name: 'hide_' + r, checked: s.hide_phone_roles.includes(r) })]);
    const hook = text('webhook_url', s.webhook_url, 'https://…', { type: 'url', inputMode: 'url' });
    const save = async () => {
      try {
        await api('/settings', { method: 'PUT', body: {
          auto_assign: { on: auto.querySelector('input').checked },
          greeting: { on: gOn.querySelector('input').checked, text: gText.value },
          after_hours: { on: aOn.querySelector('input').checked, text: aText.value, start: aStart.value, end: aEnd.value },
          sla_minutes: sla.value, edit_minutes: edit.value, recall_minutes: recall.value,
          hide_phone_roles: hide.filter(([, i]) => i.checked).map(([r]) => r), webhook_url: hook.value.trim() } });
        S.me.limits = { sla_minutes: Number(sla.value) || 15, edit_minutes: Number(edit.value), recall_minutes: Number(recall.value) };
        toast('Đã lưu cài đặt');
      } catch (x) { fail(x); }
    };
    box.replaceChildren(
      section('Chia hội thoại', srow('users', 'Tự chia cho nhân viên', 'Chia vòng tròn cho nhân viên đang online, trạng thái "Sẵn sàng" và chưa đủ số hội thoại tối đa', auto)),
      section('Tin tự động',
        h('div', { class: 'fold-body stack pad' },
          h('div', { class: 'row sb' }, h('b', {}, 'Tin chào khi khách nhắn lần đầu'), gOn),
          h('label', { class: 'field' }, h('span', {}, 'Nội dung (dùng {tên khách}, {tên}, {sđt})'), gText),
          h('div', { class: 'row sb' }, h('b', {}, 'Tin ngoài giờ làm việc'), aOn),
          h('div', { class: 'fgrid' }, h('label', { class: 'field' }, h('span', {}, 'Mở cửa'), aStart), h('label', { class: 'field' }, h('span', {}, 'Đóng cửa'), aEnd)),
          h('label', { class: 'field' }, h('span', {}, 'Nội dung ngoài giờ (gửi tối đa 6 giờ một lần cho mỗi khách)'), aText),
          h('p', { class: 'note' }, 'Giờ theo múi giờ Việt Nam. Tin tự động không tính là phản hồi đầu tiên của nhân viên.'))),
      section('Cam kết phản hồi & thu hồi tin',
        h('div', { class: 'fold-body stack pad' },
          h('label', { class: 'field' }, h('span', {}, 'Cảnh báo quản lý khi khách chờ quá (phút)'), sla),
          h('label', { class: 'field' }, h('span', {}, 'Cho sửa tin đã gửi trong (phút, 0 = tắt)'), edit),
          h('label', { class: 'field' }, h('span', {}, 'Cho thu hồi tin đã gửi trong (phút, 0 = tắt)'), recall),
          h('p', { class: 'note' }, 'Chỉ áp dụng cho khung chat website và khi khách chưa nhận tin. Facebook và Zalo OA chưa có API chính thức được xác minh nên không bật.'))),
      section('Bảo mật dữ liệu',
        h('div', { class: 'fold-body stack pad' },
          h('div', { class: 'field' }, h('span', {}, 'Ẩn số điện thoại khách với'), h('div', { class: 'checks' }, ...hide.map(([r, i]) => h('label', {}, i, ROLE_NAME[r])))),
          h('label', { class: 'field' }, h('span', {}, 'Webhook: gửi khách mới / tin mới tới địa chỉ này (Google Sheet, CRM…)'), hook))),
      h('button', { class: 'btn full', onclick: save }, 'Lưu cài đặt'));
  }).catch((x) => { box.replaceChildren(h('p', { class: 'note' }, x.message)); });
  return box;
}

/* ---------- Cài đặt: Quy tắc & macro (admin, quản lý) ---------- */

function rulesCard() {
  const box = h('div', { class: 'stack' }, h('p', { class: 'note' }, 'Đang tải…'));
  const userOpts = () => S.users.filter((u) => u.active !== false && u.role === 'agent').map((u) => [String(u.id), u.name]);
  const load = async () => {
    const [{ rules }, { macros }] = await Promise.all([api('/rules'), api('/macros')]);
    const actionName = (r) => (r.action === 'tag' ? `Gắn nhãn "${r.value}"` : r.action === 'stage' ? `Đổi giai đoạn: ${stageName(r.value)}` : `Giao cho ${S.users.find((u) => String(u.id) === r.value)?.name || '?'}`);
    const ruleRows = rules.map((r) => h('div', { class: 'srow' }, h('span', { class: 'sico' }, icon('zap')),
      h('div', { class: 'grow' }, h('div', { class: 'st' }, `Có chữ "${r.keyword}"`), h('div', { class: 'ss' }, actionName(r) + (r.channel_id ? ` · ${S.channels.find((c) => c.id === r.channel_id)?.name || ''}` : ''))),
      moreMenu('Tùy chọn', [{ label: 'Xóa quy tắc', icon: 'trash-2', danger: true, run: async () => { try { await api(`/rules/${r.id}`, { method: 'DELETE' }); load(); } catch (x) { fail(x); } } }])));
    const kw = text('rule_keyword', '', 'Từ khóa, ví dụ: phu quoc (không phân biệt dấu)');
    const act = dropdown({ name: 'rule_action', value: 'tag', options: [['tag', 'Gắn nhãn'], ['stage', 'Đổi giai đoạn khách'], ['assign', 'Giao cho nhân viên']], onchange: () => drawVal() });
    const valWrap = h('div', {});
    let valEl;
    const drawVal = () => {
      valEl = act.value === 'tag' ? text('rule_value', '', 'Tên nhãn') : dropdown({ name: 'rule_value', value: '', placeholder: 'Chọn…', options: act.value === 'stage' ? STAGES : userOpts() });
      valWrap.replaceChildren(h('label', { class: 'field' }, h('span', {}, 'Giá trị'), valEl));
    };
    drawVal();
    const ruleAdd = addFold('plus', 'Thêm quy tắc', h('label', { class: 'field' }, h('span', {}, 'Khi tin khách có chữ'), kw),
      h('label', { class: 'field' }, h('span', {}, 'Thì'), act), valWrap,
      h('button', { class: 'btn', onclick: async () => {
        try { await api('/rules', { method: 'POST', body: { keyword: kw.value, action: act.value, value: valEl.value } }); load(); toast('Đã thêm quy tắc'); } catch (x) { fail(x); }
      } }, 'Lưu quy tắc'));

    const macroRows = macros.map((m) => h('div', { class: 'srow' }, h('span', { class: 'sico' }, icon('zap')),
      h('div', { class: 'grow' }, h('div', { class: 'st' }, m.name), h('div', { class: 'ss' }, m.actions.map((a) => ({ reply: 'Gửi tin', tag: `Nhãn ${a.value}`, stage: stageName(a.value), assign_me: 'Nhận hội thoại', close: 'Đóng' }[a.type])).join(' · '))),
      moreMenu('Tùy chọn', [{ label: 'Xóa macro', icon: 'trash-2', danger: true, run: async () => { try { await api(`/macros/${m.id}`, { method: 'DELETE' }); load(); } catch (x) { fail(x); } } }])));
    const mName = text('macro_name', '', 'Tên, ví dụ: Báo giá xong'), mReply = h('textarea', { autocomplete: 'off', name: 'macro_reply', rows: 3, placeholder: 'Tin gửi khách (tùy chọn, dùng {tên khách})' });
    const mStage = dropdown({ name: 'macro_stage', value: '', placeholder: 'Không đổi', options: [['', 'Không đổi'], ...STAGES] });
    const mTag = text('macro_tag', '', 'Nhãn muốn gắn (tùy chọn)');
    const mMe = h('input', { type: 'checkbox', name: 'macro_me' }), mClose = h('input', { type: 'checkbox', name: 'macro_close' });
    const macroAdd = addFold('plus', 'Thêm macro',
      h('label', { class: 'field' }, h('span', {}, 'Tên macro'), mName), h('label', { class: 'field' }, h('span', {}, 'Gửi tin'), mReply),
      h('label', { class: 'field' }, h('span', {}, 'Đổi giai đoạn'), mStage), h('label', { class: 'field' }, h('span', {}, 'Gắn nhãn'), mTag),
      h('div', { class: 'checks' }, h('label', {}, mMe, 'Nhận hội thoại'), h('label', {}, mClose, 'Đóng hội thoại')),
      h('button', { class: 'btn', onclick: async () => {
        const actions = [];
        if (mReply.value.trim()) actions.push({ type: 'reply', text: mReply.value });
        if (mStage.value) actions.push({ type: 'stage', value: mStage.value });
        if (mTag.value.trim()) actions.push({ type: 'tag', value: mTag.value });
        if (mMe.checked) actions.push({ type: 'assign_me' });
        if (mClose.checked) actions.push({ type: 'close' });
        try { await api('/macros', { method: 'POST', body: { name: mName.value, actions } }); load(); toast('Đã thêm macro'); } catch (x) { fail(x); }
      } }, 'Lưu macro'));
    box.replaceChildren(
      section(`Quy tắc từ khóa (${rules.length})`, ...ruleRows), ruleAdd,
      h('p', { class: 'note' }, 'Quy tắc chạy khi khách nhắn tin: tự gắn nhãn, đổi giai đoạn hoặc giao việc.'),
      section(`Macro một chạm (${macros.length})`, ...macroRows), macroAdd,
      h('p', { class: 'note' }, 'Macro hiện trong bảng thông tin khách (mục Thao tác nhanh): một nút làm nhiều việc.'));
  };
  load().catch((x) => box.replaceChildren(h('p', { class: 'note' }, x.message)));
  return box;
}

/* ---------- Cài đặt: Nhật ký (admin) ---------- */

function auditCard() {
  const box = h('div', { class: 'stack' }, h('p', { class: 'note' }, 'Đang tải…'));
  const NAMES = { assign: 'Giao hội thoại', status: 'Đổi trạng thái', settings: 'Đổi cài đặt', 'user.edit': 'Sửa nhân viên', 'rule.add': 'Thêm quy tắc', macro: 'Chạy macro',
    'booking.add': 'Thêm booking', 'booking.edit': 'Sửa booking', 'booking.delete': 'Xóa booking', 'message.edit': 'Sửa tin nhắn', 'message.recall': 'Thu hồi tin nhắn', '2fa.on': 'Bật xác thực 2 lớp', '2fa.off': 'Tắt xác thực 2 lớp' };
  const detail = (a) => [
    ...(a.changes.length ? a.changes.map((c) => h('div', { class: 'chg' }, h('div', { class: 'chgl' }, c.label),
      h('div', { class: 'chgv' }, c.from !== '' ? h('s', {}, c.from) : h('em', {}, '(trống)'), h('span', { class: 'arr' }, '→'), h('b', {}, c.to !== '' ? c.to : '(trống)')))) : [h('p', { class: 'note' }, 'Hành động này không có thay đổi chi tiết để hiển thị.')]),
    h('div', { class: 'ss' }, `${a.user_name || 'Hệ thống'} · ${fmtDay(a.at)} ${fmtClock(a.at)}`),
    a.conv_id ? h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { S.view = 'chats'; openConv(a.conv_id); } }, 'Mở hội thoại') : null];
  api('/audit').then(({ items }) => {
    box.replaceChildren(items.length ? h('div', { class: 'sgroup' }, h('h2', { class: 'stitle' }, `${items.length} hoạt động gần nhất (bấm để xem chi tiết)`),
      h('div', { class: 'slist' }, ...items.map((a) => frow(h('span', { class: 'sico' }, icon('history')), `${a.user_name || 'Hệ thống'} · ${NAMES[a.action] || a.action}`,
        `${a.detail ? a.detail + ' · ' : ''}${fmtDay(a.at)} ${fmtClock(a.at)}`, null, detail(a))))) : h('p', { class: 'note' }, 'Chưa có hoạt động nào.'));
  }).catch((x) => box.replaceChildren(h('p', { class: 'note' }, x.message)));
  return box;
}

/* ---------- Gắn vào Cài đặt ---------- */

SUBS.automation = ['Tự động hóa', 'sliders-horizontal', () => automationCard()];
SUBS.rules = ['Quy tắc & macro', 'zap', () => rulesCard()];
SUBS.audit = ['Nhật ký hoạt động', 'history', () => auditCard()];
function settingsLinks(link) {
  const out = [];
  if (S.me.role === 'admin') out.push(link('automation', 'sliders-horizontal', SUBS.automation[0], 'Tự chia, tin chào, ngoài giờ, cam kết phản hồi, ẩn số điện thoại, webhook'));
  if (S.me.role !== 'agent') out.push(link('rules', 'zap', SUBS.rules[0], 'Tự gắn nhãn theo từ khóa, nút làm nhiều việc một chạm'));
  if (S.me.role === 'admin') out.push(link('audit', 'history', SUBS.audit[0], 'Ai giao, đóng, sửa gì và lúc nào'));
  return out;
}

/* ---------- Tài khoản: trạng thái, không làm phiền, xác thực 2 lớp ---------- */

const DND_KEY = 'omnichat_dnd';
const dndCfg = () => { try { return JSON.parse(localStorage.getItem(DND_KEY) || 'null') || { on: false, start: '22:00', end: '07:00' }; } catch { return { on: false, start: '22:00', end: '07:00' }; } };
function dndActive() {
  const c = dndCfg(); if (!c.on) return false;
  const d = new Date(), n = d.getHours() * 60 + d.getMinutes(), t = (s) => { const [h1, m1] = s.split(':').map(Number); return h1 * 60 + m1; };
  const a = t(c.start), b = t(c.end);
  return a <= b ? n >= a && n < b : n >= a || n < b;
}
const _accountCard = SUBS.account[2];
SUBS.account[2] = () => {
  const base = _accountCard();
  const status = dropdown({ name: 'my_status', value: S.me.status || 'ready', options: [['ready', 'Sẵn sàng nhận hội thoại'], ['busy', 'Bận'], ['off', 'Nghỉ']],
    onchange: async (e) => { try { await api('/me/status', { method: 'PATCH', body: { status: e.target.value } }); S.me.status = e.target.value; toast('Đã đổi trạng thái'); } catch (x) { fail(x); } } });
  const c = dndCfg();
  const save = () => localStorage.setItem(DND_KEY, JSON.stringify(c));
  const dOn = sw('dnd_on', c.on, (e) => { c.on = e.target.checked; save(); });
  const dS = hhmm('dnd_start', c.start), dE = hhmm('dnd_end', c.end);
  dS.onchange = () => { c.start = dS.value; save(); }; dE.onchange = () => { c.end = dE.value; save(); };
  const twofa = h('div', {});
  const draw = () => {
    if (S.me.totp) {
      const pw = h('input', { type: 'password', name: 'totp_off_pw', autocomplete: 'current-password', placeholder: 'Nhập mật khẩu để tắt' });
      twofa.replaceChildren(srow('shield-check', 'Xác thực 2 lớp', 'Đang bật: đăng nhập cần thêm mã 6 số từ ứng dụng xác thực', h('span', { class: 'pill agent' }, 'Bật')),
        h('div', { class: 'fold-body stack' }, pw, h('button', { class: 'btn ghost', onclick: async () => {
          try { await api('/me/2fa/disable', { method: 'POST', body: { password: pw.value } }); S.me.totp = false; toast('Đã tắt xác thực 2 lớp'); draw(); } catch (x) { fail(x); }
        } }, 'Tắt xác thực 2 lớp')));
    } else {
      twofa.replaceChildren(srow('shield-check', 'Xác thực 2 lớp', 'Thêm mã 6 số từ Google Authenticator hoặc ứng dụng tương tự khi đăng nhập', h('button', { class: 'btn ghost sm', onclick: async () => {
        try {
          const { secret, uri } = await api('/me/2fa/setup', { method: 'POST' });
          const code = h('input', { name: 'totp_code', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 6, placeholder: 'Mã 6 số' });
          twofa.replaceChildren(h('div', { class: 'fold-body stack' },
            h('p', { class: 'note' }, 'Mở ứng dụng xác thực, chọn "Nhập khóa thiết lập" và dán khóa dưới đây:'),
            h('div', { class: 'copy', onclick: () => navigator.clipboard?.writeText(secret).then(() => toast('Đã sao chép khóa')) }, secret),
            h('a', { class: 'btn ghost', href: uri }, 'Mở trong ứng dụng xác thực'),
            h('label', { class: 'field' }, h('span', {}, 'Nhập mã hiện trong ứng dụng để xác nhận'), code),
            h('button', { class: 'btn', onclick: async () => { try { await api('/me/2fa/enable', { method: 'POST', body: { code: code.value } }); S.me.totp = true; toast('Đã bật xác thực 2 lớp'); draw(); } catch (x) { fail(x); } } }, 'Bật xác thực 2 lớp')));
        } catch (x) { fail(x); }
      } }, 'Thiết lập')));
    }
  };
  draw();
  base.append(
    section('Làm việc', srow('user', 'Trạng thái của tôi', 'Chỉ "Sẵn sàng" mới được tự chia hội thoại mới', status),
      srow('bell', 'Không làm phiền', 'Tắt âm báo trong khung giờ này (trên thiết bị này)', dOn),
      h('div', { class: 'fold-body' }, h('div', { class: 'fgrid' }, h('label', { class: 'field' }, h('span', {}, 'Từ'), dS), h('label', { class: 'field' }, h('span', {}, 'Đến'), dE)))),
    section('Bảo mật', twofa));
  return base;
};

/* ---------- Báo cáo theo nhân viên (Tổng quan) ---------- */

function reportCard() {
  if (S.me.role === 'agent') return null;
  const box = h('div', { class: 'sgroup' });
  api('/reports/agents?days=30').then(({ agents }) => {
    box.replaceChildren(section('Báo cáo nhân viên (30 ngày)', ...agents.map((a) => h('div', { class: 'srow' }, initial(a.name),
      h('div', { class: 'grow' }, h('div', { class: 'st' }, a.name),
        h('div', { class: 'ss' }, `Đang mở ${a.open} · Đã đóng ${a.closed} · Đã gửi ${a.sent} tin · Phản hồi đầu TB ${a.avg_first_reply_min == null ? '—' : a.avg_first_reply_min + ' phút'}`))))),
    h('div', { class: 'btn-row' },
      h('a', { class: 'btn ghost', href: '/api/reports/agents.csv?days=30', download: 'bao-cao-nhan-vien.csv' }, 'Tải báo cáo (CSV)'),
      h('a', { class: 'btn ghost', href: '/api/bookings.csv', download: 'booking.csv' }, 'Tải danh sách booking (CSV)')));
  }).catch(() => {});
  return box;
}

/* ---------- Bảng thông tin khách: giai đoạn, chuyến đi, nhắc việc, booking, macro, liên quan ---------- */

function infoExtras(box, c) {
  const closeBtn = box.lastElementChild;
  const put = (node) => box.insertBefore(node, closeBtn);
  const alive = () => S.active === c.id && box.isConnected;
  const isec = (title, ...kids) => h('div', { class: 'sgroup' }, h('h2', { class: 'stitle' }, title), h('div', { class: 'isec stack' }, ...kids));

  // Giai đoạn + thông tin chuyến đi
  const f = c.fields || {};
  const stage = dropdown({ name: 'stage', value: c.stage || 'new', options: STAGES });
  const fld = Object.fromEntries([['people', 'Số người', '4 người lớn, 1 trẻ em'], ['date', 'Ngày đi', '25/12/2026'], ['budget', 'Ngân sách', '20 triệu'], ['destination', 'Điểm đến', 'Đà Nẵng']]
    .map(([k, , ph]) => [k, text('trip_' + k, f[k] || '', ph, { maxLength: 60 })]));
  put(isec('Giai đoạn & chuyến đi',
    h('label', { class: 'field' }, h('span', {}, 'Giai đoạn'), stage),
    ...[['people', 'Số người'], ['date', 'Ngày đi'], ['budget', 'Ngân sách'], ['destination', 'Điểm đến']].map(([k, l]) => h('label', { class: 'field' }, h('span', {}, l), fld[k])),
    h('button', { class: 'btn full', onclick: async () => {
      try {
        mergeConv((await api(`/customers/${c.customer_id}`, { method: 'PATCH', body: { name: c.customer_name, phone: c.phone, note: c.note, stage: stage.value,
          fields: Object.fromEntries(Object.entries(fld).map(([k, el]) => [k, el.value])) } })).conversation);
        renderList(); toast('Đã lưu');
      } catch (x) { fail(x); }
    } }, 'Lưu chuyến đi')));

  // Thao tác nhanh (macro)
  const macroBox = h('div', { class: 'sgroup' });
  put(macroBox);
  api('/macros').then(({ macros }) => {
    if (!alive() || !macros.length) { macroBox.remove(); return; }
    macroBox.replaceChildren(h('h2', { class: 'stitle' }, 'Thao tác nhanh'), h('div', { class: 'isec' }, h('div', { class: 'macros' }, ...macros.map((m) => h('button', { type: 'button', class: 'btn ghost sm', onclick: async () => {
      try { mergeConv((await api(`/conversations/${c.id}/macro/${m.id}`, { method: 'POST' })).conversation); await reloadMsgs(); renderList(); renderHead(); renderInfo(); toast('Đã chạy: ' + m.name); } catch (x) { fail(x); }
    } }, icon('zap'), m.name)))));
  }).catch(() => macroBox.remove());

  // Nhắc việc
  const remBox = h('div', { class: 'sgroup' });
  put(remBox);
  const drawRem = async () => {
    const { reminders } = await api(`/conversations/${c.id}/reminders`);
    if (!alive()) return;
    const txt = text('rem_text', '', 'Gọi lại tư vấn…', { maxLength: 200 });
    const ch = snoozeChoices();
    const when = dropdown({ name: 'rem_when', value: '0', options: ch.map(([l], i) => [String(i), l]) });
    remBox.replaceChildren(h('h2', { class: 'stitle' }, `Nhắc việc${reminders.length ? ` (${reminders.length})` : ''}`),
      h('div', { class: 'isec stack' },
        ...reminders.map((r) => h('div', { class: 'row sb remrow' }, h('div', { class: 'grow' }, h('div', { class: 'st' }, r.text), h('div', { class: 'ss' }, `${fmtDay(r.due_at)} ${fmtClock(r.due_at)}`)),
          h('button', { class: 'btn ghost sm', onclick: async () => { try { await api(`/reminders/${r.id}`, { method: 'PATCH', body: {} }); drawRem(); } catch (x) { fail(x); } } }, icon('check'), 'Xong'))),
        h('label', { class: 'field' }, h('span', {}, 'Việc cần nhớ'), txt),
        h('label', { class: 'field' }, h('span', {}, 'Nhắc lúc'), when),
        h('button', { class: 'btn ghost full', onclick: async () => {
          try { await api(`/conversations/${c.id}/reminders`, { method: 'POST', body: { due_at: snoozeChoices()[Number(when.value)][1], text: txt.value } }); toast('Đã đặt nhắc việc'); drawRem(); } catch (x) { fail(x); }
        } }, icon('calendar-clock'), 'Đặt nhắc việc')));
  };
  drawRem().catch(() => remBox.remove());

  // Booking
  const bkBox = h('div', { class: 'sgroup' });
  put(bkBox);
  const drawBk = async () => {
    const { bookings } = await api(`/conversations/${c.id}/bookings`);
    if (!alive()) return;
    const tour = text('bk_tour', '', 'Tour Đà Nẵng 3N2Đ', { maxLength: 120 }), date = text('bk_date', '', '25/12/2026', { maxLength: 20 });
    const people = text('bk_people', '1', '', { type: 'number', min: 1, inputMode: 'numeric' }), amount = text('bk_amount', '', '0', { type: 'number', min: 0, inputMode: 'numeric' }), deposit = text('bk_deposit', '', '0', { type: 'number', min: 0, inputMode: 'numeric' });
    const st = dropdown({ name: 'bk_status', value: 'hold', options: BOOKING_ST });
    bkBox.replaceChildren(h('h2', { class: 'stitle' }, `Booking${bookings.length ? ` (${bookings.length})` : ''}`),
      h('div', { class: 'isec stack' },
        ...bookings.map((b) => h('div', { class: 'bkrow' },
          h('div', { class: 'row sb' }, h('b', {}, b.tour), moreMenu('Tùy chọn', [{ label: 'Xóa booking', icon: 'trash-2', danger: true, run: async () => { if (confirm(`Xóa booking "${b.tour}"?`)) { try { await api(`/bookings/${b.id}`, { method: 'DELETE' }); drawBk(); } catch (x) { fail(x); } } } }])),
          h('div', { class: 'ss' }, `${b.depart_date || 'Chưa có ngày'} · ${b.people} người · ${money(b.amount)} (cọc ${money(b.deposit)})`),
          dropdown({ name: 'bk_st_' + b.id, value: b.status, options: BOOKING_ST, onchange: async (e) => { try { await api(`/bookings/${b.id}`, { method: 'PATCH', body: { status: e.target.value } }); toast('Đã cập nhật'); } catch (x) { fail(x); } } }))),
        addFold('plus', 'Thêm booking', h('label', { class: 'field' }, h('span', {}, 'Tên tour'), tour), h('label', { class: 'field' }, h('span', {}, 'Ngày đi'), date),
          h('label', { class: 'field' }, h('span', {}, 'Số người'), people), h('label', { class: 'field' }, h('span', {}, 'Tổng tiền (đ)'), amount),
          h('label', { class: 'field' }, h('span', {}, 'Đã cọc (đ)'), deposit), h('label', { class: 'field' }, h('span', {}, 'Trạng thái'), st),
          h('button', { class: 'btn', onclick: async () => {
            try { await api(`/conversations/${c.id}/bookings`, { method: 'POST', body: { tour: tour.value, depart_date: date.value, people: people.value, amount: amount.value, deposit: deposit.value, status: st.value } }); toast('Đã thêm booking'); drawBk(); } catch (x) { fail(x); }
          } }, 'Lưu booking'))));
  };
  drawBk().catch(() => bkBox.remove());

  // Cùng khách ở kênh khác (cùng số điện thoại)
  api(`/conversations/${c.id}/related`).then(({ related }) => {
    if (!alive() || !related.length) return;
    put(isec('Cùng khách (cùng số điện thoại)', ...related.map((r) => h('button', { type: 'button', class: 'srow link', onclick: () => openConv(r.id) },
      h('span', { class: 'sico' }, icon(CH_ICON[r.channel_type] || 'message-circle')), h('div', { class: 'grow' }, h('div', { class: 'st' }, `${r.customer_name} · ${r.channel_name}`), h('div', { class: 'ss' }, r.last_text || '')), icon('chevron-right', 'chev')))));
  }).catch(() => {});
}

/* ---------- Sự kiện realtime: nhắc việc, nhắc tên, quá hạn phản hồi ---------- */

function featureEvent(ev) {
  if (ev.type === 'reminder') { toast(`Nhắc việc: ${ev.conversation.customer_name} · ${ev.reminder.text}`); beep(); return true; }
  if (ev.type === 'mention') { toast(`${ev.by || 'Đồng nghiệp'} nhắc bạn ở ${ev.conversation.customer_name}: ${ev.text}`); beep(); return true; }
  if (ev.type === 'sla') { toast(`Khách ${ev.conversation.customer_name} chờ quá ${S.me.limits?.sla_minutes || 15} phút`, true); return true; }
  return false;
}

/* ---------- Phím tắt (máy tính) ---------- */

document.addEventListener('keydown', (e) => {
  if (!S.me || S.view !== 'chats' || e.altKey) return;
  const t = e.target, typing = t && (/^(input|textarea|select)$/i.test(t.tagName) || t.isContentEditable);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); document.getElementById('search')?.focus(); return; }
  if (typing || e.ctrlKey || e.metaKey || ddOpen) return;
  const i = S.convs.findIndex((c) => c.id === S.active);
  if (e.key === 'j' && S.convs[i + 1]) openConv(S.convs[i + 1].id);
  else if (e.key === 'k' && i > 0) openConv(S.convs[i - 1].id);
  else if (e.key === 'e' && S.active) { const c = byId(S.active); if (c) patchConv(c, { status: c.status === 'closed' ? 'open' : 'closed' }); }
  else if (e.key === '/' && S.active) { e.preventDefault(); document.getElementById('ta')?.focus(); }
});

/* ---------- Cuộn bằng chuột giữa (máy tính): bấm chuột giữa rồi kéo lên/xuống, càng xa điểm bấm càng nhanh ---------- */

(() => {
  let st = null;
  const stop = () => { if (!st) return; cancelAnimationFrame(st.raf); st.mark.remove(); document.body.classList.remove('autoscroll'); st = null; };
  const scroller = (el) => { for (; el && el !== document.body; el = el.parentElement) { const o = getComputedStyle(el).overflowY; if ((o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 2) return el; } return null; };
  document.addEventListener('mousedown', (e) => {
    if (st) { stop(); if (e.button === 1) e.preventDefault(); return; }
    if (e.button !== 1) return;
    const box = scroller(e.target);
    if (!box || /^(a|input|textarea)$/i.test(e.target.tagName)) return;
    e.preventDefault();
    const mark = h('div', { class: 'as-mark', html: svg('chevrons-up-down') });
    mark.style.left = e.clientX + 'px'; mark.style.top = e.clientY + 'px';
    document.body.append(mark); document.body.classList.add('autoscroll');
    st = { box, y0: e.clientY, y: e.clientY, mark, raf: 0 };
    const tick = () => {
      if (!st) return;
      const d = st.y - st.y0, dead = 12;
      if (Math.abs(d) > dead) st.box.scrollTop += Math.sign(d) * Math.min(60, ((Math.abs(d) - dead) / 6) ** 1.3);
      st.raf = requestAnimationFrame(tick);
    };
    st.raf = requestAnimationFrame(tick);
  });
  document.addEventListener('mousemove', (e) => { if (st) st.y = e.clientY; });
  document.addEventListener('mouseup', (e) => { if (st && e.button === 1 && Math.abs(e.clientY - st.y0) > 12) stop(); }); // kéo rồi thả = dừng; bấm rồi thả = giữ chế độ cuộn
  document.addEventListener('keydown', (e) => { if (st && e.key === 'Escape') stop(); }, true);
  window.addEventListener('blur', stop);
  document.addEventListener('wheel', stop, { passive: true });
})();

/* ---------- Bảng tin hội thoại (như "Bảng tin nhóm" của Zalo): tin ghim + ghi chú nội bộ ---------- */

function openBoard() {
  const c = byId(S.active); if (!c) return;
  let tab = 'all', close = () => {};
  const body = h('div', {});
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const items = () => {
    const pins = (c.pins || []).map((p) => ({ kind: 'pin', id: p.id, at: p.at, who: p.from === 'customer' ? c.customer_name : p.user_name || 'Nhân viên', text: p.text || (p.files ? '[Ảnh/Tệp]' : '') }));
    const notes = S.msgs.filter((m) => m.direction === 'note').map((m) => ({ kind: 'note', id: m.id, at: m.created_at, who: m.user_name || 'Nhân viên', text: m.text }));
    return (tab === 'pin' ? pins : tab === 'note' ? notes : [...pins, ...notes]).sort((a, b) => b.at - a.at);
  };
  const draw = () => {
    tabs.replaceChildren(...[['all', 'Tất cả'], ['pin', 'Tin ghim'], ['note', 'Ghi chú']].map(([k, l]) => h('button', { type: 'button', role: 'tab', class: 'tab' + (tab === k ? ' on' : ''), 'aria-selected': String(tab === k), onclick: () => { tab = k; draw(); } }, l)));
    const list = items();
    body.replaceChildren(...(list.length ? list.map((it) => h('div', { class: 'bcard' },
      h('div', { class: 'bhead' }, initial(it.who), h('div', { class: 'grow' }, h('b', {}, it.who), h('div', { class: 'bkind' }, icon(it.kind === 'pin' ? 'pin' : 'sticky-note'), it.kind === 'pin' ? 'Tin ghim' : 'Ghi chú nội bộ'))),
      h('div', { class: 'btext' }, it.text),
      h('div', { class: 'bfoot' }, `${fmtDay(it.at)} lúc ${fmtClock(it.at)}`, it.kind === 'pin' ? [' | ', h('button', { type: 'button', class: 'linkbtn', onclick: () => { close(); gotoMsg(it.id); } }, 'Xem tin nhắn gốc')] : null)))
      : [h('p', { class: 'note' }, tab === 'note' ? 'Chưa có ghi chú (chỉ tính các tin đã tải).' : 'Chưa có tin ghim. Chuột phải vào tin nhắn → Ghim tin nhắn.')]));
  };
  close = openModal('Bảng tin hội thoại', tabs, body);
  draw();
}

/* ---------- Xem trước liên kết (như Zalo): khi dán link vào ô soạn và trong bong bóng tin ---------- */

const URL_RE = /https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/gi;
const lpCache = new Map(); // url → Promise<preview|null> (không gọi lại cùng một link)
const lpDismissed = new Set();
function fetchPreview(url) {
  if (!lpCache.has(url)) lpCache.set(url, api('/link-preview?url=' + encodeURIComponent(url)).then((r) => r.preview).catch(() => null));
  return lpCache.get(url);
}
/** Biến link trong văn bản thành liên kết bấm được (mở tab mới, không lộ trang gốc). */
function linkNodes(text) {
  const out = []; let last = 0;
  for (const m of String(text).matchAll(URL_RE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(h('a', { href: m[0], target: '_blank', rel: 'noopener noreferrer', class: 'lnk' }, m[0]));
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out.length ? out : [text];
}
function linkCard(p, extra) {
  return h('a', { class: 'linkcard' + (extra ? ' ' + extra : ''), href: p.url, target: '_blank', rel: 'noopener noreferrer' },
    p.image ? h('img', { src: p.image, alt: '', width: 56, height: 56 }) : h('div', { class: 'lcico' }, icon('globe')),
    h('div', { class: 'lcbody' }, h('b', {}, p.title || p.domain), p.description ? h('span', {}, p.description) : null, h('i', {}, p.domain)));
}
let lwTimer = 0, lwUrl = '';
function linkWatch(value) {
  const bar = document.getElementById('linkbar'); if (!bar) return;
  const url = (String(value).match(URL_RE) || [])[0] || '';
  if (url === lwUrl) return;
  lwUrl = url; clearTimeout(lwTimer);
  if (!url || lpDismissed.has(url)) { bar.replaceChildren(); return; }
  lwTimer = setTimeout(async () => {
    const p = await fetchPreview(url);
    if (lwUrl !== url || !p || lpDismissed.has(url)) return;
    bar.replaceChildren(h('div', { class: 'lbar' }, linkCard(p),
      h('button', { type: 'button', class: 'icon-btn', title: 'Bỏ xem trước', html: svg('x'), onclick: () => { lpDismissed.add(url); bar.replaceChildren(); } })));
  }, 500);
}
function bubblePreview(bub, text) {
  const url = (String(text).match(URL_RE) || [])[0]; if (!url) return;
  fetchPreview(url).then((p) => {
    if (!p || !bub.isConnected) return;
    const box = document.getElementById('msgs'), atEnd = box && box.scrollHeight - box.scrollTop - box.clientHeight < 400;
    bub.append(linkCard(p, 'inb'));
    if (atEnd) box.scrollTop = box.scrollHeight;
  });
}

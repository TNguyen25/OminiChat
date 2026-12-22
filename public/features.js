'use strict';
/* UI for the business features. Reuses app.js components (h, api, section, srow, frow, dropdown, pageShell...).
   Loaded after app.js; app.js calls into these functions behind typeof checks. */

const STAGES = [['new', tr('Mới')], ['quote', tr('Đã báo giá')], ['deposit', tr('Đã cọc')], ['won', tr('Đã chốt')], ['lost', tr('Không chốt')]];
const BOOKING_ST = [['hold', tr('Giữ chỗ')], ['deposit', tr('Đã cọc')], ['paid', tr('Đã thanh toán')], ['cancelled', tr('Đã hủy')]];
const money = (n) => tr(`{v1} đ`, { v1: new Intl.NumberFormat(LANG === 'en' ? 'en-US' : 'vi-VN').format(n || 0) });
const stageName = (k) => (STAGES.find(([x]) => x === k) || [, tr('Mới')])[1];

/** Fill template variables: {tên khách} {tên} {sđt} {nhân viên}. Unknown variables are left as is. */
function fillTpl(text, c) {
  const first = String(c?.customer_name || '').trim().split(/\s+/).slice(-1)[0] || '';
  const map = { 'tên khách': c?.customer_name || '', 'tên': first, 'sđt': c?.phone || '', 'nhân viên': S.me?.name || '' }; // i18n-ok: template variable names are user-typed data, not translated
  return String(text).replace(/\{([^{}]{1,20})\}/g, (m, k) => (k.toLowerCase() in map ? map[k.toLowerCase()] : m));
}

const text = (name, value = '', ph = '', extra = {}) => h('input', { autocomplete: 'off', name: name, value: value, placeholder: ph, ...extra });
const sw = (name, on, onchange) => h('label', { class: 'switch' }, h('input', { type: 'checkbox', name: name, checked: !!on, onchange }), h('i'));
const hhmm = (name, v) => h('input', { type: 'time', name: name, value: v, autocomplete: 'off', class: 'timein' });

/* ---------- Settings: Automation (admin) ---------- */

function automationCard() {
  const box = h('div', { class: 'stack' }, h('p', { class: 'note' }, tr('Đang tải…')));
  api('/settings').then(({ settings: s }) => {
    const auto = sw('auto_assign', s.auto_assign.on);
    const survey = sw('survey_on', s.survey.on);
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
          survey: { on: survey.querySelector('input').checked },
          greeting: { on: gOn.querySelector('input').checked, text: gText.value },
          after_hours: { on: aOn.querySelector('input').checked, text: aText.value, start: aStart.value, end: aEnd.value },
          sla_minutes: sla.value, edit_minutes: edit.value, recall_minutes: recall.value,
          hide_phone_roles: hide.filter(([, i]) => i.checked).map(([r]) => r), webhook_url: hook.value.trim() } });
        S.me.limits = { sla_minutes: Number(sla.value) || 15, edit_minutes: Number(edit.value), recall_minutes: Number(recall.value) };
        toast(tr('Đã lưu cài đặt'));
      } catch (x) { fail(x); }
    };
    box.replaceChildren(
      section(tr('Chia hội thoại'), srow('users', tr('Tự chia cho nhân viên'), tr('Chia vòng tròn cho nhân viên đang online, trạng thái "Sẵn sàng" và chưa đủ số hội thoại tối đa'), auto)),
      section(tr('Khảo sát hài lòng'), srow('smile', tr('Mời khách chấm điểm khi đóng hội thoại'), tr('Chỉ áp dụng cho khung chat website. Khách chấm từ 1 đến 5.'), survey)),
      section(tr('Tin tự động'),
        h('div', { class: 'fold-body stack pad' },
          h('div', { class: 'row sb' }, h('b', {}, tr('Tin chào khi khách nhắn lần đầu')), gOn),
          h('label', { class: 'field' }, h('span', {}, tr('Nội dung (dùng {tên khách}, {tên}, {sđt})')), gText),
          h('div', { class: 'row sb' }, h('b', {}, tr('Tin ngoài giờ làm việc')), aOn),
          h('div', { class: 'fgrid' }, h('label', { class: 'field' }, h('span', {}, tr('Mở cửa')), aStart), h('label', { class: 'field' }, h('span', {}, tr('Đóng cửa')), aEnd)),
          h('label', { class: 'field' }, h('span', {}, tr('Nội dung ngoài giờ (gửi tối đa 6 giờ một lần cho mỗi khách)')), aText),
          h('p', { class: 'note' }, tr('Giờ theo múi giờ Việt Nam. Tin tự động không tính là phản hồi đầu tiên của nhân viên.')))),
      section(tr('Cam kết phản hồi & thu hồi tin'),
        h('div', { class: 'fold-body stack pad' },
          h('label', { class: 'field' }, h('span', {}, tr('Cảnh báo quản lý khi khách chờ quá (phút)')), sla),
          h('label', { class: 'field' }, h('span', {}, tr('Cho sửa tin đã gửi trong (phút, 0 = tắt)')), edit),
          h('label', { class: 'field' }, h('span', {}, tr('Cho thu hồi tin đã gửi trong (phút, 0 = tắt)')), recall),
          h('p', { class: 'note' }, tr('Chỉ áp dụng cho khung chat website và khi khách chưa nhận tin. Facebook và Zalo OA chưa có API chính thức được xác minh nên không bật.')))),
      section(tr('Bảo mật dữ liệu'),
        h('div', { class: 'fold-body stack pad' },
          h('div', { class: 'field' }, h('span', {}, tr('Ẩn số điện thoại khách với')), h('div', { class: 'checks' }, ...hide.map(([r, i]) => h('label', {}, i, ROLE_NAME[r])))),
          h('label', { class: 'field' }, h('span', {}, tr('Webhook: gửi khách mới / tin mới tới địa chỉ này (Google Sheet, CRM…)')), hook))),
      h('button', { class: 'btn full', onclick: save }, tr('Lưu cài đặt')));
  }).catch((x) => { box.replaceChildren(h('p', { class: 'note' }, x.message)); });
  return box;
}

/* ---------- Settings: Rules and macros (admin, manager) ---------- */

function rulesCard() {
  const box = h('div', { class: 'stack' }, h('p', { class: 'note' }, tr('Đang tải…')));
  const userOpts = () => S.users.filter((u) => u.active !== false && u.role === 'agent').map((u) => [String(u.id), u.name]);
  const load = async () => {
    const [{ rules }, { macros }] = await Promise.all([api('/rules'), api('/macros')]);
    const actionName = (r) => (r.action === 'tag' ? tr(`Gắn nhãn "{value}"`, { value: r.value }) : r.action === 'stage' ? tr(`Đổi giai đoạn: {v1}`, { v1: stageName(r.value) }) : `Giao cho ${S.users.find((u) => String(u.id) === r.value)?.name || '?'}`);
    const ruleRows = rules.map((r) => h('div', { class: 'srow' }, h('span', { class: 'sico' }, icon('zap')),
      h('div', { class: 'grow' }, h('div', { class: 'st' }, tr(`Có chữ "{keyword}"`, { keyword: r.keyword })), h('div', { class: 'ss' }, actionName(r) + (r.channel_id ? ` · ${S.channels.find((c) => c.id === r.channel_id)?.name || ''}` : ''))),
      moreMenu(tr('Tùy chọn'), [{ label: tr('Xóa quy tắc'), icon: 'trash-2', danger: true, run: async () => { try { await api(`/rules/${r.id}`, { method: 'DELETE' }); load(); } catch (x) { fail(x); } } }])));
    const kw = text('rule_keyword', '', tr('Từ khóa, ví dụ: phu quoc (không phân biệt dấu)'));
    const act = dropdown({ name: 'rule_action', value: 'tag', options: [['tag', tr('Gắn nhãn')], ['stage', tr('Đổi giai đoạn khách')], ['assign', tr('Giao cho nhân viên')]], onchange: () => drawVal() });
    const valWrap = h('div', {});
    let valEl;
    const drawVal = () => {
      valEl = act.value === 'tag' ? text('rule_value', '', tr('Tên nhãn')) : dropdown({ name: 'rule_value', value: '', placeholder: tr('Chọn…'), options: act.value === 'stage' ? STAGES : userOpts() });
      valWrap.replaceChildren(h('label', { class: 'field' }, h('span', {}, tr('Giá trị')), valEl));
    };
    drawVal();
    const ruleAdd = addFold('plus', tr('Thêm quy tắc'), h('label', { class: 'field' }, h('span', {}, tr('Khi tin khách có chữ')), kw),
      h('label', { class: 'field' }, h('span', {}, tr('Thì')), act), valWrap,
      h('button', { class: 'btn', onclick: async () => {
        try { await api('/rules', { method: 'POST', body: { keyword: kw.value, action: act.value, value: valEl.value } }); load(); toast(tr('Đã thêm quy tắc')); } catch (x) { fail(x); }
      } }, tr('Lưu quy tắc')));

    const macroRows = macros.map((m) => h('div', { class: 'srow' }, h('span', { class: 'sico' }, icon('zap')),
      h('div', { class: 'grow' }, h('div', { class: 'st' }, m.name), h('div', { class: 'ss' }, m.actions.map((a) => ({ reply: tr('Gửi tin'), tag: tr(`Nhãn {value}`, { value: a.value }), stage: stageName(a.value), assign_me: tr('Nhận hội thoại'), close: tr('Đóng') }[a.type])).join(' · '))),
      moreMenu(tr('Tùy chọn'), [{ label: tr('Xóa macro'), icon: 'trash-2', danger: true, run: async () => { try { await api(`/macros/${m.id}`, { method: 'DELETE' }); load(); } catch (x) { fail(x); } } }])));
    const mName = text('macro_name', '', tr('Tên, ví dụ: Báo giá xong')), mReply = h('textarea', { autocomplete: 'off', name: 'macro_reply', rows: 3, placeholder: tr('Tin gửi khách (tùy chọn, dùng {tên khách})') });
    const mStage = dropdown({ name: 'macro_stage', value: '', placeholder: tr('Không đổi'), options: [['', tr('Không đổi')], ...STAGES] });
    const mTag = text('macro_tag', '', tr('Nhãn muốn gắn (tùy chọn)'));
    const mMe = h('input', { type: 'checkbox', name: 'macro_me' }), mClose = h('input', { type: 'checkbox', name: 'macro_close' });
    const macroAdd = addFold('plus', tr('Thêm macro'),
      h('label', { class: 'field' }, h('span', {}, tr('Tên macro')), mName), h('label', { class: 'field' }, h('span', {}, tr('Gửi tin')), mReply),
      h('label', { class: 'field' }, h('span', {}, tr('Đổi giai đoạn')), mStage), h('label', { class: 'field' }, h('span', {}, tr('Gắn nhãn')), mTag),
      h('div', { class: 'checks' }, h('label', {}, mMe, tr('Nhận hội thoại')), h('label', {}, mClose, tr('Đóng hội thoại'))),
      h('button', { class: 'btn', onclick: async () => {
        const actions = [];
        if (mReply.value.trim()) actions.push({ type: 'reply', text: mReply.value });
        if (mStage.value) actions.push({ type: 'stage', value: mStage.value });
        if (mTag.value.trim()) actions.push({ type: 'tag', value: mTag.value });
        if (mMe.checked) actions.push({ type: 'assign_me' });
        if (mClose.checked) actions.push({ type: 'close' });
        try { await api('/macros', { method: 'POST', body: { name: mName.value, actions } }); load(); toast(tr('Đã thêm macro')); } catch (x) { fail(x); }
      } }, tr('Lưu macro')));
    box.replaceChildren(
      section(tr(`Quy tắc từ khóa ({length})`, { length: rules.length }), ...ruleRows), ruleAdd,
      h('p', { class: 'note' }, tr('Quy tắc chạy khi khách nhắn tin: tự gắn nhãn, đổi giai đoạn hoặc giao việc.')),
      section(tr(`Macro một chạm ({length})`, { length: macros.length }), ...macroRows), macroAdd,
      h('p', { class: 'note' }, tr('Macro hiện trong bảng thông tin khách (mục Thao tác nhanh): một nút làm nhiều việc.')));
  };
  load().catch((x) => box.replaceChildren(h('p', { class: 'note' }, x.message)));
  return box;
}

/* ---------- Settings: Audit log (admin) ---------- */

function auditCard() {
  const box = h('div', { class: 'stack' }, h('p', { class: 'note' }, tr('Đang tải…')));
  const NAMES = { assign: tr('Giao hội thoại'), status: tr('Đổi trạng thái'), settings: tr('Đổi cài đặt'), 'user.edit': tr('Sửa nhân viên'), 'rule.add': tr('Thêm quy tắc'), macro: tr('Chạy macro'),
    'booking.add': tr('Thêm booking'), 'booking.edit': tr('Sửa booking'), 'booking.delete': tr('Xóa booking'), 'message.edit': tr('Sửa tin nhắn'), 'message.recall': tr('Thu hồi tin nhắn'), '2fa.on': tr('Bật xác thực 2 lớp'), '2fa.off': tr('Tắt xác thực 2 lớp'), 'platform.save': tr('Lưu ứng dụng nền tảng'), 'channel.connect': tr('Kết nối kênh') };
  const detail = (a) => [
    ...(a.changes.length ? a.changes.map((c) => h('div', { class: 'chg' }, h('div', { class: 'chgl' }, tr(c.label)),
      h('div', { class: 'chgv' }, c.from !== '' ? h('s', {}, c.from) : h('em', {}, tr('(trống)')), h('span', { class: 'arr' }, '→'), h('b', {}, c.to !== '' ? c.to : tr('(trống)'))))) : [h('p', { class: 'note' }, tr('Hành động này không có thay đổi chi tiết để hiển thị.'))]),
    h('div', { class: 'ss' }, `${a.user_name || tr('Hệ thống')} · ${fmtDay(a.at)} ${fmtClock(a.at)}`),
    a.conv_id ? h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { S.view = 'chats'; openConv(a.conv_id); } }, tr('Mở hội thoại')) : null];
  api('/audit').then(({ items }) => {
    box.replaceChildren(items.length ? h('div', { class: 'sgroup' }, h('h2', { class: 'stitle' }, tr(`{length} hoạt động gần nhất (bấm để xem chi tiết)`, { length: items.length })),
      h('div', { class: 'slist' }, ...items.map((a) => frow(h('span', { class: 'sico' }, icon('history')), `${a.user_name || tr('Hệ thống')} · ${NAMES[a.action] || a.action}`,
        `${a.detail ? a.detail + ' · ' : ''}${fmtDay(a.at)} ${fmtClock(a.at)}`, null, detail(a))))) : h('p', { class: 'note' }, tr('Chưa có hoạt động nào.')));
  }).catch((x) => box.replaceChildren(h('p', { class: 'note' }, x.message)));
  return box;
}

/* ---------- Hook into Settings ---------- */

SUBS.automation = [tr('Tự động hóa'), 'sliders-horizontal', () => automationCard()];
SUBS.rules = [tr('Quy tắc & macro'), 'zap', () => rulesCard()];
SUBS.audit = [tr('Nhật ký hoạt động'), 'history', () => auditCard()];
function settingsLinks(link) {
  const out = [];
  if (S.me.role === 'admin') out.push(link('automation', 'sliders-horizontal', SUBS.automation[0], tr('Tự chia, tin chào, ngoài giờ, cam kết phản hồi, ẩn số điện thoại, webhook')));
  if (S.me.role !== 'agent') out.push(link('rules', 'zap', SUBS.rules[0], tr('Tự gắn nhãn theo từ khóa, nút làm nhiều việc một chạm')));
  if (S.me.role === 'admin') out.push(link('audit', 'history', SUBS.audit[0], tr('Ai giao, đóng, sửa gì và lúc nào')));
  return out;
}

/* ---------- Account: status, do not disturb, two-factor ---------- */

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
  const status = dropdown({ name: 'my_status', value: S.me.status || 'ready', options: [['ready', tr('Sẵn sàng nhận hội thoại')], ['busy', tr('Bận')], ['off', tr('Nghỉ')]],
    onchange: async (e) => { try { await api('/me/status', { method: 'PATCH', body: { status: e.target.value } }); S.me.status = e.target.value; toast(tr('Đã đổi trạng thái')); } catch (x) { fail(x); } } });
  const c = dndCfg();
  const save = () => localStorage.setItem(DND_KEY, JSON.stringify(c));
  const dOn = sw('dnd_on', c.on, (e) => { c.on = e.target.checked; save(); });
  const dS = hhmm('dnd_start', c.start), dE = hhmm('dnd_end', c.end);
  dS.onchange = () => { c.start = dS.value; save(); }; dE.onchange = () => { c.end = dE.value; save(); };
  const twofa = h('div', {});
  const draw = () => {
    if (S.me.totp) {
      const pw = h('input', { type: 'password', name: 'totp_off_pw', autocomplete: 'current-password', placeholder: tr('Nhập mật khẩu để tắt') });
      twofa.replaceChildren(srow('shield-check', tr('Xác thực 2 lớp'), tr('Đang bật: đăng nhập cần thêm mã 6 số từ ứng dụng xác thực'), h('span', { class: 'pill agent' }, tr('Bật'))),
        h('div', { class: 'fold-body stack' }, pw, h('button', { class: 'btn ghost', onclick: async () => {
          try { await api('/me/2fa/disable', { method: 'POST', body: { password: pw.value } }); S.me.totp = false; toast(tr('Đã tắt xác thực 2 lớp')); draw(); } catch (x) { fail(x); }
        } }, tr('Tắt xác thực 2 lớp'))));
    } else {
      twofa.replaceChildren(srow('shield-check', tr('Xác thực 2 lớp'), tr('Thêm mã 6 số từ Google Authenticator hoặc ứng dụng tương tự khi đăng nhập'), h('button', { class: 'btn ghost sm', onclick: async () => {
        try {
          const { secret, uri } = await api('/me/2fa/setup', { method: 'POST' });
          const code = h('input', { name: 'totp_code', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 6, placeholder: tr('Mã 6 số') });
          twofa.replaceChildren(h('div', { class: 'fold-body stack' },
            h('p', { class: 'note' }, tr('Mở ứng dụng xác thực, chọn "Nhập khóa thiết lập" và dán khóa dưới đây:')),
            h('div', { class: 'copy', onclick: () => navigator.clipboard?.writeText(secret).then(() => toast(tr('Đã sao chép khóa'))) }, secret),
            h('a', { class: 'btn ghost', href: uri }, icon('shield-check'), tr('Mở trong ứng dụng xác thực')),
            h('label', { class: 'field' }, h('span', {}, tr('Nhập mã hiện trong ứng dụng để xác nhận')), code),
            h('button', { class: 'btn', onclick: async () => { try { await api('/me/2fa/enable', { method: 'POST', body: { code: code.value } }); S.me.totp = true; toast(tr('Đã bật xác thực 2 lớp')); draw(); } catch (x) { fail(x); } } }, tr('Bật xác thực 2 lớp'))));
        } catch (x) { fail(x); }
      } }, tr('Thiết lập'))));
    }
  };
  draw();
  base.append(
    section(tr('Làm việc'), srow('user', tr('Trạng thái của tôi'), tr('Chỉ "Sẵn sàng" mới được tự chia hội thoại mới'), status),
      srow('bell', tr('Không làm phiền'), tr('Tắt âm báo trong khung giờ này (trên thiết bị này)'), dOn),
      h('div', { class: 'fold-body' }, h('div', { class: 'fgrid' }, h('label', { class: 'field' }, h('span', {}, tr('Từ')), dS), h('label', { class: 'field' }, h('span', {}, tr('Đến')), dE)))),
    section(tr('Bảo mật'), twofa));
  return base;
};

/* ---------- Per-agent report (Dashboard) ---------- */

function reportCard() {
  if (S.me.role === 'agent') return null;
  const box = h('div', { class: 'sgroup' });
  api('/reports/agents?days=30').then(({ agents }) => {
    box.replaceChildren(section(tr('Báo cáo nhân viên (30 ngày)'), ...agents.map((a) => h('div', { class: 'srow' }, initial(a.name),
      h('div', { class: 'grow' }, h('div', { class: 'st' }, a.name),
        h('div', { class: 'ss' }, tr(`Đang mở {open} · Đã đóng {closed} · Đã gửi {sent} tin · Phản hồi đầu TB {v1} · Chờ mỗi lượt TB {v2}`, { open: a.open, closed: a.closed, sent: a.sent, v1: fmtDuration(a.avg_first_reply_min == null ? null : a.avg_first_reply_min * 60000), v2: fmtDuration(a.avg_reply_min == null ? null : a.avg_reply_min * 60000) })))))),
    h('div', { class: 'btn-row' },
      h('a', { class: 'btn ghost', href: '/api/reports/agents.csv?days=30', download: 'bao-cao-nhan-vien.csv' }, icon('download'), tr('Tải báo cáo (CSV)')),
      h('a', { class: 'btn ghost', href: '/api/bookings.csv', download: 'booking.csv' }, icon('download'), tr('Tải danh sách booking (CSV)'))));
  }).catch(() => {});
  return box;
}

/* ---------- Customer info panel: stage, trip, reminders, bookings, macros, related ---------- */

function infoExtras(box, c) {
  const closeBtn = box.lastElementChild;
  // Each block belongs to a group (or the first screen, 'root'); only blocks of the open screen are shown.
  const put = (node, key) => { node.dataset.g = key; node.hidden = key !== (S.infoSub || 'root'); box.insertBefore(node, closeBtn); };
  const summary = (key, value) => { const el = box.querySelector(`[data-sum="${key}"]`); if (el) el.textContent = value; };
  const alive = () => S.active === c.id && box.isConnected;
  const isec = (title, ...kids) => h('div', { class: 'sgroup' }, h('h2', { class: 'stitle' }, title), h('div', { class: 'isec stack' }, ...kids));

  // Stage + trip details
  const f = c.fields || {};
  const stage = dropdown({ name: 'stage', value: c.stage || 'new', options: STAGES });
  const fld = Object.fromEntries([['people', tr('Số người'), tr('4 người lớn, 1 trẻ em')], ['date', tr('Ngày đi'), '25/12/2026'], ['budget', tr('Ngân sách'), tr('20 triệu')], ['destination', tr('Điểm đến'), tr('Đà Nẵng')]]
    .map(([k, , ph]) => [k, text('trip_' + k, f[k] || '', ph, { maxLength: 60 })]));
  put(isec(tr('Giai đoạn & chuyến đi'),
    h('label', { class: 'field' }, h('span', {}, tr('Giai đoạn')), stage),
    ...[['people', tr('Số người')], ['date', tr('Ngày đi')], ['budget', tr('Ngân sách')], ['destination', tr('Điểm đến')]].map(([k, l]) => h('label', { class: 'field' }, h('span', {}, l), fld[k])),
    h('button', { class: 'btn full', onclick: async () => {
      try {
        mergeConv((await api(`/customers/${c.customer_id}`, { method: 'PATCH', body: { name: c.customer_name, phone: c.phone, note: c.note, stage: stage.value,
          fields: Object.fromEntries(Object.entries(fld).map(([k, el]) => [k, el.value])) } })).conversation);
        renderList(); toast(tr('Đã lưu'));
      } catch (x) { fail(x); }
    } }, icon('check'), tr('Lưu chuyến đi'))), 'trip');

  // Quick actions (macros)
  const macroBox = h('div', { class: 'sgroup' });
  put(macroBox, 'root');
  api('/macros').then(({ macros }) => {
    if (!alive() || !macros.length) { macroBox.remove(); return; }
    macroBox.replaceChildren(h('h2', { class: 'stitle' }, tr('Thao tác nhanh')), h('div', { class: 'isec' }, h('div', { class: 'macros' }, ...macros.map((m) => h('button', { type: 'button', class: 'btn ghost sm', onclick: async () => {
      try { mergeConv((await api(`/conversations/${c.id}/macro/${m.id}`, { method: 'POST' })).conversation); await reloadMsgs(); renderList(); renderHead(); renderInfo(); toast(tr('Đã chạy: {name}', { name: m.name })); } catch (x) { fail(x); }
    } }, icon('zap'), m.name)))));
  }).catch(() => macroBox.remove());

  // Reminders
  const remBox = h('div', { class: 'sgroup' });
  put(remBox, 'rem');
  const drawRem = async () => {
    const { reminders } = await api(`/conversations/${c.id}/reminders`);
    if (!alive()) return;
    const txt = text('rem_text', '', tr('Gọi lại tư vấn…'), { maxLength: 200 });
    const ch = snoozeChoices();
    const when = dropdown({ name: 'rem_when', value: '0', options: ch.map(([l], i) => [String(i), l]) });
    summary('rem', tr(`{n} việc`, { n: reminders.length }));
    remBox.replaceChildren(h('h2', { class: 'stitle' }, tr(`Nhắc việc{v1}`, { v1: reminders.length ? ` (${reminders.length})` : '' })),
      h('div', { class: 'isec stack' },
        ...reminders.map((r) => h('div', { class: 'row sb remrow' }, h('div', { class: 'grow' }, h('div', { class: 'st' }, r.text), h('div', { class: 'ss' }, `${fmtDay(r.due_at)} ${fmtClock(r.due_at)}`)),
          h('button', { class: 'btn ghost sm', onclick: async () => { try { await api(`/reminders/${r.id}`, { method: 'PATCH', body: {} }); drawRem(); } catch (x) { fail(x); } } }, icon('check'), tr('Xong')))),
        h('label', { class: 'field' }, h('span', {}, tr('Việc cần nhớ')), txt),
        h('label', { class: 'field' }, h('span', {}, tr('Nhắc lúc')), when),
        h('button', { class: 'btn ghost full', onclick: async () => {
          try { await api(`/conversations/${c.id}/reminders`, { method: 'POST', body: { due_at: snoozeChoices()[Number(when.value)][1], text: txt.value } }); toast(tr('Đã đặt nhắc việc')); drawRem(); } catch (x) { fail(x); }
        } }, icon('calendar-clock'), tr('Đặt nhắc việc'))));
  };
  drawRem().catch(() => remBox.remove());

  // Bookings
  const bkBox = h('div', { class: 'sgroup' });
  put(bkBox, 'booking');
  const drawBk = async () => {
    const { bookings } = await api(`/conversations/${c.id}/bookings`);
    if (!alive()) return;
    const tour = text('bk_tour', '', tr('Tour Đà Nẵng 3N2Đ'), { maxLength: 120 }), date = text('bk_date', '', '25/12/2026', { maxLength: 20 });
    const people = text('bk_people', '1', '', { type: 'number', min: 1, inputMode: 'numeric' }), amount = text('bk_amount', '', '0', { type: 'number', min: 0, inputMode: 'numeric' }), deposit = text('bk_deposit', '', '0', { type: 'number', min: 0, inputMode: 'numeric' });
    const st = dropdown({ name: 'bk_status', value: 'hold', options: BOOKING_ST });
    summary('booking', tr(`{n} booking`, { n: bookings.length }));
    bkBox.replaceChildren(h('h2', { class: 'stitle' }, `Booking${bookings.length ? ` (${bookings.length})` : ''}`),
      h('div', { class: 'isec stack' },
        ...bookings.map((b) => h('div', { class: 'bkrow' },
          h('div', { class: 'row sb' }, h('b', {}, b.tour), moreMenu(tr('Tùy chọn'), [{ label: tr('Xóa booking'), icon: 'trash-2', danger: true, run: async () => { if (confirm(tr(`Xóa booking "{tour}"?`, { tour: b.tour }))) { try { await api(`/bookings/${b.id}`, { method: 'DELETE' }); drawBk(); } catch (x) { fail(x); } } } }])),
          h('div', { class: 'ss' }, tr(`{v1} · {people} người · {v2} (cọc {v3})`, { v1: b.depart_date || tr('Chưa có ngày'), people: b.people, v2: money(b.amount), v3: money(b.deposit) })),
          dropdown({ name: 'bk_st_' + b.id, value: b.status, options: BOOKING_ST, onchange: async (e) => { try { await api(`/bookings/${b.id}`, { method: 'PATCH', body: { status: e.target.value } }); toast(tr('Đã cập nhật')); } catch (x) { fail(x); } } }))),
        addFold('plus', tr('Thêm booking'), h('label', { class: 'field' }, h('span', {}, tr('Tên tour')), tour), h('label', { class: 'field' }, h('span', {}, tr('Ngày đi')), date),
          h('label', { class: 'field' }, h('span', {}, tr('Số người')), people), h('label', { class: 'field' }, h('span', {}, tr('Tổng tiền (đ)')), amount),
          h('label', { class: 'field' }, h('span', {}, tr('Đã cọc (đ)')), deposit), h('label', { class: 'field' }, h('span', {}, tr('Trạng thái')), st),
          h('button', { class: 'btn', onclick: async () => {
            try { await api(`/conversations/${c.id}/bookings`, { method: 'POST', body: { tour: tour.value, depart_date: date.value, people: people.value, amount: amount.value, deposit: deposit.value, status: st.value } }); toast(tr('Đã thêm booking')); drawBk(); } catch (x) { fail(x); }
          } }, tr('Lưu booking')))));
  };
  drawBk().catch(() => bkBox.remove());

  // Same customer on another channel (same phone number)
  api(`/conversations/${c.id}/related`).then(({ related }) => {
    if (!alive() || !related.length) return;
    put(isec(tr('Cùng khách (cùng số điện thoại)'), ...(related.some((r) => r.unverified) ? [h('p', { class: 'note' }, tr('Có số do khách tự nhập, chưa xác minh. Hãy hỏi lại trước khi coi là cùng một người.'))] : []), ...related.map((r) => h('button', { type: 'button', class: 'srow link', onclick: () => openConv(r.id) },
      h('span', { class: 'sico' }, icon(CH_ICON[r.channel_type] || 'message-circle')), h('div', { class: 'grow' }, h('div', { class: 'st' }, `${r.customer_name} · ${r.channel_name}`), h('div', { class: 'ss' }, r.last_text || '')), icon('chevron-right', 'chev')))), 'root');
  }).catch(() => {});
}

/* ---------- Realtime events: reminders, mentions, overdue replies ---------- */

function featureEvent(ev) {
  if (ev.type === 'reminder') { toast(tr(`Nhắc việc: {customer_name} · {text}`, { customer_name: ev.conversation.customer_name, text: ev.reminder.text })); beep(); return true; }
  if (ev.type === 'mention') { toast(tr(`{v1} nhắc bạn ở {customer_name}: {text}`, { v1: ev.by || tr('Đồng nghiệp'), customer_name: ev.conversation.customer_name, text: ev.text })); beep(); return true; }
  if (ev.type === 'sla') { toast(tr(`Khách {customer_name} chờ quá {v1} phút`, { customer_name: ev.conversation.customer_name, v1: S.me.limits?.sla_minutes || 15 }), true); return true; }
  return false;
}

/* ---------- Keyboard shortcuts (desktop) ---------- */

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

/* ---------- Middle-click scrolling (desktop): press the middle button and drag up/down; the farther from the press point, the faster ---------- */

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
  document.addEventListener('mouseup', (e) => { if (st && e.button === 1 && Math.abs(e.clientY - st.y0) > 12) stop(); }); // drag and release = stop; press and release = stay in scroll mode
  document.addEventListener('keydown', (e) => { if (st && e.key === 'Escape') stop(); }, true);
  window.addEventListener('blur', stop);
  document.addEventListener('wheel', stop, { passive: true });
})();

/* ---------- Conversation board (like Zalo's group board): pinned messages + internal notes ---------- */

function openBoard() {
  const c = byId(S.active); if (!c) return;
  let tab = 'all', close = () => {};
  const body = h('div', {});
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const items = () => {
    const pins = (c.pins || []).map((p) => ({ kind: 'pin', id: p.id, at: p.at, who: p.from === 'customer' ? c.customer_name : p.user_name || tr('Nhân viên'), text: p.text || (p.files ? tr('[Ảnh/Tệp]') : '') }));
    const notes = S.msgs.filter((m) => m.direction === 'note').map((m) => ({ kind: 'note', id: m.id, at: m.created_at, who: m.user_name || tr('Nhân viên'), text: m.text }));
    return (tab === 'pin' ? pins : tab === 'note' ? notes : [...pins, ...notes]).sort((a, b) => b.at - a.at);
  };
  const draw = () => {
    tabs.replaceChildren(...[['all', tr('Tất cả')], ['pin', tr('Tin ghim')], ['note', tr('Ghi chú')]].map(([k, l]) => h('button', { type: 'button', role: 'tab', class: 'tab' + (tab === k ? ' on' : ''), 'aria-selected': String(tab === k), onclick: () => { tab = k; draw(); } }, l)));
    const list = items();
    body.replaceChildren(...(list.length ? list.map((it) => h('div', { class: 'bcard' },
      h('div', { class: 'bhead' }, initial(it.who), h('div', { class: 'grow' }, h('b', {}, it.who), h('div', { class: 'bkind' }, icon(it.kind === 'pin' ? 'pin' : 'sticky-note'), it.kind === 'pin' ? tr('Tin ghim') : tr('Ghi chú nội bộ')))),
      h('div', { class: 'btext' }, it.text),
      h('div', { class: 'bfoot' }, tr(`{v1} lúc {v2}`, { v1: fmtDay(it.at), v2: fmtClock(it.at) }), it.kind === 'pin' ? [' | ', h('button', { type: 'button', class: 'linkbtn', onclick: () => { close(); gotoMsg(it.id); } }, tr('Xem tin nhắn gốc'))] : null)))
      : [h('p', { class: 'note' }, tab === 'note' ? tr('Chưa có ghi chú (chỉ tính các tin đã tải).') : tr('Chưa có tin ghim. Chuột phải vào tin nhắn → Ghim tin nhắn.'))]));
  };
  close = openModal(tr('Bảng tin hội thoại'), tabs, body);
  draw();
}

/* ---------- Link preview (like Zalo): when a link is pasted into the composer and inside message bubbles ---------- */

const URL_RE = /https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/gi;
const lpCache = new Map(); // url → Promise<preview|null> (the same link is not requested twice)
const lpDismissed = new Set();
function fetchPreview(url) {
  if (!lpCache.has(url)) lpCache.set(url, api('/link-preview?url=' + encodeURIComponent(url)).then((r) => r.preview).catch(() => null));
  return lpCache.get(url);
}
/** Turn links in text into clickable ones (new tab, referrer not exposed). */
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
      h('button', { type: 'button', class: 'icon-btn', title: tr('Bỏ xem trước'), html: svg('x'), onclick: () => { lpDismissed.add(url); bar.replaceChildren(); } })));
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

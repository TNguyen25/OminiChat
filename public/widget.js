'use strict';
(() => {
  const key = location.pathname.split('/').filter(Boolean).pop();
  const msgs = document.getElementById('msgs');
  const ta = document.getElementById('ta');
  const form = document.getElementById('form');
  const fileInput = document.getElementById('file');

  // Icon: dùng chung bộ Lucide (icon-set.js) với ứng dụng nhân viên. Không tự vẽ icon.
  document.querySelectorAll('[data-icon]').forEach((el) => {
    const body = window.ICONS && window.ICONS[el.dataset.icon];
    if (body) el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  });

  let visitor = null;
  try { visitor = localStorage.getItem('omnichat_visitor'); } catch { /* chế độ riêng tư */ }
  if (!visitor) {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    visitor = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
    try { localStorage.setItem('omnichat_visitor', visitor); } catch { /* bỏ qua */ }
  }

  const add = (from, text, attachments = [], id = null) => {
    const d = document.createElement('div');
    d.className = 'b ' + from;
    if (id) d.dataset.id = id;
    for (const a of attachments) {
      if (a.image) {
        const img = document.createElement('img');
        img.src = a.url; img.alt = a.name; img.loading = 'lazy'; img.width = 220; img.height = 165;
        img.addEventListener('click', () => window.open(a.url, '_blank', 'noopener'));
        d.append(img);
      } else {
        const link = document.createElement('a');
        link.href = a.url; link.textContent = a.name; link.target = '_blank'; link.rel = 'noopener';
        d.append(link);
      }
    }
    if (text) { const s = document.createElement('span'); s.textContent = text; d.append(s); }
    msgs.append(d);
    msgs.scrollTop = msgs.scrollHeight;
  };

  // Dịch phần chữ tĩnh trong widget.html (khóa = nguyên văn tiếng Việt trong HTML)
  document.title = tr(document.title);
  for (const el of document.querySelectorAll('#title, small, .hello')) el.textContent = tr(el.textContent.trim());
  for (const el of document.querySelectorAll('[placeholder]')) el.placeholder = tr(el.getAttribute('placeholder'));
  for (const el of document.querySelectorAll('[aria-label]')) el.setAttribute('aria-label', tr(el.getAttribute('aria-label')));

  fetch(`/public/${key}/info`).then((r) => r.json()).then((d) => { if (d.name) document.getElementById('title').textContent = d.name; }).catch(() => {});
  fetch(`/public/${key}/messages?visitor=${visitor}`).then((r) => r.json()).then((d) => (d.messages || []).forEach((m) => add(m.from, m.text, m.attachments, m.id))).catch(() => {});

  const es = new EventSource(`/public/${key}/stream?visitor=${visitor}`);
  es.onmessage = (e) => {
    try {
      const m = JSON.parse(e.data);
      const el = m.id ? msgs.querySelector('[data-id="' + m.id + '"]') : null;
      if (m.type === 'recall') { if (el) el.remove(); return; }
      if (m.type === 'edit') { const s = el && el.querySelector('span'); if (s) s.textContent = m.text; return; }
      add('agent', m.text, m.attachments, m.id);
    } catch { /* bỏ qua */ }
  };

  const send = async (text, attachments) => {
    const r = await fetch(`/public/${key}/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitor, text, attachments: attachments.map((a) => a.id) }) });
    if (!r.ok) throw new Error();
  };

  // Sau tin đầu tiên: mời khách để lại thông tin liên hệ (không bắt buộc, chỉ hỏi một lần).
  const ASKED = 'omnichat_contact_' + key;
  const askContact = () => {
    try { if (localStorage.getItem(ASKED)) return; } catch { /* bỏ qua */ }
    if (msgs.querySelector('form.contact')) return;
    const done = () => { try { localStorage.setItem(ASKED, '1'); } catch { /* bỏ qua */ } };
    const field = (id, type, label, auto) => {
      const i = document.createElement('input');
      i.id = id; i.name = id; i.autocomplete = auto;
      Object.assign(i, { type, placeholder: label, maxLength: 120 });
      i.setAttribute('aria-label', label);
      return i;
    };
    const card = document.createElement('form'), title = document.createElement('p'), row = document.createElement('div');
    const name = field('c-name', 'text', tr('Tên của bạn'), 'name');
    const email = field('c-email', 'email', 'Email', 'email');
    const phone = field('c-phone', 'tel', tr('Số điện thoại'), 'tel');
    const ok = document.createElement('button'), skip = document.createElement('button'), err = document.createElement('small');
    card.className = 'contact';
    title.textContent = tr('Để lại thông tin để chúng tôi liên hệ lại (không bắt buộc)');
    ok.type = 'submit'; ok.textContent = tr('Gửi thông tin');
    skip.type = 'button'; skip.className = 'skip'; skip.textContent = tr('Bỏ qua');
    skip.addEventListener('click', () => { done(); card.remove(); });
    row.append(skip, ok);
    card.append(title, name, email, phone, err, row);
    card.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!name.value.trim() && !email.value.trim() && !phone.value.trim()) return card.remove();
      const r = await fetch(`/public/${key}/contact`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visitor, name: name.value.trim(), email: email.value.trim(), phone: phone.value.trim() }) }).catch(() => null);
      if (!r || !r.ok) { err.textContent = tr('Kiểm tra lại email hoặc số điện thoại.'); return; }
      done();
      title.textContent = tr('Cảm ơn bạn, chúng tôi đã nhận thông tin.');
      card.replaceChildren(title);
    });
    msgs.append(card);
    msgs.scrollTop = msgs.scrollHeight;
  };

  document.getElementById('attach').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files[0];
    fileInput.value = '';
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) return add('agent', tr('Ảnh quá lớn (tối đa 5 MB).'));
    try {
      const up = await fetch(`/public/${key}/upload?visitor=${visitor}`, { method: 'POST',
        headers: { 'X-Filename': encodeURIComponent(f.name), 'Content-Type': 'application/octet-stream' }, body: f });
      const data = await up.json().catch(() => ({}));
      if (!up.ok) throw new Error(data.error ? tr(data.error, data.params) : tr('Không tải được ảnh'));
      add('me', '', [data.file]);
      await send('', [data.file]);
      askContact();
    } catch (e) { add('agent', e.message || tr('Không gửi được ảnh, vui lòng thử lại.')); }
  });

  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 120) + 'px'; });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover: hover)').matches) { e.preventDefault(); form.requestSubmit(); }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = ta.value.trim();
    if (!text) return;
    ta.value = ''; ta.style.height = 'auto';
    add('me', text);
    try { await send(text, []); askContact(); } catch { add('agent', tr('Không gửi được tin nhắn, vui lòng thử lại.')); }
  });
})();

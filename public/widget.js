'use strict';
(() => {
  const key = location.pathname.split('/').filter(Boolean).pop();
  const msgs = document.getElementById('msgs');
  const ta = document.getElementById('ta');
  const form = document.getElementById('form');
  const fileInput = document.getElementById('file');

  // Icons: the same Lucide set (icon-set.js) as the staff app. Never draw icons by hand.
  document.querySelectorAll('[data-icon]').forEach((el) => {
    const body = window.ICONS && window.ICONS[el.dataset.icon];
    if (body) el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  });

  let visitor = null;
  try { visitor = localStorage.getItem('omnichat_visitor'); } catch { /* private mode */ }
  if (!visitor) {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    visitor = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
    try { localStorage.setItem('omnichat_visitor', visitor); } catch { /* ignore */ }
  }

  const add = (from, text, attachments = [], id = null) => {
    const d = document.createElement('div');
    d.className = 'b ' + from;
    if (id) d.dataset.id = id;
    for (const a of attachments) {
      if (a.audio) {
        const au = document.createElement('audio');
        au.controls = true; au.preload = 'metadata'; au.src = a.url;
        d.append(au);
      } else if (a.image) {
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
    return d;
  };

  // Translate the static text in widget.html (key = the exact Vietnamese text in the HTML)
  document.title = tr(document.title);
  for (const el of document.querySelectorAll('#title, small, .hello')) el.textContent = tr(el.textContent.trim());
  for (const el of document.querySelectorAll('[placeholder]')) el.placeholder = tr(el.getAttribute('placeholder'));
  for (const el of document.querySelectorAll('[aria-label]')) el.setAttribute('aria-label', tr(el.getAttribute('aria-label')));

  fetch(`/public/${key}/info`).then((r) => r.json()).then((d) => { if (d.name) document.getElementById('title').textContent = d.name; }).catch(() => {});
  fetch(`/public/${key}/messages?visitor=${visitor}`).then((r) => r.json()).then((d) => {
    (d.messages || []).forEach((m) => { const el = add(m.from, m.text, m.attachments, m.id); if (m.cid) { el.dataset.cid = m.cid; dequeue(m.cid); } });
    if (d.survey) askRating();
  }).catch(() => {}).then(() => {
    // messages still waiting from an earlier visit (skip those already on screen)
    for (const q of pending()) if (!bubble(q.cid)) { const el = add('me', q.text, q.files || []); el.dataset.cid = q.cid; el.classList.add('waiting'); }
    flush();
  });

  const es = new EventSource(`/public/${key}/stream?visitor=${visitor}`);
  es.onmessage = (e) => {
    try {
      const m = JSON.parse(e.data);
      const el = m.id ? msgs.querySelector('[data-id="' + m.id + '"]') : null;
      if (m.type === 'survey') { askRating(); return; }
      if (m.type === 'recall') { if (el) el.remove(); return; }
      if (m.type === 'edit') { const s = el && el.querySelector('span'); if (s) s.textContent = m.text; return; }
      add('agent', m.text, m.attachments, m.id);
    } catch { /* ignore */ }
  };

  // Send queue: kept in the browser while the network or server is down, then resent in order without duplicates.
  const QUEUE = 'omnichat_out_' + key;
  let memory = [], flushing = false; // memory: used when storage is unavailable (private mode)
  // always read from storage: several tabs of the same chat share one queue
  const pending = () => { try { return JSON.parse(localStorage.getItem(QUEUE)) || []; } catch { return memory; } };
  const save = (list) => { memory = list; try { localStorage.setItem(QUEUE, JSON.stringify(list)); } catch { /* ignore */ } };
  const dequeue = (cid) => save(pending().filter((q) => q.cid !== cid));
  const bubble = (cid) => msgs.querySelector('[data-cid="' + cid + '"]');
  const flush = async () => {
    if (flushing) return;
    flushing = true;
    try {
      for (let item = pending()[0]; item; item = pending()[0]) {
        const r = await fetch(`/public/${key}/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ visitor, text: item.text, attachments: item.attachments, client_id: item.cid }) }).catch(() => null);
        if (!r || r.status === 429 || r.status >= 500) { for (const q of pending()) bubble(q.cid)?.classList.add('waiting'); break; }
        dequeue(item.cid);
        if (r.ok) { bubble(item.cid)?.classList.remove('waiting'); askContact(); continue; }
        // rejected: do not leave it looking sent, give the text back
        bubble(item.cid)?.remove();
        if (item.text && !ta.value) ta.value = item.text;
        add('agent', tr('Không gửi được tin nhắn, vui lòng thử lại.'));
      }
    } finally { flushing = false; }
  };
  const send = (text, attachments, el) => {
    const cid = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    el.dataset.cid = cid;
    save([...pending(), { cid, text, attachments: attachments.map((a) => a.id), files: attachments }]);
    return flush();
  };
  window.addEventListener('online', flush);
  setInterval(() => { if (pending().length) flush(); }, 8000);

  // The conversation was just closed: invite the customer to rate it 1–5.
  function askRating() {
    if (msgs.querySelector('.rating:not(.done)')) return;
    const card = document.createElement('div'), title = document.createElement('p'), row = document.createElement('div');
    card.className = 'rating';
    title.textContent = tr('Bạn hài lòng với hỗ trợ vừa rồi ở mức nào? (1 là thấp, 5 là cao)');
    for (let n = 1; n <= 5; n++) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = n;
      b.addEventListener('click', async () => {
        const r = await fetch(`/public/${key}/rate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visitor, score: n }) }).catch(() => null);
        if (r && r.status === 404) return card.remove(); // the survey has been cancelled
        if (!r || !r.ok) return;
        card.classList.add('done');
        title.textContent = tr('Cảm ơn bạn đã đánh giá.');
        card.replaceChildren(title);
      });
      row.append(b);
    }
    card.append(title, row);
    msgs.append(card);
    msgs.scrollTop = msgs.scrollHeight;
  }

  // After the first message: invite the customer to leave contact details (optional, asked only once).
  const ASKED = 'omnichat_contact_' + key;
  const askContact = () => {
    try { if (localStorage.getItem(ASKED)) return; } catch { /* ignore */ }
    if (msgs.querySelector('form.contact')) return;
    const done = () => { try { localStorage.setItem(ASKED, '1'); } catch { /* ignore */ } };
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

  // Send one file (a picked image or a just-recorded voice message).
  const sendFile = async (f) => {
    if (f.size > 5 * 1024 * 1024) return add('agent', tr('Tệp quá lớn (tối đa 5 MB).'));
    try {
      const up = await fetch(`/public/${key}/upload?visitor=${visitor}`, { method: 'POST',
        headers: { 'X-Filename': encodeURIComponent(f.name), 'Content-Type': 'application/octet-stream' }, body: f });
      const data = await up.json().catch(() => ({}));
      if (!up.ok) throw new Error(data.error ? tr(data.error, data.params) : tr('Không tải được tệp'));
      await send('', [data.file], add('me', '', [data.file]));
    } catch (e) { add('agent', e.message || tr('Không gửi được tệp, vui lòng thử lại.')); }
  };
  const mic = document.getElementById('mic');
  let rec = null, asking = false;
  mic.addEventListener('click', async () => {
    if (rec) return rec.stop();
    if (asking) return;
    asking = true;
    const type = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
    let stream;
    try { if (!type) throw new Error(); stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return add('agent', tr('Không ghi âm được. Hãy cho phép dùng micro.')); } finally { asking = false; }
    const chunks = [];
    rec = new MediaRecorder(stream, { mimeType: type });
    rec.ondataavailable = (e) => chunks.push(e.data);
    const limit = setTimeout(() => rec && rec.stop(), 180e3);
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      clearTimeout(limit); rec = null; mic.classList.remove('recording');
      sendFile(new File(chunks, 'voice.' + (type === 'audio/mp4' ? 'm4a' : type.split('/')[1]), { type }));
    };
    rec.start(); mic.classList.add('recording');
  });

  document.getElementById('attach').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const f = fileInput.files[0];
    fileInput.value = '';
    if (f) sendFile(f);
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
    await send(text, [], add('me', text));
  });
})();

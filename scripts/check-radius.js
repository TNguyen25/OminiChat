// RATCHET: all corner radii follow ONE scale (public/tokens.css). Raw px for border-radius is forbidden.
// Allowed: var(--r-xs|s|m|full), 0, 50% (circles), inherit. Threshold = 0.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAX_VIOLATIONS = 0;
const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const violations = [];
const lineOf = (t, i) => t.slice(0, i).split('\n').length;

for (const file of fs.readdirSync(pub)) {
  const full = path.join(pub, file);
  if (!fs.statSync(full).isFile() || file === 'tokens.css' || !/\.(css|html|js)$/.test(file) || file === 'icon-set.js' || file === 'sw.js') continue;
  const text = fs.readFileSync(full, 'utf8');
  for (const m of text.matchAll(/border(?:-[a-z]+)*-radius\s*:\s*([^;}"'`]+)/g)) {
    const bad = m[1].trim().split(/\s+/).filter((t) => !(/^var\(--r-(xs|s|m|full)\)$/.test(t) || t === '0' || t === '50%' || t === 'inherit'));
    if (bad.length) violations.push(`${file}:${lineOf(text, m.index)}  ${m[0].trim().slice(0, 70)}`);
  }
}

// NESTED radii: a block inside a card/dialog (already rounded with --r-m) must use a smaller radius (--r-s), otherwise two equal curves look off
// (concentric rule: inner radius = outer radius - padding). Only the "top-level surfaces" below may use --r-m.
// Adding a new --r-m surface = adding it to this list on purpose (it must NOT sit inside another card).
const TOP_LEVEL_SURFACES = new Set(['.brand-row img', '.login-logo img', '.card', '.bubble', '.mode button', '.compose-row textarea', '.nochat img', '.conn', '.tile',
  '.profile', '.slist', '.logout', '.att-img', '.composer.note-on .compose-row', '.dd-menu.sheet', '.dd-menu', '.modal-box', '.dmsg .bubble', '.bcard', '.pinpanel',
  '.linkcard', '.demo-msg']);
const appCss = fs.readFileSync(path.join(pub, 'app.css'), 'utf8');
for (const m of appCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  if (!/border-radius\s*:\s*var\(--r-m\)/.test(m[2])) continue;
  for (const sel of m[1].split(',').map((x) => x.trim().replace(/\s+/g, ' '))) {
    if (!TOP_LEVEL_SURFACES.has(sel)) violations.push(`app.css:${lineOf(appCss, m.index)}  "${sel}" dùng --r-m nhưng không phải bề mặt cấp trên: nếu nằm trong thẻ/hộp thoại hãy dùng --r-s`);
  }
}
if (violations.length > MAX_VIOLATIONS) {
  console.error(`Ratchet "bo góc theo thang --r-*": ${violations.length} vi phạm (tối đa ${MAX_VIOLATIONS}):`);
  for (const v of violations) console.error('  ✗', v);
  process.exit(1);
}
console.log(`Ratchet "bo góc theo thang --r-*": đạt (${violations.length}/${MAX_VIOLATIONS} vi phạm)`);

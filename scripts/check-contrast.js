// RATCHET: secondary text must reach the WCAG AA contrast of 4.5:1 on every background it sits on, in both themes. Threshold = 0.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'app.css'), 'utf8');
const vars = (selector) => {
  const start = css.indexOf(selector);
  const block = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{3,6})\b/g)].map((m) => [m[1], m[2]]));
};
const lum = (hex) => {
  const h = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const bad = [];
for (const [theme, selector] of [['light', ':root, [data-theme="light"] {'], ['dark', '[data-theme="dark"] {\n  color-scheme']]) {
  const v = vars(css.includes(selector) ? selector : selector.replace('\n', '\r\n'));
  for (const fg of ['--text', '--text2', '--muted']) {
    for (const bg of ['--panel', '--bg', '--soft', '--hover', '--note']) {
      if (!v[fg] || !v[bg]) { bad.push(`${theme}: missing ${fg} or ${bg}`); continue; }
      const r = ratio(v[fg], v[bg]);
      if (r < 4.5) bad.push(`${theme}: ${fg} on ${bg} = ${r.toFixed(2)}:1`);
    }
  }
}
// customer widget: greeting line on the page background
const widget = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'widget.css'), 'utf8');
const hello = widget.match(/\.hello \{[^}]*color: (#\w+)/)?.[1], page = widget.match(/body \{[^}]*background: (#\w+)/)?.[1];
if (!hello || !page) bad.push('widget: missing .hello or body colour');
else if (ratio(hello, page) < 4.5) bad.push(`widget: .hello on body = ${ratio(hello, page).toFixed(2)}:1`);

if (bad.length) {
  console.error(`Ratchet "độ tương phản chữ ≥ 4.5:1": ${bad.length} vi phạm (tối đa 0):`);
  for (const b of bad) console.error('  ✗', b);
  process.exit(1);
}
console.log('Ratchet "độ tương phản chữ ≥ 4.5:1": đạt (0/0 vi phạm)');

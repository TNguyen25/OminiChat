// Ratchet: CSS braces must balance and every important main-layout rule must still exist.
// A rule's opening line deleted by mistake makes the browser ignore / mis-nest EVERY rule after it (e.g. the list loses its height limit and the whole page scrolls).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.join(__dirname, '..', 'public', 'app.css');
const css = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
const violations = [];
let depth = 0;
css.split('\n').forEach((line, i) => {
  for (const ch of line) {
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    if (depth < 0) { violations.push(`app.css:${i + 1}  dư dấu } (thiếu dòng mở quy tắc phía trên)`); depth = 0; }
  }
  // a rule that opens outside @media must be a selector, not a bare declaration at top level
  if (depth === 0 && /^\s+[a-z-]+\s*:[^{}]*;\s*$/i.test(line) && !/^\s*[a-z-]+\s*:[^{}]*\{/.test(line)) violations.push(`app.css:${i + 1}  khai báo nằm ngoài quy tắc: "${line.trim().slice(0, 60)}"`);
});
if (depth !== 0) violations.push(`app.css  ngoặc không cân bằng (còn ${depth} dấu { chưa đóng)`);
for (const sel of ['.app', '.listcol', '.main', '.convs', '.msgs', '.chat-head', '.rail']) {
  if (!new RegExp('(^|[\\n,}\\s])' + sel.replace('.', '\\.') + '\\s*[{,]').test(css)) violations.push(`app.css  thiếu quy tắc cho "${sel}"`);
}
// The input inside a search frame must be excluded from the shared style, or it becomes a box within a box.
for (const m of css.matchAll(/^input:not\(\[type="checkbox"\]\)[^{]*\{/gm)) {
  if (!m[0].includes(':not(:where(.search input))')) violations.push('app.css  quy tắc ô nhập chung chưa loại trừ ô tìm kiếm');
}
// Buttons with icon + text: the spacing lives in the shared button rule so the icon never sticks to the text.
if (!/^\.btn \{[^}]*\bgap:/m.test(css)) violations.push('app.css  .btn thiếu gap giữa icon và chữ');
// Links styled as buttons must look like buttons (no underline).
if (!/^\.btn \{[^}]*text-decoration:\s*none/m.test(css)) violations.push('app.css  .btn thiếu text-decoration: none');
if (violations.length) {
  console.log(`Ratchet "CSS cân bằng & còn đủ quy tắc khung chính": ${violations.length} vi phạm (tối đa 0):`);
  violations.slice(0, 20).forEach((v) => console.log('  ✗ ' + v));
  process.exit(1);
}
console.log('Ratchet "CSS cân bằng & còn đủ quy tắc khung chính": đạt (0/0 vi phạm)');

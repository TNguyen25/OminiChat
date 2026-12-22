// Ratchet: CSS phải cân bằng ngoặc và mọi quy tắc quan trọng của khung chính phải còn tồn tại.
// Một dòng mở quy tắc bị xoá nhầm sẽ làm trình duyệt bỏ qua / lồng sai TẤT CẢ quy tắc phía sau (ví dụ: danh sách mất giới hạn chiều cao, cả trang cuộn theo).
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
  // quy tắc mở ra ngoài @media phải là selector, không được là khai báo trơ trọi ở cấp ngoài cùng
  if (depth === 0 && /^\s+[a-z-]+\s*:[^{}]*;\s*$/i.test(line) && !/^\s*[a-z-]+\s*:[^{}]*\{/.test(line)) violations.push(`app.css:${i + 1}  khai báo nằm ngoài quy tắc: "${line.trim().slice(0, 60)}"`);
});
if (depth !== 0) violations.push(`app.css  ngoặc không cân bằng (còn ${depth} dấu { chưa đóng)`);
for (const sel of ['.app', '.listcol', '.main', '.convs', '.msgs', '.chat-head', '.rail']) {
  if (!new RegExp('(^|[\\n,}\\s])' + sel.replace('.', '\\.') + '\\s*[{,]').test(css)) violations.push(`app.css  thiếu quy tắc cho "${sel}"`);
}
// Ô nhập nằm trong khung tìm kiếm phải được loại khỏi kiểu chung, nếu không sẽ thành hộp lồng trong hộp.
for (const m of css.matchAll(/^input:not\(\[type="checkbox"\]\)[^{]*\{/gm)) {
  if (!m[0].includes(':not(:where(.search input))')) violations.push('app.css  quy tắc ô nhập chung chưa loại trừ ô tìm kiếm');
}
// Nút có icon + chữ: khoảng cách nằm ở quy tắc nút chung, không để icon dính chữ.
if (!/^\.btn \{[^}]*\bgap:/m.test(css)) violations.push('app.css  .btn thiếu gap giữa icon và chữ');
// Liên kết dùng kiểu nút phải trông như nút (không gạch chân).
if (!/^\.btn \{[^}]*text-decoration:\s*none/m.test(css)) violations.push('app.css  .btn thiếu text-decoration: none');
if (violations.length) {
  console.log(`Ratchet "CSS cân bằng & còn đủ quy tắc khung chính": ${violations.length} vi phạm (tối đa 0):`);
  violations.slice(0, 20).forEach((v) => console.log('  ✗ ' + v));
  process.exit(1);
}
console.log('Ratchet "CSS cân bằng & còn đủ quy tắc khung chính": đạt (0/0 vi phạm)');

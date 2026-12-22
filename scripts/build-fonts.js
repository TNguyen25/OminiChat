// Sao chép phông chữ tự lưu (OFL) từ node_modules vào public/fonts và sinh public/fonts.css.
// Tự lưu vì app đặt CSP "default-src 'self'" (không tải font từ Google) và để chạy được khi mất mạng.
// Chỉ lấy 3 bộ ký tự: latin, latin-ext, vietnamese. Trình duyệt chỉ tải tệp khi thật sự cần (unicode-range + đang dùng font đó).
//   npm run fonts
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public', 'fonts');
const SUBSETS = ['latin', 'latin-ext', 'vietnamese'];
const FONTS = [
  { pkg: '@fontsource-variable/inter', family: 'Inter Variable', file: (s) => `inter-${s}-wght-normal.woff2`, weight: '100 900' },
  { pkg: '@fontsource-variable/nunito', family: 'Nunito Variable', file: (s) => `nunito-${s}-wght-normal.woff2`, weight: '200 1000' },
  { pkg: '@fontsource-variable/lexend', family: 'Lexend Variable', file: (s) => `lexend-${s}-wght-normal.woff2`, weight: '100 900' },
  ...[400, 500, 600, 700, 800].map((w) => ({ pkg: '@fontsource/be-vietnam-pro', family: 'Be Vietnam Pro', file: (s) => `be-vietnam-pro-${s}-${w}-normal.woff2`, weight: String(w) })),
];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'licenses'), { recursive: true });
let css = '/* TỆP SINH TỰ ĐỘNG bởi scripts/build-fonts.js. Không sửa tay. Giấy phép OFL: xem public/fonts/licenses/. */\n';
const licensed = new Set();
for (const f of FONTS) {
  const dir = path.join(root, 'node_modules', f.pkg);
  const ranges = JSON.parse(fs.readFileSync(path.join(dir, 'unicode.json'), 'utf8'));
  for (const s of SUBSETS) {
    const name = f.file(s);
    fs.copyFileSync(path.join(dir, 'files', name), path.join(out, name));
    css += `@font-face { font-family: "${f.family}"; font-style: normal; font-display: swap; font-weight: ${f.weight}; src: url("/fonts/${name}") format("woff2"); unicode-range: ${ranges[s]}; }\n`;
  }
  if (!licensed.has(f.pkg)) { licensed.add(f.pkg); fs.copyFileSync(path.join(dir, 'LICENSE'), path.join(out, 'licenses', `${f.pkg.split('/')[1]}.txt`)); }
}
fs.writeFileSync(path.join(root, 'public', 'fonts.css'), css);
const size = fs.readdirSync(out).filter((n) => n.endsWith('.woff2')).reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0);
console.log(`Đã tạo public/fonts.css + ${fs.readdirSync(out).length - 1} tệp font (${(size / 1024).toFixed(0)} KB)`);

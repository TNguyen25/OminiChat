// Sinh TOÀN BỘ icon của dự án từ MỘT nguồn: Lucide (https://lucide.dev, giấy phép ISC, gói npm "lucide-static").
// Không tự vẽ icon. Muốn thêm icon: thêm tên Lucide vào USED rồi chạy `npm run icons`.
//
// Đầu ra:
//   public/icon-set.js            window.ICONS = { "tên-lucide": "<path…/>" }  (dùng chung cho app + khung chat khách)
//   public/icons/icon.svg         logo PWA (Lucide "message-circle-more" trên nền xanh)
//   public/icons/icon-192.png, icon-512.png, icon-maskable-512.png
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LUCIDE = path.join(root, 'node_modules', 'lucide-static');
const pub = path.join(root, 'public');

export const USED = [
  'mic', 'square', 'message-circle', 'users', 'settings', 'search', 'send', 'chevron-left', 'info', 'file-text', 'check',
  'paperclip', 'smile', 'chart-column', 'reply', 'x', 'file', 'user', 'clock', 'sticky-note', 'eye', 'pen-line',
  'message-circle-more', 'plus', 'eye-off', 'circle-alert', 'type', 'sun', 'moon', 'monitor', 'rotate-ccw',
  'bell',
  'palette',
  'volume-2',
  'shield-check',
  'log-out',
  'chevron-right',
  'chevron-down',
  'pencil',
  'ellipsis',
  'funnel',
  'chevron-up',
  'copy',
  'thumbs-up',
  'image',
  'layout-list',
  'chevrons-up-down',
  'undo-2',
  'calendar-clock',
  'zap',
  'sliders-horizontal',
  'history',
  'globe',
  'messages-square',
  'message-square',
  'pin',
  'mail',
  'forward',
  'alarm-clock',
  'trash-2',
  'plug',
  'message-square-text',
  'user-plus',
  'download',
  'contact',
];
const LOGO = 'message-circle-more';

function inner(name) {
  const file = path.join(LUCIDE, 'icons', `${name}.svg`);
  if (!fs.existsSync(file)) throw new Error(`Lucide không có icon "${name}"`);
  const svg = fs.readFileSync(file, 'utf8');
  const m = svg.match(/<svg[^>]*>([\s\S]*?)<\/svg>/);
  if (!m) throw new Error(`Không đọc được ${file}`);
  return m[1].replace(/\s+/g, ' ').replace(/> </g, '><').trim();
}

const version = JSON.parse(fs.readFileSync(path.join(LUCIDE, 'package.json'), 'utf8')).version;

// 1) Bộ icon cho giao diện
const set = Object.fromEntries(USED.map((n) => [n, inner(n)]));
fs.writeFileSync(path.join(pub, 'icon-set.js'),
  `/* TỆP SINH TỰ ĐỘNG bởi scripts/build-icons.js từ lucide-static v${version} (ISC). Không sửa tay. */\n`
  + `window.ICONS = ${JSON.stringify(set, null, 1)};\n`);

// 2) Logo PWA
const stroke = 'fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const logo = (scale, rounded) => {
  const size = 24 * scale, off = (512 - size) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512"${rounded ? ' rx="112"' : ''} fill="#0068ff"/>`
    + `<g transform="translate(${off} ${off}) scale(${scale})" ${stroke}>${inner(LOGO)}</g></svg>`;
};
fs.mkdirSync(path.join(pub, 'icons'), { recursive: true });
fs.writeFileSync(path.join(pub, 'icons', 'icon.svg'), logo(13.3, true));
const png = (svg, px) => new Resvg(svg, { fitTo: { mode: 'width', value: px } }).render().asPng();
fs.writeFileSync(path.join(pub, 'icons', 'icon-192.png'), png(logo(13.3, true), 192));
fs.writeFileSync(path.join(pub, 'icons', 'icon-512.png'), png(logo(13.3, true), 512));
// Maskable: nền phủ kín, biểu tượng nhỏ lại để nằm trong vùng an toàn (~66%).
fs.writeFileSync(path.join(pub, 'icons', 'icon-maskable-512.png'), png(logo(9.6, false), 512));

console.log(`Đã tạo ${USED.length} icon từ lucide-static v${version} + logo PWA.`);

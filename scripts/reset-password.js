// Đặt lại mật khẩu từ máy chủ (khi quản trị viên bị khóa ngoài). Dùng:
//   npm run reset-password -- <tên đăng nhập> [mật khẩu mới]
// Không nhập mật khẩu thì tạo ngẫu nhiên và in ra. Cần đặt DATA_DIR giống lúc chạy server nếu bạn có đặt.
// Đăng xuất mọi phiên đang mở của tài khoản đó. Nên đổi lại mật khẩu sau khi vào được.
import crypto from 'node:crypto';
import { db } from '../server/db.js';
import { hashPassword } from '../server/core.js';

const [username, given] = process.argv.slice(2);
if (!username) { console.error('Cách dùng: npm run reset-password -- <tên đăng nhập> [mật khẩu mới]'); process.exit(1); }
const user = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
if (!user) { console.error(`Không có tài khoản "${username}". Các tài khoản: ${db.prepare('SELECT username FROM users').all().map((u) => u.username).join(', ')}`); process.exit(1); }
const password = given || crypto.randomBytes(9).toString('base64url');
if (password.length < 8) { console.error('Mật khẩu tối thiểu 8 ký tự'); process.exit(1); }
db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), user.id);
db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
console.log(`Đã đặt lại mật khẩu cho "${username}" và đăng xuất các phiên đang mở.${given ? '' : `\nMật khẩu mới: ${password}`}`);

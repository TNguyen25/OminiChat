import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.DATA_DIR || path.join(root, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'chat.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
/** Chuẩn hóa để tìm không phân biệt hoa/thường và dấu tiếng Việt (đ → d). Dùng cả trong SQL (chỉ mục tìm kiếm) lẫn JS. */
export const normVi = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
db.function('normvi', { deterministic: true }, normVi);

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','manager','agent')),
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL CHECK (type IN ('web','facebook','zalo','telegram')),
  name TEXT NOT NULL,
  key TEXT NOT NULL UNIQUE,
  config TEXT NOT NULL DEFAULT '{}',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS user_channels (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, channel_id)
);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  avatar_color INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE (channel_id, external_id)
);
CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  customer_id INTEGER NOT NULL UNIQUE REFERENCES customers(id) ON DELETE CASCADE,
  assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  tags TEXT NOT NULL DEFAULT '[]',
  unread INTEGER NOT NULL DEFAULT 0,
  last_text TEXT NOT NULL DEFAULT '',
  last_message_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_conv_last ON conversations(last_message_at DESC);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('in','out','note','system')),
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sent',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_msg_conv ON messages(conversation_id, id);
CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sub TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  owner TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
`);

// Nâng cấp CSDL cũ: thêm cột mới nếu chưa có.
/* Thông tin ứng dụng nền tảng (Meta / Zalo) nhập một lần để kết nối kênh bằng đăng nhập. Tách khỏi `settings` vì có khóa bí mật. */
db.exec('CREATE TABLE IF NOT EXISTS platform_apps (type TEXT PRIMARY KEY, config TEXT NOT NULL DEFAULT \'{}\')');

/* CSDL cũ: bảng channels có CHECK chưa cho phép 'telegram' → dựng lại theo quy trình 12 bước của SQLite (tắt khóa ngoại để không xóa dây chuyền). */
if (!/telegram/.test(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'channels'").get().sql)) {
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN');
  try {
    db.exec(`CREATE TABLE channels_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK (type IN ('web','facebook','zalo','telegram')),
      name TEXT NOT NULL, key TEXT NOT NULL UNIQUE, config TEXT NOT NULL DEFAULT '{}',
      active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL)`);
    db.exec('INSERT INTO channels_new SELECT id, type, name, key, config, active, created_at FROM channels');
    db.exec('DROP TABLE channels; ALTER TABLE channels_new RENAME TO channels');
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; } finally { db.exec('PRAGMA foreign_keys = ON'); }
}

function addColumn(table, column, ddl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (cols.includes(column)) return false;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  return true;
}
addColumn('templates', 'shortcut', "TEXT NOT NULL DEFAULT ''");
addColumn('messages', 'edited_at', 'INTEGER');
addColumn('messages', 'attachments', "TEXT NOT NULL DEFAULT '[]'");
addColumn('messages', 'reply_to', 'INTEGER');
addColumn('conversations', 'first_reply_at', 'INTEGER');
addColumn('customers', 'email', "TEXT NOT NULL DEFAULT ''");
addColumn('customers', 'phone_self', 'INTEGER NOT NULL DEFAULT 0'); // 1 = khách tự nhập trên website, nhân viên chưa sửa/xác nhận
// Người gửi tin ở dòng xem trước: NULL = khách, 0 = tin tự động, còn lại = mã nhân viên. Chữ "Bạn/Tự động" do trình duyệt ghép.
if (addColumn('conversations', 'last_sender', 'INTEGER')) {
  db.exec(`UPDATE conversations SET last_sender = (SELECT CASE WHEN m.direction = 'out' THEN COALESCE(m.user_id, 0) END
      FROM messages m WHERE m.conversation_id = conversations.id AND m.direction IN ('in','out') ORDER BY m.id DESC LIMIT 1);
    UPDATE conversations SET last_text = substr(last_text, 6) WHERE last_sender IS NOT NULL AND last_text LIKE 'Bạn: %';
    UPDATE conversations SET last_text = substr(last_text, 11) WHERE last_sender IS NOT NULL AND last_text LIKE 'Tự động: %';`);
}
addColumn('conversations', 'pinned', 'INTEGER NOT NULL DEFAULT 0');
addColumn('conversations', 'snooze_until', 'INTEGER NOT NULL DEFAULT 0');
addColumn('messages', 'reactions', "TEXT NOT NULL DEFAULT '{}'");
addColumn('messages', 'seen_at', 'INTEGER');
addColumn('messages', 'recalled_at', 'INTEGER');
addColumn('messages', 'client_id', 'TEXT'); // mã do trình duyệt sinh: gửi lại khi mất mạng không tạo tin trùng
addColumn('messages', 'ext_ids', 'TEXT'); // mã tin ở kênh ngoài (Telegram) để sửa / thu hồi
addColumn('conversations', 'survey_pending', 'INTEGER NOT NULL DEFAULT 0');
db.exec(`CREATE TABLE IF NOT EXISTS ratings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  score INTEGER NOT NULL,
  at INTEGER NOT NULL
)`);
addColumn('conversations', 'pinned_msg', 'INTEGER NOT NULL DEFAULT 0');
addColumn('conversations', 'pins', "TEXT NOT NULL DEFAULT '[]'");
addColumn('users', 'status', "TEXT NOT NULL DEFAULT 'ready'");
addColumn('users', 'max_load', 'INTEGER NOT NULL DEFAULT 0');
addColumn('users', 'totp_secret', "TEXT NOT NULL DEFAULT ''");
addColumn('users', 'totp_pending', "TEXT NOT NULL DEFAULT ''");
addColumn('customers', 'stage', "TEXT NOT NULL DEFAULT 'new'");
addColumn('customers', 'fields', "TEXT NOT NULL DEFAULT '{}'");
addColumn('conversations', 'last_auto_at', 'INTEGER NOT NULL DEFAULT 0');
addColumn('conversations', 'sla_alerted', 'INTEGER NOT NULL DEFAULT 0');
db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  due_at INTEGER NOT NULL, text TEXT NOT NULL DEFAULT '', done INTEGER NOT NULL DEFAULT 0, notified INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  tour TEXT NOT NULL DEFAULT '', depart_date TEXT NOT NULL DEFAULT '', people INTEGER NOT NULL DEFAULT 1,
  amount INTEGER NOT NULL DEFAULT 0, deposit INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'hold', note TEXT NOT NULL DEFAULT '',
  created_by INTEGER, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, user_id INTEGER, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT, keyword TEXT NOT NULL, channel_id INTEGER NOT NULL DEFAULT 0,
  action TEXT NOT NULL, value TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS macros (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, actions TEXT NOT NULL DEFAULT '[]'
);
`);
addColumn('audit', 'changes', "TEXT NOT NULL DEFAULT '[]'");
addColumn('audit', 'conv_id', 'INTEGER NOT NULL DEFAULT 0');

export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const now = () => Date.now();

/** Chạy nhiều lệnh trong một transaction. */
export function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/* ---------- Chỉ mục tìm kiếm toàn văn (FTS5) cho tin nhắn thường (khách + nhân viên) ----------
   Lưu bản đã bỏ dấu; trigger tự giữ đồng bộ khi thêm / sửa / thu hồi / xóa tin. */
db.exec(`
CREATE VIRTUAL TABLE IF NOT EXISTS msg_fts USING fts5(t, tokenize = 'unicode61');
CREATE TRIGGER IF NOT EXISTS msg_fts_ai AFTER INSERT ON messages WHEN new.direction IN ('in','out') AND new.text != ''
BEGIN INSERT INTO msg_fts(rowid, t) VALUES (new.id, normvi(new.text)); END;
CREATE TRIGGER IF NOT EXISTS msg_fts_au AFTER UPDATE OF text, recalled_at ON messages WHEN new.direction IN ('in','out')
BEGIN
  DELETE FROM msg_fts WHERE rowid = old.id;
  INSERT INTO msg_fts(rowid, t) SELECT new.id, normvi(new.text) WHERE new.recalled_at IS NULL AND new.text != '';
END;
CREATE TRIGGER IF NOT EXISTS msg_fts_ad AFTER DELETE ON messages BEGIN DELETE FROM msg_fts WHERE rowid = old.id; END;
`);
if (db.prepare('SELECT 1 FROM msg_fts LIMIT 1').get() === undefined && db.prepare('SELECT 1 FROM messages LIMIT 1').get()) {
  db.exec("INSERT INTO msg_fts(rowid, t) SELECT id, normvi(text) FROM messages WHERE direction IN ('in','out') AND text != '' AND recalled_at IS NULL");
}

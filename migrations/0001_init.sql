-- Aceh Camera Production v1 schema foundation for Cloudflare D1 (SQLite).
-- Indexes are defined on schedule, status, and timestamp columns to keep rows scanned minimal on D1 Free.

CREATE TABLE IF NOT EXISTS staff (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'owner')),
  pin_hash TEXT NOT NULL,
  pin_salt TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL REFERENCES staff(id),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_staff ON sessions(staff_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  checklist_kind TEXT NOT NULL DEFAULT '',
  total_qty INTEGER NOT NULL DEFAULT 0 CHECK (total_qty >= 0),
  damaged_qty INTEGER NOT NULL DEFAULT 0 CHECK (damaged_qty >= 0),
  min_dp INTEGER NOT NULL DEFAULT 0 CHECK (min_dp >= 0),
  rate_6 INTEGER NOT NULL DEFAULT 0 CHECK (rate_6 >= 0),
  rate_12 INTEGER NOT NULL DEFAULT 0 CHECK (rate_12 >= 0),
  rate_24 INTEGER NOT NULL DEFAULT 0 CHECK (rate_24 >= 0),
  kit_json TEXT NOT NULL DEFAULT '[]',
  verified INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_items_cat_archived ON items(category, archived);
CREATE INDEX IF NOT EXISTS idx_items_name ON items(name);

CREATE TABLE IF NOT EXISTS invoice_counters (
  prefix TEXT PRIMARY KEY,
  last_seq INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  guarantee TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  admin_code TEXT NOT NULL,
  created_by TEXT REFERENCES staff(id),
  discount INTEGER NOT NULL DEFAULT 0 CHECK (discount >= 0),
  fee INTEGER NOT NULL DEFAULT 0 CHECK (fee >= 0),
  reschedules INTEGER NOT NULL DEFAULT 0 CHECK (reschedules >= 0),
  cancelled INTEGER NOT NULL DEFAULT 0,
  drive_status TEXT NOT NULL DEFAULT 'pending',
  drive_file_id TEXT,
  drive_revision INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_cancelled ON orders(cancelled);

CREATE TABLE IF NOT EXISTS order_lines (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id),
  item_name_snapshot TEXT NOT NULL,
  kind_name TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty >= 1),
  price INTEGER NOT NULL CHECK (price >= 0),
  rate6_snapshot INTEGER NOT NULL DEFAULT 0 CHECK (rate6_snapshot >= 0),
  status TEXT NOT NULL CHECK (status IN ('booking', 'rented')),
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  check_plan_json TEXT,
  check_out_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_lines_overlap ON order_lines(item_id, status, start_at, end_at);
CREATE INDEX IF NOT EXISTS idx_lines_order ON order_lines(order_id);

CREATE TABLE IF NOT EXISTS order_returns (
  id TEXT PRIMARY KEY,
  line_id TEXT NOT NULL REFERENCES order_lines(id) ON DELETE CASCADE,
  qty INTEGER NOT NULL CHECK (qty >= 1),
  condition TEXT NOT NULL CHECK (condition IN ('Normal', 'Rusak')),
  note TEXT NOT NULL DEFAULT '',
  check_in_json TEXT,
  late_hours INTEGER NOT NULL DEFAULT 0 CHECK (late_hours >= 0),
  late_fee INTEGER NOT NULL DEFAULT 0 CHECK (late_fee >= 0),
  returned_at TEXT NOT NULL,
  actor_code TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_returns_line ON order_returns(line_id);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('DP', 'Bayar', 'Refund')),
  method TEXT NOT NULL CHECK (method IN ('Tunai', 'Transfer', 'QRIS')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  note TEXT NOT NULL DEFAULT '',
  paid_at TEXT NOT NULL,
  actor_code TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_paid_at ON payments(paid_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_code TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  action TEXT NOT NULL,
  target_id TEXT,
  detail TEXT NOT NULL DEFAULT '',
  before_json TEXT,
  after_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs(actor_code, created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

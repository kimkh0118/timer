-- 배포 사이트 표(Cloudflare D1). lib/db.mjs의 Node 표와 같아요.
CREATE TABLE IF NOT EXISTS downloads (
  product TEXT NOT NULL, version TEXT NOT NULL, os TEXT NOT NULL, file TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0, last_at TEXT,
  PRIMARY KEY (product, version, file)
);
CREATE TABLE IF NOT EXISTS download_days (
  product TEXT NOT NULL, os TEXT NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (product, os, day)
);
CREATE TABLE IF NOT EXISTS inquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL,
  product TEXT NOT NULL, app_version TEXT, os TEXT NOT NULL, os_version TEXT,
  title TEXT NOT NULL, description TEXT NOT NULL, steps TEXT, contact TEXT,
  ip_hash TEXT, user_agent TEXT, status TEXT NOT NULL DEFAULT 'new', forwarded INTEGER NOT NULL DEFAULT 0,
  user_id INTEGER, reply TEXT, replied_at TEXT
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, google_sub TEXT NOT NULL UNIQUE, email TEXT NOT NULL,
  name TEXT NOT NULL, created_at TEXT NOT NULL, last_login TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reviews (
  product TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5), body TEXT NOT NULL DEFAULT '',
  app_version TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (product, user_id)
);

// 사이트 저장소: 다운로드 요청 수와 오류 문의를 SQLite 파일 하나에 둬요(Node 22.13+ 내장 node:sqlite).
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";

export function openDb(dir) {
  let file = ":memory:";
  if (dir !== ":memory:") { mkdirSync(dir, { recursive: true }); file = path.join(dir, "site.db"); }
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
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
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL,
      product TEXT NOT NULL, app_version TEXT, os TEXT NOT NULL, os_version TEXT,
      title TEXT NOT NULL, description TEXT NOT NULL, steps TEXT, contact TEXT,
      ip_hash TEXT, user_agent TEXT, status TEXT NOT NULL DEFAULT 'new', forwarded INTEGER NOT NULL DEFAULT 0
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
    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('apps', 'web')),
      name TEXT NOT NULL,
      summary TEXT NOT NULL,
      url TEXT NOT NULL,
      UNIQUE (kind, url)
    );
  `);
  // 예전 DB에 로그인·답변 칸을 더해요(이미 있으면 그냥 지나가요).
  const cols = new Set(db.prepare("PRAGMA table_info(inquiries)").all().map(c => c.name));
  for (const [c, t] of [["user_id", "INTEGER"], ["reply", "TEXT"], ["replied_at", "TEXT"]]) if (!cols.has(c)) db.exec(`ALTER TABLE inquiries ADD COLUMN ${c} ${t}`);
  const projectColumns = new Set(db.prepare("PRAGMA table_info(projects)").all().map(c => c.name));
  for (const [column, type] of [["image_type", "TEXT"], ["image_data", "BLOB"], ["file_name", "TEXT"], ["file_data", "BLOB"]]) {
    if (!projectColumns.has(column)) db.exec(`ALTER TABLE projects ADD COLUMN ${column} ${type}`);
  }
  // 한 번의 다운로드 요청 = 한 트랜잭션. 동시에 들어와도 SQLite가 차례로 더해서 빠지지 않아요.
  const bump = db.prepare(`INSERT INTO downloads (product, version, os, file, count, last_at) VALUES (?, ?, ?, ?, 1, ?)
    ON CONFLICT (product, version, file) DO UPDATE SET count = count + 1, last_at = excluded.last_at`);
  const bumpDay = db.prepare(`INSERT INTO download_days (product, os, day, count) VALUES (?, ?, ?, 1)
    ON CONFLICT (product, os, day) DO UPDATE SET count = count + 1`);
  const addInq = db.prepare(`INSERT INTO inquiries (created_at, product, app_version, os, os_version, title, description, steps, contact, ip_hash, user_agent, user_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const now = () => new Date().toISOString();
  return {
    projectFile(id) {
      return db.prepare("SELECT file_name, file_data FROM projects WHERE id = ? AND kind = 'apps'").get(id);
    },
    projectImage(id) {
      return db.prepare("SELECT image_type, image_data FROM projects WHERE id = ?").get(id);
    },
    projects(kind) {
      return db.prepare("SELECT id, name, summary, url, image_type, file_name FROM projects WHERE kind = ? ORDER BY id DESC").all(kind);
    },
    addProject(kind, name, summary, url, imageType = null, imageData = null, fileName = null, fileData = null) {
      return db.prepare("INSERT INTO projects (kind, name, summary, url, image_type, image_data, file_name, file_data) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (kind, url) DO NOTHING").run(kind, name, summary, url, imageType, imageData, fileName, fileData).changes > 0;
    },
    db,
    countDownload(product, version, os, file) {
      const now = new Date().toISOString();
      db.exec("BEGIN IMMEDIATE");
      try { bump.run(product, version, os, file, now); bumpDay.run(product, os, now.slice(0, 10)); db.exec("COMMIT"); }
      catch (e) { db.exec("ROLLBACK"); throw e; }
    },
    stats() {
      const rows = db.prepare("SELECT product, version, os, file, count, last_at FROM downloads ORDER BY product, version DESC, os, file").all();
      const byOs = db.prepare("SELECT product, os, SUM(count) AS count FROM downloads GROUP BY product, os").all();
      const total = db.prepare("SELECT product, SUM(count) AS count FROM downloads GROUP BY product").all();
      return { rows: rows.map(r => ({ ...r })), byOs: byOs.map(r => ({ ...r })), total: total.map(r => ({ ...r })) };
    },
    addInquiry(x) {
      const r = addInq.run(new Date().toISOString(), x.product, x.version, x.os, x.osVersion, x.title, x.description, x.steps, x.contact || null, x.ipHash, x.userAgent, x.userId ?? null);
      return Number(r.lastInsertRowid);
    },
    markForwarded(id) { db.prepare("UPDATE inquiries SET forwarded = 1 WHERE id = ?").run(id); },
    inquiries(limit = 200) {
      return db.prepare(`SELECT i.*, u.email AS user_email, u.name AS user_name FROM inquiries i LEFT JOIN users u ON u.id = i.user_id ORDER BY i.id DESC LIMIT ?`).all(limit).map(r => ({ ...r }));
    },
    inquiriesOf(userId) { return db.prepare("SELECT * FROM inquiries WHERE user_id = ? ORDER BY id DESC").all(userId).map(r => ({ ...r })); },
    reply(id, text, status) {
      return db.prepare("UPDATE inquiries SET reply = ?, replied_at = ?, status = ? WHERE id = ?").run(text, text ? now() : null, status, id).changes > 0;
    },
    // ── 로그인 ──
    upsertUser({ sub, email, name }) {
      const t = now();
      db.prepare(`INSERT INTO users (google_sub, email, name, created_at, last_login) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email, name = excluded.name, last_login = excluded.last_login`).run(sub, email, name, t, t);
      return { ...db.prepare("SELECT * FROM users WHERE google_sub = ?").get(sub) };
    },
    createSession(id, userId, days = 30) { db.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(id, userId, Date.now() + days * 864e5); },
    sessionUser(id) {
      const r = db.prepare("SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?").get(id, Date.now());
      return r ? { ...r } : null;
    },
    deleteSession(id) { db.prepare("DELETE FROM sessions WHERE id = ? OR expires_at < ?").run(id, Date.now()); },
    // ── 리뷰 ──
    saveReview(product, userId, rating, body, version) {
      const t = now();
      db.prepare(`INSERT INTO reviews (product, user_id, rating, body, app_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (product, user_id) DO UPDATE SET rating = excluded.rating, body = excluded.body, app_version = excluded.app_version, updated_at = excluded.updated_at`).run(product, userId, rating, body, version, t, t);
    },
    deleteReview(product, userId) { db.prepare("DELETE FROM reviews WHERE product = ? AND user_id = ?").run(product, userId); },
    reviews(product, limit = 50) {
      return db.prepare(`SELECT r.*, u.name FROM reviews r JOIN users u ON u.id = r.user_id WHERE r.product = ? ORDER BY r.updated_at DESC LIMIT ?`).all(product, limit).map(r => ({ ...r }));
    },
    ratingSummary(product) {
      const r = db.prepare("SELECT COUNT(*) AS n, AVG(rating) AS avg FROM reviews WHERE product = ?").get(product);
      const dist = Object.fromEntries(db.prepare("SELECT rating, COUNT(*) AS n FROM reviews WHERE product = ? GROUP BY rating").all(product).map(x => [x.rating, x.n]));
      return { count: r.n, avg: r.n ? Math.round(r.avg * 10) / 10 : null, dist };
    },
    setStatus(id, status) { db.prepare("UPDATE inquiries SET status = ? WHERE id = ?").run(status, id); },
    close() { db.close(); },
  };
}

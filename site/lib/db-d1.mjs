// Cloudflare D1 저장소 — lib/db.mjs(Node SQLite)와 같은 메서드를 비동기로 제공해요. 표는 migrations/0001_init.sql.
export function d1Store(db) {
  const now = () => new Date().toISOString();
  const all = async (sql, ...a) => (await db.prepare(sql).bind(...a).all()).results;
  const first = (sql, ...a) => db.prepare(sql).bind(...a).first();
  const run = (sql, ...a) => db.prepare(sql).bind(...a).run();
  return {
    projectFile(id) { return first("SELECT file_name, file_data FROM projects WHERE id = ? AND kind = 'apps'", id); },
    projectImage(id) {
      return first("SELECT image_type, image_data FROM projects WHERE id = ?", id);
    },
    projects(kind) {
      return all("SELECT id, name, summary, url, image_type, file_name FROM projects WHERE kind = ? ORDER BY id DESC", kind);
    },
    async addProject(kind, name, summary, url, imageType = null, imageData = null, fileName = null, fileData = null) {
      const result = await run("INSERT INTO projects (kind, name, summary, url, image_type, image_data, file_name, file_data) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (kind, url) DO NOTHING", kind, name, summary, url, imageType, imageData?.buffer ?? null, fileName, fileData?.buffer ?? null);
      return result.meta.changes > 0;
    },
    async countDownload(product, version, os, file) {
      const t = now();
      // batch = 한 트랜잭션: 두 줄이 함께 더해져요.
      await db.batch([
        db.prepare(`INSERT INTO downloads (product, version, os, file, count, last_at) VALUES (?, ?, ?, ?, 1, ?)
          ON CONFLICT (product, version, file) DO UPDATE SET count = count + 1, last_at = excluded.last_at`).bind(product, version, os, file, t),
        db.prepare(`INSERT INTO download_days (product, os, day, count) VALUES (?, ?, ?, 1)
          ON CONFLICT (product, os, day) DO UPDATE SET count = count + 1`).bind(product, os, t.slice(0, 10)),
      ]);
    },
    async stats() {
      return {
        rows: await all("SELECT product, version, os, file, count, last_at FROM downloads ORDER BY product, version DESC, os, file"),
        byOs: await all("SELECT product, os, SUM(count) AS count FROM downloads GROUP BY product, os"),
        total: await all("SELECT product, SUM(count) AS count FROM downloads GROUP BY product"),
      };
    },
    async addInquiry(x) {
      const r = await run(`INSERT INTO inquiries (created_at, product, app_version, os, os_version, title, description, steps, contact, ip_hash, user_agent, user_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, now(), x.product, x.version, x.os, x.osVersion, x.title, x.description, x.steps, x.contact || null, x.ipHash, x.userAgent, x.userId ?? null);
      return Number(r.meta.last_row_id);
    },
    async markForwarded(id) { await run("UPDATE inquiries SET forwarded = 1 WHERE id = ?", id); },
    inquiries(limit = 200) { return all("SELECT i.*, u.email AS user_email, u.name AS user_name FROM inquiries i LEFT JOIN users u ON u.id = i.user_id ORDER BY i.id DESC LIMIT ?", limit); },
    inquiriesOf(userId) { return all("SELECT * FROM inquiries WHERE user_id = ? ORDER BY id DESC", userId); },
    async reply(id, text, status) { return (await run("UPDATE inquiries SET reply = ?, replied_at = ?, status = ? WHERE id = ?", text, text ? now() : null, status, id)).meta.changes > 0; },
    async upsertUser({ sub, email, name }) {
      const t = now();
      await run(`INSERT INTO users (google_sub, email, name, created_at, last_login) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email, name = excluded.name, last_login = excluded.last_login`, sub, email, name, t, t);
      return first("SELECT * FROM users WHERE google_sub = ?", sub);
    },
    async createSession(id, userId, days = 30) { await run("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)", id, userId, Date.now() + days * 864e5); },
    sessionUser(id) { return first("SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?", id, Date.now()); },
    async deleteSession(id) { await run("DELETE FROM sessions WHERE id = ? OR expires_at < ?", id, Date.now()); },
    async saveReview(product, userId, rating, body, version) {
      const t = now();
      await run(`INSERT INTO reviews (product, user_id, rating, body, app_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (product, user_id) DO UPDATE SET rating = excluded.rating, body = excluded.body, app_version = excluded.app_version, updated_at = excluded.updated_at`, product, userId, rating, body, version, t, t);
    },
    async deleteReview(product, userId) { await run("DELETE FROM reviews WHERE product = ? AND user_id = ?", product, userId); },
    reviews(product, limit = 50) { return all("SELECT r.*, u.name FROM reviews r JOIN users u ON u.id = r.user_id WHERE r.product = ? ORDER BY r.updated_at DESC LIMIT ?", product, limit); },
    async ratingSummary(product) {
      const r = await first("SELECT COUNT(*) AS n, AVG(rating) AS avg FROM reviews WHERE product = ?", product);
      const dist = Object.fromEntries((await all("SELECT rating, COUNT(*) AS n FROM reviews WHERE product = ? GROUP BY rating", product)).map(x => [x.rating, x.n]));
      return { count: r.n, avg: r.n ? Math.round(r.avg * 10) / 10 : null, dist };
    },
  };
}

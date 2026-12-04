#!/usr/bin/env node
// 배포 사이트 서버 — 의존성 없이 Node 22.13+ 하나로 돌아가요.
//   PORT=8080 BASE_URL=https://example.com DATA_DIR=./data \
//   GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... ADMIN_EMAILS=me@gmail.com node site/server.mjs
import http from "node:http";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { openDb } from "./lib/db.mjs";
import * as R from "./lib/render.mjs";
import { newId, parseCookies, cookie, safeNext, googleAuthUrl, exchangeCode } from "./lib/auth.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const TYPES = { ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".webp": "image/webp" };
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|preview|embedly|whatsapp|telegram|discord|curl|wget|python-requests|httpclient|headless/i;

export function isCountable(req) {
  if (req.method !== "GET") return false;
  const h = req.headers;
  const purpose = String(h["purpose"] || h["sec-purpose"] || h["x-purpose"] || h["x-moz"] || "").toLowerCase();
  if (purpose.includes("prefetch") || purpose.includes("prerender") || purpose.includes("preview")) return false;
  if (!h["user-agent"] || BOT.test(h["user-agent"])) return false;
  return true;
}

export function createSite(opts = {}) {
  const catalogPath = opts.catalogPath || process.env.CATALOG || path.join(here, "catalog.json");
  const catalog = opts.catalog || JSON.parse(readFileSync(catalogPath, "utf8"));
  const base = (opts.baseUrl || process.env.BASE_URL || "http://localhost:8080").replace(/\/$/, "");
  const store = openDb(opts.dataDir || process.env.DATA_DIR || path.join(here, "data"));
  const webhook = opts.webhookUrl ?? process.env.INQUIRY_WEBHOOK_URL ?? "";
  const salt = opts.salt || process.env.IP_SALT || "site";
  const google = { clientId: opts.googleClientId ?? process.env.GOOGLE_CLIENT_ID ?? "", clientSecret: opts.googleClientSecret ?? process.env.GOOGLE_CLIENT_SECRET ?? "", redirectUri: base + "/auth/google/callback", fetchImpl: opts.fetchImpl };
  const adminEmails = new Set(String(opts.adminEmails ?? process.env.ADMIN_EMAILS ?? "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean));
  // 개발용 로그인: DEV_LOGIN=1이고 주소가 localhost일 때만 열려요(실제 배포에서는 꺼져 있어요).
  const devLogin = (opts.devLogin ?? process.env.DEV_LOGIN === "1") && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base);
  const secure = base.startsWith("https://");
  const isAdmin = u => !!u && adminEmails.has(u.email);
  const ctx = { site: catalog.site, catalog, base, assetV: Date.now().toString(36) }; // 다시 켤 때마다 CSS·JS 캐시를 새로
  const bySlug = new Map(catalog.products.map(p => [p.slug, p]));
  const hits = new Map(); // 문의 남용 막기: IP 해시별 최근 시각들

  const totals = () => Object.fromEntries(store.stats().total.map(r => [r.product, r.count]));
  const send = (res, code, body, type = "text/html; charset=utf-8", extra = {}) => {
    res.writeHead(code, { "Content-Type": type, "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin", ...extra });
    res.end(body);
  };
  const ipOf = req => String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress || "";
  const ipHash = req => createHash("sha256").update(salt + ipOf(req)).digest("hex").slice(0, 16);

  function rateLimited(h) {
    const now = Date.now(), win = 10 * 60 * 1000, max = opts.rateMax || 5;
    const arr = (hits.get(h) || []).filter(t => now - t < win);
    if (arr.length >= max) { hits.set(h, arr); return true; }
    arr.push(now); hits.set(h, arr);
    return false;
  }

  function readBody(req, limit = 32 * 1024) {
    return new Promise((ok, fail) => {
      let size = 0; const chunks = [];
      req.on("data", c => { size += c.length; if (size > limit) { fail(Object.assign(new Error("too big"), { code: 413 })); req.destroy(); } else chunks.push(c); });
      req.on("end", () => ok(Buffer.concat(chunks).toString("utf8")));
      req.on("error", fail);
    });
  }

  // 문의 내용 검사. 문제가 있으면 { error, field }
  function validate(x) {
    const s = k => String(x[k] ?? "").trim();
    const v = { product: s("product"), version: s("version").slice(0, 20), os: s("os"), osVersion: s("osVersion").slice(0, 40), title: s("title"), description: s("description"), steps: s("steps"), contact: s("contact") };
    if (!bySlug.has(v.product)) return { error: "제품을 골라 주세요.", field: "product" };
    if (!["macos", "windows"].includes(v.os)) return { error: "운영체제를 골라 주세요.", field: "os" };
    if (v.title.length < 2 || v.title.length > 120) return { error: "무슨 문제인지 2~120자로 적어 주세요.", field: "title" };
    if (v.description.length < 5 || v.description.length > 4000) return { error: "자세한 설명을 5~4000자로 적어 주세요.", field: "description" };
    if (v.steps.length > 4000) return { error: "재현 방법은 4000자까지 적을 수 있어요.", field: "steps" };
    if (v.contact && (v.contact.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.contact))) return { error: "연락처는 이메일 형식으로 적어 주세요. (비워 둬도 돼요)", field: "contact" };
    if (v.version && !/^[0-9A-Za-z.\- ]+$/.test(v.version)) return { error: "앱 버전은 1.8.1처럼 적어 주세요.", field: "version" };
    return { value: v };
  }

  async function forward(id, v) {
    if (!webhook) return;
    try {
      const r = await fetch(webhook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: `[오류 문의 #${id}] ${v.product} ${v.version} (${v.os}) — ${v.title}`, id, ...v }), signal: AbortSignal.timeout(5000) });
      if (r.ok) store.markForwarded(id);
    } catch { /* 웹훅이 실패해도 문의는 DB에 남아 있어요 */ }
  }

  async function handleSupport(req, res) {
    const json = String(req.headers.accept || "").includes("application/json");
    const reply = (code, ok, msg, field) => json ? send(res, code, JSON.stringify({ ok, message: msg, field }), "application/json; charset=utf-8") : send(res, code, R.supportResult(ctx, ok, msg));
    let fields;
    try {
      const raw = await readBody(req);
      const type = String(req.headers["content-type"] || "");
      fields = type.includes("application/json") ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
      if (!fields || typeof fields !== "object") throw new Error("bad");
    } catch (e) { return reply(e.code === 413 ? 413 : 400, false, e.code === 413 ? "내용이 너무 길어요." : "보낸 내용을 읽지 못했어요. 다시 시도해 주세요."); }
    if (fields.website) return reply(200, true, "고마워요! 문의를 받았어요."); // 로봇(숨은 칸을 채움)은 저장하지 않아요
    if (!req.user) return reply(401, false, "로그인하고 보내 주세요.");
    const { error, field, value } = validate(fields);   // 고쳐서 다시 보내는 건 횟수 제한에 안 들어가요
    if (error) return reply(422, false, error, field);
    const h = ipHash(req);
    if (rateLimited(h)) return reply(429, false, "잠시 뒤에 다시 보내 주세요. (10분에 5건까지)");
    let id;
    try { id = store.addInquiry({ ...value, contact: "", userId: req.user.id, ipHash: h, userAgent: String(req.headers["user-agent"] || "").slice(0, 200) }); }
    catch { return reply(500, false, "저장하지 못했어요. 잠시 뒤에 다시 시도해 주세요."); }
    forward(id, value);
    return reply(201, true, `고마워요! 문의 #${id}을 받았어요. 답변은 '내 문의'에서 볼 수 있어요.`);
  }

  function sitemap() {
    const urls = ["/", "/support", ...catalog.products.flatMap(p => [`/products/${p.slug}`, `/products/${p.slug}/guide`])];
    const last = p => p?.releases?.[0]?.date;
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => {
      const p = bySlug.get(u.split("/")[2]);
      return `  <url><loc>${R.esc(base + u)}</loc>${last(p) ? `<lastmod>${last(p)}</lastmod>` : ""}</url>`;
    }).join("\n")}\n</urlset>\n`;
  }

  async function readFields(req) {
    const raw = await readBody(req);
    return String(req.headers["content-type"] || "").includes("application/json") ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
  }
  const redirect = (res, to, extra = {}) => send(res, 303, "", "text/plain", { Location: to, "Cache-Control": "no-store", ...extra });
  const page = (res, html, code = 200) => send(res, code, html, undefined, { "Cache-Control": "private, no-cache" });

  function startSession(res, user, next) {
    const sid = newId();
    store.createSession(sid, user.id);
    return redirect(res, safeNext(next), { "Set-Cookie": [cookie("sid", sid, { maxAge: 30 * 86400, secure }), cookie("oauth", "", { maxAge: 0, secure })] });
  }

  async function handler(req, res) {
    const url = new URL(req.url, "http://x");
    let p;
    try { p = decodeURIComponent(url.pathname).replace(/\/+$/, "") || "/"; } catch { return send(res, 400, "Bad Request", "text/plain"); }
    const head = req.method === "HEAD";
    if (!["GET", "HEAD", "POST"].includes(req.method)) return send(res, 405, "Method Not Allowed", "text/plain", { Allow: "GET, HEAD, POST" });
    const cookies = parseCookies(req);
    req.user = cookies.sid ? store.sessionUser(cookies.sid) : null;
    const admin = isAdmin(req.user);
    const c = { ...ctx, user: req.user && { name: req.user.name, email: req.user.email, admin }, path: p + url.search };
    let m;
    try {
      if (req.method === "POST") {
        // 다른 사이트에서 몰래 보내는 요청 막기
        const origin = req.headers.origin;
        if (origin && origin !== new URL(base).origin && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) return send(res, 403, "Forbidden", "text/plain");
        if (p === "/support") return await handleSupport(req, res);
        if (p === "/logout") {
          if (cookies.sid) store.deleteSession(cookies.sid);
          return redirect(res, "/", { "Set-Cookie": cookie("sid", "", { maxAge: 0, secure }) });
        }
        if ((m = /^\/products\/([a-z0-9-]+)\/reviews(\/delete)?$/.exec(p)) && bySlug.has(m[1])) {
          const back = `/products/${m[1]}#reviews`;
          if (!req.user) return redirect(res, `/login?next=${encodeURIComponent(back)}`);
          if (m[2]) { store.deleteReview(m[1], req.user.id); return redirect(res, back); }
          let f; try { f = await readFields(req); } catch { return send(res, 400, "Bad Request", "text/plain"); }
          const rating = Number(f.rating), body = String(f.body ?? "").trim();
          if (!Number.isInteger(rating) || rating < 1 || rating > 5) return page(res, R.message(c, "별점을 골라 주세요", "1~5개 중에서 골라 주세요.", back), 422);
          if (body.length > 1000) return page(res, R.message(c, "리뷰가 너무 길어요", "1000자까지 쓸 수 있어요.", back), 422);
          store.saveReview(m[1], req.user.id, rating, body, bySlug.get(m[1]).releases[0]?.version || null);
          return redirect(res, back);
        }
        if ((m = /^\/admin\/inquiries\/(\d+)\/reply$/.exec(p))) {
          if (!admin) return send(res, 403, "Forbidden", "text/plain");
          let f; try { f = await readFields(req); } catch { return send(res, 400, "Bad Request", "text/plain"); }
          const text = String(f.reply ?? "").trim().slice(0, 4000);
          const status = ["new", "answered", "closed"].includes(f.status) ? f.status : (text ? "answered" : "new");
          if (!store.reply(Number(m[1]), text, status)) return send(res, 404, R.notFound(c));
          return redirect(res, `/admin#inq-${m[1]}`);
        }
        return send(res, 405, "Method Not Allowed", "text/plain", { Allow: "GET, HEAD" });
      }

      if ((m = /^\/download\/([a-z0-9-]+)\/([0-9A-Za-z.\-]+)\/([a-z0-9-]+)$/.exec(p))) {
        const prod = bySlug.get(m[1]);
        const rel = prod?.releases.find(r => r.version === m[2]);
        const file = rel?.files.find(f => f.id === m[3]);
        if (!file) return send(res, 404, R.notFound(c));
        if (isCountable(req)) store.countDownload(prod.slug, rel.version, file.os, file.id);
        return send(res, 302, "", "text/plain", { Location: file.url, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
      }
      // ── 로그인 ──
      if (p === "/login") {
        const next = safeNext(url.searchParams.get("next"));
        if (req.user) return redirect(res, next);
        if (!google.clientId) return page(res, R.login(c, { next, devLogin, ready: false }));
        if (url.searchParams.get("go") !== "1") return page(res, R.login(c, { next, devLogin, ready: true }));
        const state = newId();
        return redirect(res, googleAuthUrl({ ...google, state }), { "Set-Cookie": cookie("oauth", JSON.stringify({ state, next }), { maxAge: 600, secure }) });
      }
      if (p === "/auth/google/callback") {
        let saved = {}; try { saved = JSON.parse(cookies.oauth || "{}"); } catch {}
        const code = url.searchParams.get("code");
        if (!code || !saved.state || saved.state !== url.searchParams.get("state")) return page(res, R.message(c, "로그인하지 못했어요", "다시 시도해 주세요. (요청이 만료됐거나 취소됐어요)", "/login"), 400);
        try { return startSession(res, store.upsertUser(await exchangeCode({ code, ...google })), saved.next); }
        catch (e) { console.error("google login:", e.message); return page(res, R.message(c, "로그인하지 못했어요", "구글 계정 확인에 실패했어요. 다시 시도해 주세요.", "/login"), 502); }
      }
      if (p === "/auth/dev") {
        if (!devLogin) return send(res, 404, R.notFound(c));
        const email = String(url.searchParams.get("email") || "dev@localhost").toLowerCase();
        return startSession(res, store.upsertUser({ sub: "dev:" + email, email, name: url.searchParams.get("name") || email.split("@")[0] }), url.searchParams.get("next"));
      }
      if (p === "/me/inquiries") {
        if (!req.user) return redirect(res, "/login?next=/me/inquiries");
        return page(res, R.myInquiries(c, store.inquiriesOf(req.user.id)));
      }
      // ── 관리자 ──
      if (p === "/admin" || p === "/stats" || p === "/api/stats" || p === "/admin/inquiries.json") {
        if (!req.user) return p.startsWith("/api") || p.endsWith(".json") ? send(res, 401, "{}", "application/json") : redirect(res, `/login?next=${encodeURIComponent(p)}`);
        if (!admin) return page(res, R.message(c, "관리자만 볼 수 있어요", "관리자 계정으로 로그인해 주세요.", "/"), 403);
        if (p === "/api/stats") return send(res, 200, JSON.stringify(store.stats()), "application/json; charset=utf-8", { "Cache-Control": "no-store" });
        if (p === "/admin/inquiries.json") return send(res, 200, JSON.stringify(store.inquiries()), "application/json; charset=utf-8", { "Cache-Control": "no-store" });
        return page(res, R.admin(c, { stats: store.stats(), inquiries: store.inquiries(), reviews: catalog.products.map(x => ({ slug: x.slug, name: x.name, ...store.ratingSummary(x.slug) })), tab: p === "/stats" ? "stats" : url.searchParams.get("tab") || "inquiries" }));
      }
      if (p === "/") return send(res, 200, head ? "" : R.home(c, totals(), Object.fromEntries(catalog.products.map(x => [x.slug, store.ratingSummary(x.slug)]))));
      if ((m = /^\/products\/([a-z0-9-]+)$/.exec(p)) && bySlug.has(m[1])) {
        const mine = req.user ? store.reviews(m[1], 1000).find(r => r.user_id === req.user.id) : null;
        return page(res, R.product(c, bySlug.get(m[1]), totals(), { summary: store.ratingSummary(m[1]), list: store.reviews(m[1]), mine }));
      }
      if ((m = /^\/products\/([a-z0-9-]+)\/guide$/.exec(p)) && bySlug.has(m[1])) return page(res, R.guide(c, bySlug.get(m[1])));
      if (p === "/support") return page(res, R.support(c, Object.fromEntries(url.searchParams)));
      if (p === "/sitemap.xml") return send(res, 200, sitemap(), "application/xml; charset=utf-8");
      if (p === "/robots.txt") return send(res, 200, `User-agent: *\nAllow: /\nDisallow: /download/\nDisallow: /admin\nDisallow: /api/\nDisallow: /me/\nDisallow: /auth/\nDisallow: /login\n\nSitemap: ${base}/sitemap.xml\n`, "text/plain; charset=utf-8");
      if (p === "/healthz") return send(res, 200, "ok", "text/plain");
      if (p.startsWith("/static/")) {
        const rel = path.normalize(p.slice(8));
        if (rel.startsWith("..") || path.isAbsolute(rel)) return send(res, 404, "", "text/plain");
        try {
          const body = await readFile(path.join(here, "public", rel));
          return send(res, 200, body, TYPES[path.extname(rel)] || "application/octet-stream", { "Cache-Control": "public, max-age=3600" });
        } catch { return send(res, 404, "", "text/plain"); }
      }
      return send(res, 404, R.notFound(c));
    } catch (e) {
      console.error(e);
      return send(res, 500, "서버 오류", "text/plain; charset=utf-8");
    }
  }

  const server = http.createServer(handler);
  server.on("close", () => store.close());
  return { server, store, handler };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8080);
  const { server } = createSite();
  server.listen(port, () => console.log(`사이트: http://localhost:${port}`));
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => server.close(() => process.exit(0)));
}

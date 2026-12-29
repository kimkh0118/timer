// 사이트 본체: 표준 Request → Response. Node(server.mjs)와 Cloudflare Workers(worker.mjs)가 같은 코드를 써요.
import * as R from "./render.mjs";
import { newId, parseCookies, cookie, safeNext, googleAuthUrl, exchangeCode } from "./auth.mjs";

const TYPES = { ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".mp4": "video/mp4", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".webp": "image/webp", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".sh": "text/plain; charset=utf-8", ".ps1": "text/plain; charset=utf-8" };
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|preview|embedly|whatsapp|telegram|discord|curl|wget|python-requests|httpclient|headless/i;

// 진짜 사람이 누른 다운로드만 세요(미리 불러오기·로봇 제외). req.headers는 Headers여도, 보통 객체여도 돼요.
export function isCountable(req) {
  if (req.method !== "GET") return false;
  const get = k => (typeof req.headers.get === "function" ? req.headers.get(k) : req.headers[k]) || "";
  const purpose = String(get("purpose") || get("sec-purpose") || get("x-purpose") || get("x-moz")).toLowerCase();
  if (purpose.includes("prefetch") || purpose.includes("prerender") || purpose.includes("preview")) return false;
  // 한 줄 설치 스크립트(curl·PowerShell)가 받는 건 실제 설치라서 세요(…?src=install).
  if (/[?&]src=install(&|$)/.test(String(req.url || ""))) return true;
  const ua = get("user-agent");
  if (!ua || BOT.test(ua)) return false;
  return true;
}

// opts: { catalog, store, baseUrl, webhookUrl, salt, googleClientId, googleClientSecret, adminEmails, devLogin, rateMax, fetchImpl, staticFile }
//   store의 메서드는 값을 바로 돌려줘도(Node SQLite), Promise여도(Cloudflare D1) 돼요.
//   staticFile(relPath) → Response | null : 정적 파일을 꺼내는 방법(Node는 디스크, Workers는 ASSETS)
export function createApp(opts) {
  const catalog = opts.catalog;
  const base = String(opts.baseUrl || "http://localhost:8080").replace(/\/$/, "");
  const store = opts.store;
  const webhook = opts.webhookUrl || "";
  const salt = opts.salt || "site";
  const google = { clientId: opts.googleClientId || "", clientSecret: opts.googleClientSecret || "", redirectUri: base + "/auth/google/callback", fetchImpl: opts.fetchImpl };
  const adminEmails = new Set(String(opts.adminEmails || "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean));
  // 개발용 로그인: DEV_LOGIN=1이고 주소가 localhost일 때만 열려요(실제 배포에서는 꺼져 있어요).
  const devLogin = !!opts.devLogin && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base);
  const secure = base.startsWith("https://");
  const isAdmin = u => !!u && adminEmails.has(u.email);
  const ctx = { site: catalog.site, catalog, base, assetV: Date.now().toString(36) }; // 다시 켤 때마다 CSS·JS 캐시를 새로
  const bySlug = new Map(catalog.products.map(p => [p.slug, p]));
  const hits = new Map(); // 문의 남용 막기: IP 해시별 최근 시각들

  const totals = async () => Object.fromEntries((await store.stats()).total.map(r => [r.product, r.count]));
  // 응답 만들기. res는 쓰지 않지만 예전 코드 모양을 지키려고 첫 칸에 남겨 뒀어요.
  const send = (res, code, body, type = "text/html; charset=utf-8", extra = {}) => {
    const h = new Headers({ "Content-Type": type, "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin",
      // 혹시 HTML에 스크립트가 끼어들어도 우리 사이트의 app.js 말고는 실행되지 않게 막아요.
      "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: https:; media-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self' https://accounts.google.com",
      "X-Frame-Options": "DENY" });
    for (const [k, v] of Object.entries(extra)) for (const one of [].concat(v)) h.append(k, one);
    return new Response(code === 204 || code === 304 || body === "" ? (code >= 300 && code < 400 ? null : body) : body, { status: code, headers: h });
  };
  const ipOf = req => req.headers.get("cf-connecting-ip") || String(req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "";
  const ipHash = async req => {
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + ipOf(req)));
    return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
  };

  function rateLimited(h) {
    const now = Date.now(), win = 10 * 60 * 1000, max = opts.rateMax || 5;
    const arr = (hits.get(h) || []).filter(t => now - t < win);
    if (arr.length >= max) { hits.set(h, arr); return true; }
    arr.push(now); hits.set(h, arr);
    return false;
  }

  async function readBody(req, limit = 32 * 1024) {
    if (Number(req.headers.get("content-length") || 0) > limit) throw Object.assign(new Error("too big"), { code: 413 });
    const t = await req.text();
    if (new TextEncoder().encode(t).length > limit) throw Object.assign(new Error("too big"), { code: 413 });
    return t;
  }

  // 문의 내용 검사. 문제가 있으면 { error, field }
  function validate(x) {
    const s = k => String(x[k] ?? "").trim();
    const v = { product: s("product"), version: s("version").slice(0, 20), os: s("os"), osVersion: s("osVersion").slice(0, 40), title: s("title"), description: s("description"), steps: s("steps"), contact: s("contact") };
    if (!bySlug.has(v.product)) return { error: "제품을 골라 주세요.", field: "product" };
    if (!["macos", "windows"].includes(v.os)) return { error: "운영체제를 골라 주세요.", field: "os" };
    if (v.title.length < 2 || v.title.length > 120) return { error: "무슨 문제인지 2~120자로 적어 주세요.", field: "title" };
    if (v.description.length < 5 || v.description.length > 4000) return { error: "자세한 설명을 5~4000자로 적어 주세요.", field: "description" };
    if (v.steps.length > 4000) return { error: "다시 생기게 하는 방법은 4000자까지 적을 수 있어요.", field: "steps" };
    if (v.contact && (v.contact.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.contact))) return { error: "연락처는 이메일 형식으로 적어 주세요. (비워 둬도 돼요)", field: "contact" };
    if (v.version && !/^[0-9A-Za-z.\- ]+$/.test(v.version)) return { error: "앱 버전은 2.0.9처럼 적어 주세요.", field: "version" };
    return { value: v };
  }

  async function forward(id, v) {
    if (!webhook) return;
    try {
      const r = await fetch(webhook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: `[오류 문의 #${id}] ${v.product} ${v.version} (${v.os}) — ${v.title}`, id, ...v }), signal: AbortSignal.timeout(5000) });
      if (r.ok) await store.markForwarded(id);
    } catch { /* 웹훅이 실패해도 문의는 DB에 남아 있어요 */ }
  }

  async function handleSupport(req, res, user) {
    const json = String(req.headers.get("accept") || "").includes("application/json");
    const reply = (code, ok, msg, field) => json ? send(res, code, JSON.stringify({ ok, message: msg, field }), "application/json; charset=utf-8") : send(res, code, R.supportResult(ctx, ok, msg));
    let fields;
    try {
      const raw = await readBody(req);
      const type = String(req.headers.get("content-type") || "");
      fields = type.includes("application/json") ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
      if (!fields || typeof fields !== "object") throw new Error("bad");
    } catch (e) { return reply(e.code === 413 ? 413 : 400, false, e.code === 413 ? "내용이 너무 길어요." : "보낸 내용을 읽지 못했어요. 다시 시도해 주세요."); }
    if (fields.website) return reply(200, true, "고마워요! 문의를 받았어요."); // 로봇(숨은 칸을 채움)은 저장하지 않아요
    if (!user) return reply(401, false, "로그인하고 보내 주세요.");
    const { error, field, value } = validate(fields);   // 고쳐서 다시 보내는 건 횟수 제한에 안 들어가요
    if (error) return reply(422, false, error, field);
    const h = await ipHash(req);
    if (rateLimited(h)) return reply(429, false, "잠시 뒤에 다시 보내 주세요. (10분에 5건까지)");
    let id;
    try { id = await store.addInquiry({ ...value, contact: "", userId: user.id, ipHash: h, userAgent: String(req.headers.get("user-agent") || "").slice(0, 200) }); }
    catch { return reply(500, false, "저장하지 못했어요. 잠시 뒤에 다시 시도해 주세요."); }
    const job = forward(id, value);
    if (opts.waitUntil) opts.waitUntil(job);   // Workers: 응답을 보낸 뒤에도 끝까지 보내요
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
    return String(req.headers.get("content-type") || "").includes("application/json") ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
  }
  const redirect = (res, to, extra = {}) => send(res, 303, "", "text/plain", { Location: to, "Cache-Control": "no-store", ...extra });
  const page = (res, html, code = 200) => send(res, code, html, undefined, { "Cache-Control": "private, no-cache" });

  async function startSession(res, user, next) {
    const sid = newId();
    await store.createSession(sid, user.id);
    return redirect(res, safeNext(next), { "Set-Cookie": cookie("sid", sid, { maxAge: 30 * 86400, secure }) });   // 쿠키는 하나만(로그인 확인용 oauth 쿠키는 10분 뒤 저절로 사라져요)
  }

  async function handler(req, extra = {}) {
    const res = null;
    if (extra.waitUntil) opts.waitUntil = extra.waitUntil;
    const url = new URL(req.url, "http://x");
    let p;
    try { p = decodeURIComponent(url.pathname).replace(/\/+$/, "") || "/"; } catch { return send(res, 400, "Bad Request", "text/plain"); }
    const head = req.method === "HEAD";
    if (!["GET", "HEAD", "POST"].includes(req.method)) return send(res, 405, "Method Not Allowed", "text/plain", { Allow: "GET, HEAD, POST" });
    const cookies = parseCookies(req.headers.get("cookie"));
    const user = cookies.sid ? await store.sessionUser(cookies.sid) : null;
    const admin = isAdmin(user);
    const c = { ...ctx, user: user && { name: user.name, email: user.email, admin }, path: p + url.search };
    let m;
    try {
      if (req.method === "POST") {
        // 다른 사이트에서 몰래 보내는 요청 막기
        const origin = req.headers.get("origin"), host = req.headers.get("host");
        if (origin && origin !== new URL(base).origin && origin !== `http://${host}` && origin !== `https://${host}`) return send(res, 403, "Forbidden", "text/plain");
        if (p === "/admin/projects") {
          if (!admin) return send(res, 403, "Forbidden", "text/plain");
          let f;
          let photo, installer;
          try {
            if (req.headers.get("content-type")?.startsWith("multipart/form-data")) {
              const limit = 2 * 1024 * 1024 + 32768;
              const reader = req.body.getReader();
              const chunks = [];
              let total = 0;
              for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                total += value.byteLength;
                if (total > limit) { await reader.cancel(); throw new Error("too big"); }
                chunks.push(value);
              }
              const bytes = new Blob(chunks);
              const form = await new Response(bytes, { headers: { "Content-Type": req.headers.get("content-type") } }).formData();
              f = Object.fromEntries(form);
              photo = form.get("photo");
              installer = form.get("installer");
            } else f = await readFields(req);
          } catch {
            return page(res, R.projectForm(c, {}, "사진과 설치 파일의 합계는 1.8MB 이하여야 해요."), 422);
          }
          const kind = f?.kind, name = String(f?.name ?? "").trim(), summary = String(f?.summary ?? "").trim();
          const link = String(f?.url ?? "").trim();
          const hasInstaller = kind === "apps" && installer?.size > 0;
          const fileName = hasInstaller ? installer.name : null;
          let target;
          try { target = new URL(link); } catch {}
          if (!["apps", "web"].includes(kind) || !name || name.length > 80 || !summary || summary.length > 240 ||
              link.length > 2048 || (!hasInstaller && (target?.protocol !== "https:" || target.username || target.password))) {
            return page(res, R.projectForm(c, f, "이름과 설명을 입력하고 설치 파일을 선택하거나 HTTPS 주소를 입력해 주세요."), 422);
          }
          if ((photo?.size || 0) + (hasInstaller ? installer.size : 0) > 1800000) {
            return page(res, R.projectForm(c, f, "사진과 설치 파일의 합계는 1.8MB 이하여야 해요. 큰 파일은 릴리스 주소로 연결하세요."), 422);
          }
          if (hasInstaller && (fileName.length > 180 || !/\.(zip|dmg|pkg|exe|msi)$/i.test(fileName))) {
            return page(res, R.projectForm(c, f, "ZIP, DMG, PKG, EXE 또는 MSI 파일을 선택해 주세요."), 422);
          }
          const fileData = hasInstaller ? new Uint8Array(await installer.arrayBuffer()) : null;
          let imageData = null, imageType = null;
          if (photo?.size) {
            const bytes = new Uint8Array(await photo.arrayBuffer());
            const png = bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((n,i) => n === bytes[i]);
            const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
            if (bytes.length > 1900 * 1024 || !(png || jpeg)) {
              return page(res, R.projectForm(c, f, "사진은 1.8MB 이하의 PNG 또는 JPG 파일을 선택해 주세요."), 422);
            }
            imageType = png ? "image/png" : "image/jpeg";
            imageData = bytes;
          }
          if (!(await store.addProject(kind, name, summary, hasInstaller ? `upload:${newId()}` : target.href, imageType, imageData, fileName, fileData))) {
            return page(res, R.projectForm(c, f, "이 종류에 같은 주소가 이미 등록되어 있어요."), 409);
          }
          return redirect(res, kind === "web" ? "/?view=web#projects" : "/#projects");
        }
        if (p === "/support") return await handleSupport(req, res, user);
        if (p === "/logout") {
          if (cookies.sid) await store.deleteSession(cookies.sid);
          return redirect(res, "/", { "Set-Cookie": cookie("sid", "", { maxAge: 0, secure }) });
        }
        if ((m = /^\/products\/([a-z0-9-]+)\/reviews(\/delete)?$/.exec(p)) && bySlug.has(m[1])) {
          const back = `/products/${m[1]}#reviews`;
          if (!user) return redirect(res, `/login?next=${encodeURIComponent(back)}`);
          if (m[2]) { await store.deleteReview(m[1], user.id); return redirect(res, back); }
          let f; try { f = await readFields(req); } catch { return send(res, 400, "Bad Request", "text/plain"); }
          const rating = Number(f.rating), body = String(f.body ?? "").trim();
          if (!Number.isInteger(rating) || rating < 1 || rating > 5) return page(res, R.message(c, "별점을 골라 주세요", "1~5개 중에서 골라 주세요.", back), 422);
          if (body.length > 1000) return page(res, R.message(c, "리뷰가 너무 길어요", "1000자까지 쓸 수 있어요.", back), 422);
          await store.saveReview(m[1], user.id, rating, body, bySlug.get(m[1]).releases[0]?.version || null);
          return redirect(res, back);
        }
        if ((m = /^\/admin\/inquiries\/(\d+)\/reply$/.exec(p))) {
          if (!admin) return send(res, 403, "Forbidden", "text/plain");
          let f; try { f = await readFields(req); } catch { return send(res, 400, "Bad Request", "text/plain"); }
          const text = String(f.reply ?? "").trim().slice(0, 4000);
          const status = ["new", "answered", "closed"].includes(f.status) ? f.status : (text ? "answered" : "new");
          if (!(await store.reply(Number(m[1]), text, status))) return send(res, 404, R.notFound(c));
          return redirect(res, `/admin#inq-${m[1]}`);
        }
        return send(res, 405, "Method Not Allowed", "text/plain", { Allow: "GET, HEAD" });
      }

      if ((m = /^\/download\/([a-z0-9-]+)\/([0-9A-Za-z.\-]+)\/([a-z0-9-]+)$/.exec(p))) {
        const prod = bySlug.get(m[1]);
        const rel = m[2] === "latest" ? prod?.releases[0] : prod?.releases.find(r => r.version === m[2]);   // latest = 최신 버전
        const file = rel?.files.find(f => f.id === m[3]);
        if (!file) return send(res, 404, R.notFound(c));
        if (isCountable(req)) await store.countDownload(prod.slug, rel.version, file.os, file.id);
        return send(res, 302, "", "text/plain", { Location: file.url, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
      }
      // ── 로그인 ──
      if (p === "/login") {
        const next = safeNext(url.searchParams.get("next"));
        if (user) return redirect(res, next);
        if (!google.clientId) return page(res, R.login(c, { next, devLogin, ready: false }));
        if (url.searchParams.get("go") !== "1") return page(res, R.login(c, { next, devLogin, ready: true }));
        const state = newId();
        return redirect(res, googleAuthUrl({ ...google, state }), { "Set-Cookie": cookie("oauth", JSON.stringify({ state, next }), { maxAge: 600, secure }) });
      }
      if (p === "/auth/google/callback") {
        let saved = {}; try { saved = JSON.parse(cookies.oauth || "{}"); } catch {}
        const code = url.searchParams.get("code");
        if (!code || !saved.state || saved.state !== url.searchParams.get("state")) return page(res, R.message(c, "로그인하지 못했어요", "다시 시도해 주세요. (요청이 만료됐거나 취소됐어요)", "/login"), 400);
        try { return await startSession(res, await store.upsertUser(await exchangeCode({ code, ...google })), saved.next); }
        catch (e) { console.error("google login:", e.message); return page(res, R.message(c, "로그인하지 못했어요", "구글 계정 확인에 실패했어요. 다시 시도해 주세요.", "/login"), 502); }
      }
      if (p === "/auth/dev") {
        if (!devLogin) return send(res, 404, R.notFound(c));
        const email = String(url.searchParams.get("email") || "dev@localhost").toLowerCase();
        return await startSession(res, await store.upsertUser({ sub: "dev:" + email, email, name: url.searchParams.get("name") || email.split("@")[0] }), url.searchParams.get("next"));
      }
      if (p === "/me/inquiries") {
        if (!user) return redirect(res, "/login?next=/me/inquiries");
        return page(res, R.myInquiries(c, await store.inquiriesOf(user.id)));
      }
      if (p === "/admin/projects") {
        if (!user) return redirect(res, "/login?next=%2Fadmin%2Fprojects");
        if (!admin) return send(res, 403, "Forbidden", "text/plain");
        return page(res, R.projectForm(c, { kind: url.searchParams.get("kind") }));
      }
      // ── 관리자 ──
      if (p === "/admin" || p === "/stats" || p === "/api/stats" || p === "/admin/inquiries.json") {
        if (!user) return p.startsWith("/api") || p.endsWith(".json") ? send(res, 401, "{}", "application/json") : redirect(res, `/login?next=${encodeURIComponent(p)}`);
        if (!admin) return page(res, R.message(c, "관리자만 볼 수 있어요", "관리자 계정으로 로그인해 주세요.", "/"), 403);
        if (p === "/api/stats") return send(res, 200, JSON.stringify(await store.stats()), "application/json; charset=utf-8", { "Cache-Control": "no-store" });
        if (p === "/admin/inquiries.json") return send(res, 200, JSON.stringify(await store.inquiries()), "application/json; charset=utf-8", { "Cache-Control": "no-store" });
        const reviews = []; for (const x of catalog.products) reviews.push({ slug: x.slug, name: x.name, ...(await store.ratingSummary(x.slug)) });
        return page(res, R.admin(c, { stats: await store.stats(), inquiries: await store.inquiries(), reviews, tab: p === "/stats" ? "stats" : url.searchParams.get("tab") || "inquiries" }));
      }
      if (p === "/") {
        const ratings = {}; for (const x of catalog.products) ratings[x.slug] = await store.ratingSummary(x.slug);
        const view = url.searchParams.get("view") === "web" ? "web" : "apps";
        return send(res, 200, head ? "" : R.home(c, await totals(), ratings, view, await store.projects(view)), undefined,
          { "Cache-Control": "private, no-cache" });
      }
      if ((m = /^\/products\/([a-z0-9-]+)$/.exec(p)) && bySlug.has(m[1])) {
        const mine = user ? (await store.reviews(m[1], 1000)).find(r => r.user_id === user.id) : null;
        return page(res, R.product(c, bySlug.get(m[1]), await totals(), { summary: await store.ratingSummary(m[1]), list: await store.reviews(m[1]), mine }));
      }
      if ((m = /^\/products\/([a-z0-9-]+)\/guide$/.exec(p)) && bySlug.has(m[1])) return page(res, R.guide(c, bySlug.get(m[1])));
      if (p === "/support") return page(res, R.support(c, Object.fromEntries(url.searchParams)));
      if (p === "/sitemap.xml") return send(res, 200, sitemap(), "application/xml; charset=utf-8");
      if (p === "/robots.txt") return send(res, 200, `User-agent: *\nAllow: /\nDisallow: /download/\nDisallow: /admin\nDisallow: /api/\nDisallow: /me/\nDisallow: /auth/\nDisallow: /login\n\nSitemap: ${base}/sitemap.xml\n`, "text/plain; charset=utf-8");
      if ((m = /^\/project-images\/(\d+)$/.exec(p))) {
        const image = await store.projectImage(Number(m[1]));
        if (!image?.image_data) return send(res, 404, "", "text/plain");
        return send(res, 200, head ? null : new Uint8Array(image.image_data), image.image_type, { "Cache-Control": "public, max-age=86400" });
      }
      if ((m = /^\/project-files\/(\d+)$/.exec(p))) {
        const file = await store.projectFile(Number(m[1]));
        if (!file?.file_data) return send(res, 404, "", "text/plain");
        const filename = encodeURIComponent(file.file_name).replace(/['()*]/g, ch => "%" + ch.charCodeAt(0).toString(16));
        return send(res, 200, head ? null : new Uint8Array(file.file_data), "application/octet-stream", {
          "Content-Disposition": `attachment; filename*=UTF-8''${filename}`,
        });
      }
      if (p === "/healthz") return send(res, 200, "ok", "text/plain");
      if (p.startsWith("/static/") || /^\/install(-[a-z0-9-]+)?\.(sh|ps1)$/.test(p)) {
        // 한 줄 설치 명령은 짧은 주소(/install.sh, /install.ps1)로도 받을 수 있어요.
        const rel = p.startsWith("/static/") ? p.slice(8) : p.slice(1);
        if (!/^[A-Za-z0-9._\-/]+$/.test(rel) || rel.split("/").some(x => x === ".." || x === "." || x === "")) return send(res, 404, "", "text/plain");
        const r = opts.staticFile ? await opts.staticFile(rel) : null;
        if (!r) return send(res, 404, "", "text/plain");
        const ext = rel.slice(rel.lastIndexOf("."));
        const type = TYPES[ext] || "application/octet-stream", cache = { "Cache-Control": "public, max-age=3600", "Accept-Ranges": "bytes" };
        // 영상 위치 옮기기(탐색)는 브라우저가 파일 일부만(Range) 달라고 해서 돼요.
        const m = /^bytes=(\d*)-(\d*)$/.exec(String((typeof req.headers.get === "function" ? req.headers.get("range") : req.headers.range) || ""));
        if (m && r && typeof r.length === "number" && (m[1] || m[2])) {
          const n = r.length;
          let a = m[1] ? +m[1] : Math.max(0, n - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], n - 1) : n - 1;
          if (a >= n || a > b) return send(res, 416, "", "text/plain", { "Content-Range": `bytes */${n}` });
          return send(res, 206, r.subarray(a, b + 1), type, { ...cache, "Content-Range": `bytes ${a}-${b}/${n}` });
        }
        return send(res, 200, r, type, cache);
      }
      return send(res, 404, R.notFound(c));
    } catch (e) {
      console.error(e);
      return send(res, 500, "서버 오류", "text/plain; charset=utf-8");
    }
  }
  return handler;
}

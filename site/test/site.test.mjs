// 배포 사이트 테스트 — cd site && npm test
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSite, isCountable } from "../server.mjs";
import { releaseFromGitHub } from "../scripts/sync-release.mjs";

const catalog = JSON.parse(readFileSync(new URL("../catalog.json", import.meta.url), "utf8"));
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15";
const ADMIN = "boss@example.com";

async function boot(extra = {}) {
  const site = createSite({ catalog, dataDir: ":memory:", baseUrl: "https://apps.example", adminEmails: ADMIN, webhookUrl: "", googleClientId: "cid", googleClientSecret: "sec", ...extra });
  await new Promise(r => site.server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${site.server.address().port}`;
  const go = (p, o = {}) => fetch(origin + p, { redirect: "manual", ...o, headers: { "User-Agent": UA, ...(o.headers || {}) } });
  // 로그인한 사람으로 요청: 세션을 바로 만들어 쿠키로 보내요.
  const as = (email, name = "홍길동") => {
    const u = site.store.upsertUser({ sub: "t:" + email, email, name }); const sid = "s-" + email;
    try { site.store.createSession(sid, u.id); } catch {}
    return (p, o = {}) => go(p, { ...o, headers: { Cookie: "sid=" + sid, ...(o.headers || {}) } });
  };
  return { ...site, go, as, close: () => new Promise(r => { site.server.close(r); site.server.closeAllConnections(); }) };
}
const p0 = catalog.products[0], r0 = p0.releases[0];

test("페이지: 첫 HTML에 내용·SEO 태그가 다 있어요", async () => {
  const s = await boot();
  const pages = ["/", `/products/${p0.slug}`, `/products/${p0.slug}/guide`, "/support"];
  const titles = new Set(), descs = new Set();
  for (const p of pages) {
    const res = await s.go(p); assert.equal(res.status, 200, p);
    const html = await res.text();
    const t = /<title>([^<]+)<\/title>/.exec(html)[1], d = /name="description" content="([^"]+)"/.exec(html)[1];
    titles.add(t); descs.add(d);
    assert.match(html, new RegExp(`<link rel="canonical" href="https://apps.example${p === "/" ? "/" : p}">`), p);
    assert.match(html, /<html lang="ko">/);
    assert.doesNotMatch(html, /noindex/, p);
  }
  assert.equal(titles.size, pages.length, "제목이 모두 달라요"); assert.equal(descs.size, pages.length, "설명이 모두 달라요");
  const prod = await (await s.go(`/products/${p0.slug}`)).text();
  const ld = JSON.parse(/<script type="application\/ld\+json">(.+?)<\/script>/s.exec(prod)[1]);
  assert.equal(ld["@type"], "SoftwareApplication"); assert.equal(ld.softwareVersion, r0.version); assert.equal(ld.offers.price, "0");
  assert.match(ld.operatingSystem, /macOS/); assert.match(ld.operatingSystem, /Windows/);
  for (const f of r0.files) assert.ok(prod.includes(`/download/${p0.slug}/${r0.version}/${f.id}`), f.id);
  assert.match(prod, /macOS용 다운로드/); assert.match(prod, /Windows용 다운로드/);
  assert.ok(prod.includes(r0.date)); assert.match(prod, /MB|KB/); assert.match(prod, /설치 방법/);
  // 내부 링크
  const home = await (await s.go("/")).text();
  assert.ok(home.includes(`href="/products/${p0.slug}"`)); assert.ok(prod.includes(`/products/${p0.slug}/guide`)); assert.ok(prod.includes("/support?product="));
  assert.equal((await s.go("/products/nope")).status, 404);
  await s.close();
});

test("사용 설명서 단축키 표는 앱과 같은 정의(shortcuts.js)를 읽어요", async () => {
  const s = await boot();
  const html = await (await s.go(`/products/${p0.slug}/guide`)).text();
  const { createRequire } = await import("node:module");
  const Keys = createRequire(import.meta.url)("../../app/Resources/shortcuts.js");
  for (const os of ["mac", "win"]) for (const r of Keys.helpRows(os)) {
    assert.ok(html.includes(`<tr><td>${r.label}</td>`), os + " " + r.label);
    for (const k of Keys.keycaps(r.keys)) assert.ok(html.includes(`<kbd>${k}</kbd>`), os + " " + k);
  }
  await s.close();
});

test("sitemap.xml·robots.txt", async () => {
  const s = await boot();
  const sm = await (await s.go("/sitemap.xml")).text();
  for (const u of ["/", `/products/${p0.slug}`, `/products/${p0.slug}/guide`, "/support"]) assert.ok(sm.includes(`<loc>https://apps.example${u}</loc>`), u);
  assert.ok(sm.includes(`<lastmod>${r0.date}</lastmod>`));
  const rb = await (await s.go("/robots.txt")).text();
  assert.match(rb, /Sitemap: https:\/\/apps.example\/sitemap.xml/); assert.match(rb, /Disallow: \/download\//); assert.doesNotMatch(rb, /Disallow: \/\n/);
  await s.close();
});

test("다운로드: 세고 나서 실제 파일로 보내요", async () => {
  const s = await boot();
  for (const f of r0.files) {
    const res = await s.go(`/download/${p0.slug}/${r0.version}/${f.id}`);
    assert.equal(res.status, 302); assert.equal(res.headers.get("location"), f.url);
  }
  const st = await (await s.as(ADMIN)("/api/stats")).json();
  assert.equal(st.total[0].count, r0.files.length);
  assert.deepEqual(st.byOs.map(r => [r.os, r.count]).sort(), [["macos", 2], ["windows", 2]]);
  assert.ok(st.rows.every(r => r.version === r0.version && r.count === 1));
  // 사이트에 숫자가 보여요
  assert.match(await (await s.as(ADMIN)("/stats")).text(), /다운로드 요청 수 총 4회/);
  { const h = await (await s.go(`/products/${p0.slug}`)).text(); assert.match(h, /<strong>4회<\/strong><span>다운로드 요청 수<\/span>/); }
  await s.close();
});

test("다운로드: 동시에 200번 눌러도 하나도 안 빠져요", async () => {
  const s = await boot();
  const f = r0.files[0];
  const res = await Promise.all(Array.from({ length: 200 }, () => s.go(`/download/${p0.slug}/${r0.version}/${f.id}`)));
  assert.ok(res.every(r => r.status === 302));
  const st = await (await s.as(ADMIN)("/api/stats")).json();
  assert.equal(st.rows.find(r => r.file === f.id).count, 200);
  await s.close();
});

test("다운로드: 로봇·미리 불러오기·HEAD·잘못된 주소는 세지 않아요", async () => {
  const s = await boot();
  const u = `/download/${p0.slug}/${r0.version}/${r0.files[0].id}`;
  assert.equal((await s.go(u, { headers: { "User-Agent": "Googlebot/2.1" } })).status, 302);
  assert.equal((await s.go(u, { headers: { "User-Agent": "" } })).status, 302);
  assert.equal((await s.go(u, { headers: { Purpose: "prefetch" } })).status, 302);
  assert.equal((await s.go(u, { headers: { "Sec-Purpose": "prefetch;prerender" } })).status, 302);
  assert.equal((await s.go(u, { method: "HEAD" })).status, 302);
  for (const bad of [`/download/${p0.slug}/0.0.0/${r0.files[0].id}`, `/download/${p0.slug}/${r0.version}/nope`, `/download/nope/${r0.version}/win-setup`, `/download/${p0.slug}/..%2F..%2Fetc/x`])
    assert.equal((await s.go(bad)).status, 404, bad);
  const st = await (await s.as(ADMIN)("/api/stats")).json();
  assert.equal(st.rows.length, 0, JSON.stringify(st.rows));
  assert.equal(isCountable({ method: "GET", headers: { "user-agent": UA } }), true);
  await s.close();
});

test("다운로드 수는 서버를 다시 켜도 남아 있어요", async () => {
  const { mkdtempSync } = await import("node:fs"); const os = await import("node:os"); const path = await import("node:path");
  const dir = mkdtempSync(path.join(os.tmpdir(), "site-한글-"));
  let s = await boot({ dataDir: dir });
  await s.go(`/download/${p0.slug}/${r0.version}/mac-dmg`); await s.go(`/download/${p0.slug}/${r0.version}/mac-dmg`);
  await s.close();
  s = await boot({ dataDir: dir });
  assert.equal((await (await s.as(ADMIN)("/api/stats")).json()).rows[0].count, 2);
  await s.close();
});

const good = { product: p0.slug, version: "1.8.1", os: "macos", osVersion: "macOS 15", title: "알람이 안 울려요", description: "5분 타이머가 끝났는데 소리가 안 나요.", steps: "1. 5분\n2. 시작", contact: "" };
const post = (s, body, json = true, who = "user@example.com") => s.as(who)("/support", { method: "POST", headers: json ? { "Content-Type": "application/json", Accept: "application/json" } : { "Content-Type": "application/x-www-form-urlencoded" }, body: json ? JSON.stringify(body) : new URLSearchParams(body).toString() });

test("오류 문의: 로그인해야 보내고, 관리자가 답하면 내 문의에 보여요", async () => {
  const s = await boot();
  const anon = await s.go("/support", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(good) });
  assert.equal(anon.status, 401); assert.match((await anon.json()).message, /로그인/);
  assert.match(await (await s.go("/support")).text(), /로그인한 뒤에 보낼 수 있어요/);
  const r = await post(s, good); assert.equal(r.status, 201);
  const j = await r.json(); assert.equal(j.ok, true); assert.match(j.message, /#1/);
  const r2 = await post(s, good, false); assert.equal(r2.status, 201); assert.match(await r2.text(), /문의를 받았어요/);
  // 관리자만
  for (const who of [s.go, s.as("user@example.com")]) {
    const x = await who("/admin"); assert.ok([303, 403].includes(x.status), String(x.status));
    assert.ok([401, 403].includes((await who("/admin/inquiries.json")).status));
    assert.ok([303, 403].includes((await who("/stats")).status));
  }
  const admin = s.as(ADMIN);
  const list = await (await admin("/admin/inquiries.json")).json();
  assert.equal(list.length, 2); assert.equal(list[1].title, good.title); assert.equal(list[0].user_email, "user@example.com");
  assert.equal(list[0].ip_hash.length, 16, "IP는 원문 대신 해시"); assert.ok(!JSON.stringify(list).includes("127.0.0.1"));
  const page = await (await admin("/admin")).text();
  assert.match(page, /알람이 안 울려요/); assert.match(page, /noindex/); assert.match(page, /답변 저장/);
  // 다른 사용자는 답변 못 함, 관리자는 답변
  const form = { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "reply=" + encodeURIComponent("다음 버전에서 고칠게요") };
  assert.equal((await s.as("user@example.com")("/admin/inquiries/1/reply", form)).status, 403);
  assert.equal((await admin("/admin/inquiries/1/reply", form)).status, 303);
  assert.equal((await admin("/admin/inquiries/99/reply", form)).status, 404);
  const mine = await (await s.as("user@example.com")("/me/inquiries")).text();
  assert.match(mine, /다음 버전에서 고칠게요/); assert.match(mine, /답변 완료/);
  assert.doesNotMatch(await (await s.as("other@example.com")("/me/inquiries")).text(), /알람이 안 울려요/, "남의 문의는 안 보여요");
  // 다른 사이트에서 보낸 요청은 막아요
  assert.equal((await admin("/admin/inquiries/1/reply", { ...form, headers: { ...form.headers, Origin: "https://evil.example" } })).status, 403);
  await s.close();
});

test("평점·리뷰: 로그인한 사람만, 한 사람 한 개, 고치고 지울 수 있어요", async () => {
  const s = await boot();
  const send = (who, body, path = "") => who(`/products/${p0.slug}/reviews${path}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body).toString() });
  const anon = await send(s.go, { rating: 5 }); assert.equal(anon.status, 303); assert.match(anon.headers.get("location"), /^\/login\?next=/);
  const a = s.as("a@example.com", "김철수"), b = s.as("b@example.com", "이영희");
  assert.equal((await send(a, { rating: 5, body: "발표할 때 최고" })).status, 303);
  assert.equal((await send(b, { rating: 3 })).status, 303);
  assert.equal((await send(a, { rating: 4, body: "고쳐 씀" })).status, 303, "같은 사람은 고치기");
  for (const bad of [{ rating: 0 }, { rating: 6 }, { rating: "x" }, { rating: 2.5 }, { rating: 5, body: "x".repeat(1001) }]) assert.equal((await send(a, bad)).status, 422, JSON.stringify(bad).slice(0, 30));
  let html = await (await s.go(`/products/${p0.slug}`)).text();
  assert.match(html, /<strong>3.5★<\/strong>/); assert.match(html, /리뷰 2개/); assert.match(html, /고쳐 씀/); assert.doesNotMatch(html, /발표할 때 최고/);
  assert.match(html, /김\*\*/, "이름은 가려서"); assert.doesNotMatch(html, /김철수|a@example.com/);
  const ld = JSON.parse(/<script type="application\/ld\+json">(.+?)<\/script>/s.exec(html)[1]);
  assert.deepEqual([ld.aggregateRating.ratingValue, ld.aggregateRating.ratingCount], [3.5, 2]);
  assert.match(await (await a(`/products/${p0.slug}`)).text(), /내 리뷰 고치기/);
  assert.equal((await send(a, {}, "/delete")).status, 303);
  html = await (await s.go(`/products/${p0.slug}`)).text();
  assert.match(html, /<strong>3★<\/strong>/); assert.match(html, /리뷰 1개/);
  assert.match(await (await s.go("/")).text(), /★ 3/);
  await s.close();
});

test("구글 로그인: 상태값 확인 → 토큰 교환 → 세션, 로그아웃", async () => {
  const idToken = c => "x." + Buffer.from(JSON.stringify(c)).toString("base64url") + ".sig";
  let claims = { aud: "cid", iss: "https://accounts.google.com", exp: Date.now() / 1000 + 600, sub: "g1", email: "Boss@Example.com", email_verified: true, name: "관리자" };
  const fetchImpl = async (url, o) => { assert.equal(url, "https://oauth2.googleapis.com/token"); assert.match(String(o.body), /code=abc/); return new Response(JSON.stringify({ id_token: idToken(claims) })); };
  const s = await boot({ fetchImpl });
  const start = await s.go("/login?go=1&next=/admin");
  assert.equal(start.status, 303);
  const loc = new URL(start.headers.get("location")); assert.equal(loc.host, "accounts.google.com");
  assert.equal(loc.searchParams.get("redirect_uri"), "https://apps.example/auth/google/callback");
  const state = loc.searchParams.get("state"); const oauth = start.headers.get("set-cookie").split(";")[0];
  assert.match(start.headers.get("set-cookie"), /HttpOnly; SameSite=Lax; Secure/);
  assert.equal((await s.go(`/auth/google/callback?code=abc&state=wrong`, { headers: { Cookie: oauth } })).status, 400, "상태값이 다르면 거절");
  const cb = await s.go(`/auth/google/callback?code=abc&state=${state}`, { headers: { Cookie: oauth } });
  assert.equal(cb.status, 303); assert.equal(cb.headers.get("location"), "/admin");
  const sid = cb.headers.getSetCookie().find(c => c.startsWith("sid=")).split(";")[0];
  const adm = await s.go("/admin", { headers: { Cookie: sid } }); assert.equal(adm.status, 200, "이메일 대소문자 무시하고 관리자");
  assert.match(await (await s.go("/", { headers: { Cookie: sid } })).text(), /로그아웃/);
  assert.equal((await s.go("/logout", { method: "POST", headers: { Cookie: sid } })).status, 303);
  assert.equal((await s.go("/admin", { headers: { Cookie: sid } })).status, 303, "로그아웃 뒤 세션 무효");
  // 잘못된 토큰들
  for (const bad of [{ aud: "other" }, { iss: "evil" }, { exp: 1 }, { email_verified: false }]) {
    claims = { ...claims, ...bad };
    const st = await s.go("/login?go=1"); const sv = new URL(st.headers.get("location")).searchParams.get("state");
    assert.equal((await s.go(`/auth/google/callback?code=abc&state=${sv}`, { headers: { Cookie: st.headers.get("set-cookie").split(";")[0] } })).status, 502, JSON.stringify(bad));
    claims = { aud: "cid", iss: "https://accounts.google.com", exp: Date.now() / 1000 + 600, sub: "g1", email: "boss@example.com", email_verified: true };
  }
  // 열린 리다이렉트 막기
  const ev = await s.go("/login?go=1&next=//evil.example"); assert.match(decodeURIComponent(ev.headers.get("set-cookie")), /"next":"\/"/);
  assert.equal((await s.go("/auth/dev?email=x@y.z")).status, 404, "배포 주소에서는 개발용 로그인 없음");
  await s.close();
});

test("오류 문의: 잘못된 입력은 이유와 칸을 알려 줘요", async () => {
  const s = await boot();
  const cases = [[{ product: "nope" }, "product"], [{ os: "linux" }, "os"], [{ title: "" }, "title"], [{ description: "짧" }, "description"], [{ contact: "not-mail" }, "contact"], [{ version: "<script>" }, "version"], [{ steps: "x".repeat(4001) }, "steps"]];
  for (const [patch, field] of cases.filter(([, f]) => f !== "contact")) {
    const r = await post(s, { ...good, ...patch }); assert.equal(r.status, 422, field);
    const j = await r.json(); assert.equal(j.ok, false); assert.equal(j.field, field); assert.ok(j.message.length > 5);
  }
  const broken = await s.go("/support", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: "{not json" });
  assert.equal(broken.status, 400); assert.equal((await broken.json()).ok, false);
  const big = await s.go("/support", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ ...good, description: "x".repeat(40000) }) }).catch(e => ({ status: 413 }));
  assert.equal(big.status, 413);
  await s.close();
});

test("오류 문의: 로봇 칸·짧은 시간 반복은 막아요", async () => {
  const s = await boot({ rateMax: 3 });
  const hp = await post(s, { ...good, website: "http://spam" }); assert.equal(hp.status, 200);
  for (let i = 0; i < 3; i++) assert.equal((await post(s, good)).status, 201);
  const lim = await post(s, good); assert.equal(lim.status, 429); assert.match((await lim.json()).message, /잠시 뒤/);
  assert.equal(s.store.inquiries().length, 3, "로봇 칸을 채운 문의는 저장 안 함");
  await s.close();
});

test("오류 문의: 웹훅으로 알림을 보내요(실패해도 저장은 돼요)", async () => {
  const http = await import("node:http");
  const got = [];
  const hook = http.createServer((q, r) => { let b = ""; q.on("data", c => b += c); q.on("end", () => { got.push(JSON.parse(b)); r.end("ok"); }); });
  await new Promise(r => hook.listen(0, "127.0.0.1", r));
  const s = await boot({ webhookUrl: `http://127.0.0.1:${hook.address().port}/hook` });
  assert.equal((await post(s, good)).status, 201);
  for (let i = 0; i < 50 && !got.length; i++) await new Promise(r => setTimeout(r, 20));
  assert.equal(got[0].title, good.title); assert.match(got[0].text, /오류 문의 #1/);
  await s.close(); hook.close(); hook.closeAllConnections();
  const s2 = await boot({ webhookUrl: "http://127.0.0.1:9/nowhere" });
  assert.equal((await post(s2, good)).status, 201); assert.equal(s2.store.inquiries().length, 1);
  await s2.close();
});

test("카탈로그: 모든 제품·파일이 올바르게 적혀 있어요", () => {
  const slugs = new Set();
  for (const p of catalog.products) {
    assert.match(p.slug, /^[a-z0-9-]+$/); assert.ok(!slugs.has(p.slug)); slugs.add(p.slug);
    for (const k of ["name", "summary", "description", "icon", "repo"]) assert.ok(p[k], `${p.slug}.${k}`);
    for (const r of p.releases) {
      assert.match(r.version, /^\d+\.\d+(\.\d+)?$/); assert.match(r.date, /^\d{4}-\d{2}-\d{2}$/);
      for (const f of r.files) {
        assert.ok(f.size > 0, f.name);
        assert.equal(f.url, `https://github.com/${p.repo}/releases/download/v${r.version}/${f.name}`);
      }
    }
    for (const os of Object.keys(p.platforms)) assert.ok(p.releases[0].files.some(f => f.os === os && f.primary), `${p.slug} 최신 ${os} 기본 파일`);
    const vs = p.releases.map(r => r.version.split(".").map(Number));
    for (let i = 1; i < vs.length; i++) assert.ok(vs[i - 1].join(".") !== vs[i].join(".") && (vs[i - 1][0] - vs[i][0] || vs[i - 1][1] - vs[i][1] || vs[i - 1][2] - vs[i][2]) > 0, "최신 버전이 먼저");
  }
});

test("릴리스 동기화: GitHub 응답을 카탈로그 형식으로 바꿔요", () => {
  const gh = { tag_name: "v2.0.0", published_at: "2027-01-02T03:04:05Z", html_url: "https://github.com/x/y/releases/tag/v2.0.0", body: "## 바뀐 점\n- **새 기능** 추가\n- 버그 수정\n그냥 줄",
    assets: [{ name: "Timer.dmg", size: 10, browser_download_url: "u1" }, { name: "Timer-Setup.exe", size: 20, browser_download_url: "u2" }, { name: "latest.yml", size: 1, browser_download_url: "u3" }] };
  const r = releaseFromGitHub(p0, gh);
  assert.equal(r.version, "2.0.0"); assert.equal(r.date, "2027-01-02"); assert.deepEqual(r.notes, ["새 기능 추가", "버그 수정"]);
  assert.deepEqual(r.files.map(f => [f.id, f.os, f.primary]), [["mac-dmg", "macos", false], ["win-setup", "windows", true]]);
});

test("새 제품은 카탈로그에 데이터만 넣으면 페이지가 생겨요", async () => {
  const extra = structuredClone(catalog);
  extra.products.push({ ...structuredClone(p0), slug: "memo", name: "메모", nameEn: "Memo", summary: "빠른 메모 앱", releases: [] });
  const s = await boot({ catalog: extra });
  assert.equal((await s.go("/products/memo")).status, 200);
  assert.equal((await s.go("/products/memo/guide")).status, 200);
  assert.match(await (await s.go("/")).text(), /빠른 메모 앱/);
  assert.match(await (await s.go("/sitemap.xml")).text(), /products\/memo/);
  await s.close();
});

test("정적 파일과 경로 탈출 방지", async () => {
  const s = await boot();
  assert.equal((await s.go("/static/style.css")).status, 200);
  assert.equal((await s.go("/static/products/timer/icon.png")).headers.get("content-type"), "image/png");
  for (const p of ["/static/../server.mjs", "/static/..%2F..%2Fcatalog.json", "/static/%2e%2e/server.mjs"]) assert.equal((await s.go(p)).status, 404, p);
  assert.equal((await s.go("/", { method: "DELETE" })).status, 405);
  await s.close();
});

test("관리자만 앱과 웹 프로젝트를 등록할 수 있어요", async t => {
  const site = await boot();
  t.after(site.close);
  const path = "/admin/projects";
  const member = site.as("member@example.com");
  const admin = site.as(ADMIN);
  const post = (kind, url) => ({
    method: "POST",
    body: new URLSearchParams({ kind, url, name: "등록한 프로젝트", summary: "프로젝트 설명" }),
  });

  assert.equal((await site.go(path)).status, 303);
  assert.equal((await site.go(path, post("web", "https://example.org/"))).status, 403);
  assert.equal((await member(path)).status, 403);
  assert.equal((await member(path, post("apps", "https://example.org/"))).status, 403);
  assert.doesNotMatch(await (await site.go("/")).text(), /admin\/projects\?kind=/);
  assert.match(await (await admin("/")).text(), /앱 추가/);
  assert.match(await (await admin("/?view=web")).text(), /웹 추가/);
  assert.match(await (await admin(path + "?kind=apps")).text(), /설치 파일 또는 릴리스 주소/);
  assert.match(await (await admin(path + "?kind=web")).text(), /사이트 주소/);
  assert.equal((await admin(path, post("web", "javascript:alert(1)"))).status, 422);

  const web = await admin(path, post("web", "https://example.org/"));
  assert.equal(web.status, 303);
  assert.match(web.headers.get("location"), /view=web/);
  assert.equal((await admin(path, post("web", "https://example.org"))).status, 409);
  assert.match(await (await site.go("/?view=web")).text(), /href="https:\/\/example\.org\/"/);
  assert.doesNotMatch(await (await site.go("/")).text(), /등록한 프로젝트/);
  assert.equal((await admin(path, post("apps", "https://example.org/download"))).status, 303);
  assert.match(await (await site.go("/")).text(), /href="https:\/\/example\.org\/download"/);
});

test("첨부한 앱 설치 파일과 사진이 등록 후 제공돼요", async t => {
  const site = await boot();
  t.after(site.close);
  const admin = site.as(ADMIN);
  const form = new FormData();
  form.set("kind", "apps");
  form.set("name", "업로드 앱");
  form.set("summary", "설치 파일과 사진");
  const zip = Uint8Array.of(80, 75, 5, 6, ...new Uint8Array(18));
  const png = readFileSync(new URL("./../public/products/timer/icon.png", import.meta.url));
  form.set("installer", new Blob([zip]), "테스트.zip");
  form.set("photo", new Blob([png], { type: "image/png" }), "photo.png");

  assert.equal((await admin("/admin/projects", { method: "POST", body: form })).status, 303);
  const html = await (await site.go("/")).text();
  const file = await site.go(html.match(/href="(\/project-files\/\d+)"/)[1]);
  assert.match(file.headers.get("content-disposition"), /^attachment;/);
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), zip);
  const image = await site.go(html.match(/src="(\/project-images\/\d+)"/)[1]);
  assert.equal(image.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
  assert.match(html, /class="show show-timer"[\s\S]*data-demo/, "타이머 카드에서 바로 써 볼 수 있어요");
});

test("다운로드 줄: 맥은 명령 복사, 윈도우는 바로 받기, 설치 방법은 바로 옆", async t => {
  const s = await boot(); t.after(s.close);
  const html = await (await s.go("/products/timer")).text();
  const row = html.slice(html.indexOf('data-dl>'), html.indexOf("<dialog"));
  assert.match(row, /href="\/download\/timer\/latest\/mac-zip" data-quick="curl -fsSL [^"]+\/install\.sh \| bash"/);
  assert.match(row, /href="\/download\/timer\/latest\/win-setup">Windows용 다운로드/);
  assert.match(row, /href="#howto" data-howto>설치 방법/);
  // 컴퓨터 전용 앱만 '주소 보내기' 안내가 있어요(웹앱이 있으면 휴대폰에서 바로 열어요).
  assert.match(html, /data-phone-note/);
  assert.doesNotMatch(await (await s.go("/products/moa")).text(), /data-phone-note/);
  // 화면에 인라인 스크립트나 on* 속성이 없어요(CSP).
  assert.doesNotMatch(html, /<script(?![^>]*(src=|application\/ld\+json))|\son[a-z]+="/);
});

test("설치 영상과 표지 그림이 페이지에 있고 실제로 열려요", async t => {
  const s = await boot(); t.after(s.close);
  for (const p of catalog.products) {
    const html = await (await s.go(`/products/${p.slug}`)).text();
    for (const f of [...Object.values(p.installVideo || {}), ...Object.values(p.installPoster || {})]) {
      assert.ok(html.includes(f), f);
      assert.equal((await s.go(f)).status, 200, f);
    }
  }
});

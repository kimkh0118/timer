// 서버에서 완성된 HTML을 만들어요(검색엔진이 첫 응답만 읽어도 내용이 다 보이게).
import Keys from "../../app/Resources/shortcuts.js";

export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const fmtSize = n => n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
const OS = { macos: "macOS", windows: "Windows" };

// 선 두께와 끝 모양이 같은 아이콘 한 벌
const ICONS = {
  home: '<path d="M4 11.2 12 4.5l8 6.7V18a2 2 0 0 1-2 2h-3.5v-5h-5v5H6a2 2 0 0 1-2-2z"/>',
  chat: '<path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 17h-6.5L8 20.5V17H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5z"/>',
  user: '<circle cx="12" cy="8.2" r="3.7"/><path d="M4.8 20a7.2 7.2 0 0 1 14.4 0"/>',
  prev: '<path d="m14.5 6-6 6 6 6"/>', next: '<path d="m9.5 6 6 6-6 6"/>',
};
const icon = k => `<svg class="ic" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">${ICONS[k]}</svg>`;

function layout(ctx, { title, description, path, body, jsonLd, noindex, shareImage, app }) {
  const { site, base } = ctx;
  const url = base + path;
  const navLink = (href, text) => `<a href="${href}"${path === href ? ' aria-current="page"' : ""}>${text}</a>`;
  const loginHref = `/login?next=${encodeURIComponent(ctx.path || "/")}`;
  const me = ctx.user ? (ctx.user.admin ? ["/admin", "관리"] : ["/me/inquiries", "내 문의"]) : [loginHref, "로그인"];
  const tab = (href, k, text, on) => `<a href="${href}"${on ? ' aria-current="page"' : ""}>${icon(k)}<span>${text}</span></a>`;
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
${noindex ? '<meta name="robots" content="noindex">' : ""}
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(site.name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
${shareImage ? `<meta property="og:image" content="${esc(base + shareImage)}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="kimkh_0118 스토어">
<meta name="twitter:card" content="summary_large_image">` : ""}
<meta property="og:locale" content="ko_KR">
<meta name="theme-color" content="#f2f3f7">
<link rel="icon" type="image/png" href="/static/store-idea-app-icon.png">
<link rel="preload" href="/static/fonts/pretendard-core.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/fonts/pretendard.css?v=${ctx.assetV || 1}">
<link rel="stylesheet" href="/static/style.css?v=${ctx.assetV || 1}">
${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>` : ""}
</head>
<body${app ? ` class="app-${esc(app)}"` : ""}>
<a class="skip" href="#main">본문으로 건너뛰기</a>
<header class="top"><div class="wrap">
  <a class="brand" href="/" aria-label="${esc(site.name)} 홈"><img src="/static/store-idea-app-icon.png" alt="" width="40" height="40"><span>${esc(site.name.split(" ")[0])}</span></a>
  <nav aria-label="주요 메뉴">${navLink("/", "홈")}${navLink("/support", "오류 문의")}${ctx.user ? `${ctx.user.admin ? navLink("/admin", "관리") : navLink("/me/inquiries", "내 문의")}<form method="post" action="/logout"><button class="linkish" type="submit" title="${esc(ctx.user.email)}">로그아웃</button></form>` : `<a class="login-btn" href="${loginHref}">로그인</a>`}</nav>
</div></header>
<main id="main">${body}</main>
<footer class="foot"><div class="wrap">
  <p>${esc(site.name)}</p>
  <nav aria-label="아래쪽 메뉴"><a href="/">홈</a><a href="/support">오류 문의</a><a href="https://github.com/${esc(site.repoOwner)}" rel="noopener">GitHub</a></nav>
</div></footer>
<nav class="tabbar" aria-label="빠른 메뉴">${tab("/", "home", "홈", path === "/")}${tab("/support", "chat", "오류 문의", path === "/support")}${tab(me[0], "user", me[1], path === me[0] || path === "/login")}</nav>
<script src="/static/app.js?v=${ctx.assetV || 1}" defer></script>
</body>
</html>`;
}

const latest = p => p.releases[0];
const primary = (r, os) => r && (r.files.find(f => f.os === os && f.primary) || r.files.find(f => f.os === os));
const dl = (p, r, f) => `/download/${p.slug}/${r.version}/${f.id}`;
// 큰 다운로드 버튼은 늘 최신 버전으로(예전 페이지를 열어 둔 채 눌러도 새 파일을 받게)
const dlLatest = (p, f) => `/download/${p.slug}/latest/${f.id}`;

const n = x => (x || 0).toLocaleString("ko-KR");
const short = c => c >= 10000 ? (c / 10000).toFixed(c >= 100000 ? 0 : 1).replace(/\.0$/, "") + "만" : n(c);

// 앱을 보여 주는 무대: 타이머는 그 자리에서 눌러 보는 진짜 타이머(app.js), 다른 앱은 화면 사진이에요.
function stage(p) {
  if (p.showcase === "timer") return `<div class="stage"><div class="demo" data-demo role="group" aria-label="타이머 써 보기">
    <div class="demo-row"><button type="button" class="demo-step" data-demo-step="-60" aria-label="1분 빼기" disabled>−</button><output class="demo-time" role="timer" aria-live="off">05:00</output><button type="button" class="demo-step" data-demo-step="60" aria-label="1분 더하기" disabled>+</button></div>
    <progress class="demo-bar" max="1" value="1" aria-hidden="true"></progress>
    <div class="demo-row"><button type="button" class="demo-btn" data-demo-reset disabled>초기화</button><button type="button" class="demo-btn demo-go" data-demo-go disabled>시작</button></div>
  </div><p class="demo-hint">받기 전에 여기서 눌러 보세요</p></div>`;
  const s = p.screenshots?.[0];
  return s ? `<div class="stage stage-shot"><img src="${esc(s.src)}" alt="${esc(s.alt)}" width="${s.width}" height="${s.height}"></div>` : "";
}

export function home(ctx, counts, ratings = {}, view = "apps", projects = []) {
  const { site, catalog } = ctx;
  const web = view === "web";
  const owner = encodeURIComponent(site.repoOwner);
  const timer = catalog.products.find(p => p.slug === "timer");
  const chips = p => `<span class="chips">${ratings[p.slug]?.count ? `<span>★ ${ratings[p.slug].avg}</span>` : ""}<span>${short(counts[p.slug])}회 받음</span><span>${Object.keys(p.platforms).map(o => OS[o]).join(", ")}</span></span>`;
  // showcase가 있는 앱은 앱의 색으로 물든 큰 카드로, 없는 앱은 줄로 보여 줘요.
  const tiles = catalog.products.map(p => {
    const search = `data-search="${esc([p.name, p.nameEn, p.summary, ...(p.keywords || [])].join(" ").toLowerCase())}"`;
    if (p.showcase) return `<li class="show show-${esc(p.slug)}" ${search}>
  <div class="show-text"><img class="appicon" src="${esc(p.icon)}" alt="" width="60" height="60">
    <h2><a href="/products/${p.slug}">${esc(p.name)}</a></h2><p>${esc(p.summary)}</p>${chips(p)}</div>
  ${stage(p)}
</li>`;
    return `<li class="tile" ${search}>
  <a href="/products/${p.slug}">
    <img class="appicon" src="${esc(p.icon)}" alt="" width="64" height="64">
    <span class="tile-body"><strong>${esc(p.name)}</strong><span class="sub">${esc(p.summary)}</span>${chips(p)}</span><span class="pill-btn">보기</span>
  </a>
</li>`;
  }).join("\n");
  const projectTiles = projects.map(p => `<li class="tile" data-search="${esc(`${p.name} ${p.summary}`.toLowerCase())}">
    <a href="${p.file_name ? `/project-files/${p.id}` : esc(p.url)}">${p.image_type ? `<img class="project-photo" src="/project-images/${p.id}" width="64" height="64" alt="" loading="lazy">` : ""}<span class="tile-body"><strong>${esc(p.name)}</strong><span class="sub">${esc(p.summary)}</span></span><span class="pill-btn">${web ? "열기" : "받기"}</span></a>
  </li>`).join("");
  const body = `<section class="wrap intro">
  <h1>${esc(site.tagline)}</h1>
  <img src="/static/store-idea-app-icon.png" alt="" width="200" height="200">
</section>
<section class="wrap projects" id="projects">
  <div class="project-toolbar">
    <nav class="project-nav" aria-label="프로젝트 종류">
      <a href="/#projects"${web ? "" : ' aria-current="page"'}>앱</a>
      <a href="/?view=web#projects"${web ? ' aria-current="page"' : ""}>웹</a>
    </nav>
    <label class="search"><span class="sr">프로젝트 검색</span><input id="q" type="search" placeholder="프로젝트 검색" autocomplete="off"></label>
    ${ctx.user?.admin ? `<a class="btn project-add" href="/admin/projects?kind=${view}">+ ${web ? "웹" : "앱"} 추가</a>` : ""}
  </div>
  <ul class="tiles" id="cards">${web ? `<li class="tile" data-search="${esc(site.name.toLowerCase())} 앱 스토어 설치 파일 다운로드"><a href="/">
    <img class="appicon" src="/static/store-idea-app-icon.png" alt="" width="64" height="64">
    <span class="tile-body"><strong>${esc(site.name)}</strong><span class="sub">앱을 둘러보고 설치 파일을 받는 이 사이트예요</span></span><span class="pill-btn">열기</span>
  </a></li>` : tiles}${projectTiles}</ul>
  <p id="empty" class="empty" role="status" hidden>검색 결과가 없어요. 다른 말로 찾아보세요.</p>
</section>
<section class="wrap"><div class="maker">
  <div><h2>kimkh_0118</h2><p>이 스토어의 앱을 만드는 개발자예요.</p></div>
  <div class="actions"><a class="btn soft" href="https://github.com/${owner}">GitHub 프로필</a>${timer?.repo ? `<a class="btn soft" href="https://github.com/${esc(timer.repo)}">타이머 소스 코드</a>` : ""}</div>
</div></section>`;
  return layout(ctx, {
    title: "kimkh_0118 스토어", description: "타이머 다운로드와 앱·웹 프로젝트, GitHub 링크를 한곳에서.", path: "/", body, shareImage: "/static/store-share-title.jpg",
    jsonLd: { "@context": "https://schema.org", "@type": "WebSite", name: site.name, url: ctx.base + "/" },
  });
}

export function projectForm(ctx, fields = {}, error = "") {
  const web = fields?.kind === "web";
  const kind = web ? "web" : "apps";
  const title = web ? "웹 추가" : "앱 추가";
  const body = `<section class="wrap prose">
    <h1>${title}</h1>
    ${error ? `<p class="status err" role="alert">${esc(error)}</p>` : ""}
    <form class="form" action="/admin/projects" method="post" enctype="multipart/form-data" data-project-form>
      <input type="hidden" name="kind" value="${kind}">
      <div class="row"><label for="project-name">${web ? "사이트 이름" : "앱 이름"}</label><input id="project-name" name="name" required maxlength="80" value="${esc(fields?.name)}"></div>
      <div class="row"><label for="project-summary">짧은 설명</label><textarea id="project-summary" name="summary" rows="3" required maxlength="240">${esc(fields?.summary)}</textarea></div>
      <div class="row"><label for="project-url">${web ? "사이트 주소" : "설치 파일 또는 릴리스 주소"}</label><input id="project-url" name="url" type="url"${web ? " required" : ""} maxlength="2048" placeholder="https://" aria-describedby="project-url-help" value="${esc(fields?.url)}"><p class="meta" id="project-url-help">${web ? "방문자가 브라우저에서 열 수 있는 공개 주소를 입력하세요." : "설치 파일의 다운로드 주소나 GitHub Releases 주소를 입력하세요."}</p></div>
      ${web ? "" : `<div class="row"><label for="project-installer">설치 파일 직접 올리기</label><input id="project-installer" name="installer" type="file" accept=".zip,.dmg,.pkg,.exe,.msi" aria-describedby="project-upload-help"></div>`}
      <div class="row"><label for="project-photo">대표 사진 (선택)</label><input id="project-photo" name="photo" type="file" accept="image/png,image/jpeg" aria-describedby="project-upload-help"><img class="project-photo-preview" alt="선택한 대표 사진" hidden></div>
      <p class="meta" id="project-upload-help">${web ? "PNG 또는 JPG 사진은 1.8MB까지 올릴 수 있어요." : "설치 파일과 사진을 합쳐 1.8MB까지 직접 올릴 수 있어요. 더 큰 설치 파일은 릴리스 주소를 입력하세요."}</p>
      <div class="actions"><button class="btn" type="submit">${web ? "웹 등록" : "앱 등록"}</button><a class="btn ghost" href="${web ? "/?view=web#projects" : "/#projects"}">취소</a></div>
    </form></section>`;
  return layout(ctx, { title, description: title, path: "/admin/projects", body, noindex: true });
}

// quickInstall: true면 /install.sh, { macos: "/install-xxx.sh" }처럼 적으면 제품마다 다른 설치 명령을 써요.
// 맥 버튼만 명령을 써요. 윈도우 버튼은 설치 파일을 바로 받아요.
const macCmd = (ctx, p) => `curl -fsSL ${ctx.base}${p.quickInstall?.macos || "/install.sh"} | bash`;

// 맥 다운로드 버튼은 이 한 줄 설치 명령을 복사하고 붙여 넣는 법을 보여 줘요(app.js). 파일로 받기도 고를 수 있어요.
function installButtons(ctx, p, r) {
  if (!r) return `<p class="meta">아직 배포된 버전이 없어요.</p>`;
  return `${p.webApp ? "" : `<div class="phone-note" data-phone-note hidden>
  <p><strong>${esc(p.name)}</strong>는 컴퓨터에서 쓰는 앱이에요. 이 페이지 주소를 컴퓨터로 보내서 열어 주세요.</p>
  <button type="button" class="btn" data-share>주소 보내기</button>
</div>`}<div class="install" data-dl>${Object.entries(p.platforms).map(([os, info]) => {
    const f = primary(r, os); if (!f) return "";
    const others = r.files.filter(x => x.os === os && x !== f);
    return `<div class="dl-os" data-os="${os}">
  <a class="btn" href="${dlLatest(p, f)}"${p.quickInstall && os === "macos" ? ` data-quick="${esc(macCmd(ctx, p))}"` : ""}>${OS[os]}용 다운로드</a>
  <span class="meta">${esc(info.minOs)}, ${fmtSize(f.size)}</span>
  ${others.map(o => `<a class="alt" href="${dlLatest(p, o)}">${esc(o.kind)}</a>`).join("")}
</div>`;
  }).join("")}${p.webApp ? `<div class="dl-os" data-os="phone">
  <a class="btn" href="${esc(p.webApp.url)}">휴대폰 웹앱 열기</a>
  <span class="meta">iPhone과 Android에서 설치 없이</span>
  <a class="alt" href="#phone">홈 화면에 추가하는 법</a>
</div>` : ""}${p.install ? `<div class="dl-os dl-help"><a class="btn" href="#howto" data-howto>설치 방법</a><span class="meta">${p.installVideo ? "영상과 함께 차례대로" : "차례대로 따라 하기"}</span></div>` : ""}</div>`;
}

export function product(ctx, p, counts, rv = { summary: { count: 0, avg: null, dist: {} }, list: [], mine: null }) {
  const r = latest(p);
  const platformNames = Object.keys(p.platforms).map(os => OS[os]).join(" · ");
  const sizes = r ? Object.keys(p.platforms).map(os => primary(r, os)).filter(Boolean) : [];
  const softwareLd = {
    "@context": "https://schema.org", "@type": "SoftwareApplication",
    name: p.name, alternateName: p.nameEn, description: p.description,
    applicationCategory: p.category, operatingSystem: Object.values(p.platforms).map(x => x.label).join(", "),
    url: `${ctx.base}/products/${p.slug}`, image: ctx.base + p.icon,
    offers: { "@type": "Offer", price: "0", priceCurrency: "KRW" },
    ...(rv.summary.count ? { aggregateRating: { "@type": "AggregateRating", ratingValue: rv.summary.avg, ratingCount: rv.summary.count, bestRating: 5, worstRating: 1 } } : {}),
    ...(r ? { softwareVersion: r.version, datePublished: r.date, downloadUrl: r.files.map(f => ctx.base + dl(p, r, f)), fileSize: fmtSize(sizes[0]?.size || r.files[0].size) } : {}),
  };
  const stat = (v, k) => `<div class="stat"><strong>${v}</strong><span>${k}</span></div>`;
  const body = `<section class="wrap"><div class="hero${p.showcase ? ` show-${esc(p.slug)}` : ""}">
  <div class="hero-text">
    <img class="appicon big" src="${esc(p.icon)}" alt="${esc(p.name)} 아이콘" width="96" height="96">
    <h1>${esc(p.name)}</h1>
    <p class="tag">${esc(p.summary)}</p>
    ${installButtons(ctx, p, r)}
  </div>
  ${p.showcase ? stage(p) : ""}
</div></section>
<section class="wrap">
  <div class="stats">
    ${stat(short(counts[p.slug]) + "회", "다운로드 요청 수")}
    ${stat(rv.summary.count ? `${rv.summary.avg}★` : "—", `<a href="#reviews">리뷰 ${n(rv.summary.count)}개</a>`)}
    ${r ? stat("v" + esc(r.version), esc(r.date.replace(/-/g, "."))) : ""}
    ${stat("무료", "가격")}
  </div>
  ${p.quickInstall ? `<dialog class="qdlg" id="quickDlg" aria-labelledby="qdlg-title">
    <h2 id="qdlg-title">설치 명령을 복사했어요</h2>
    <p class="meta">아래 순서대로 하면 받기·설치·실행까지 한 번에 끝나요. 보안 경고도 안 떠요.</p>
    <ol>
      <li><kbd>⌘</kbd> + <kbd>Space</kbd> 누르고 <b>터미널</b> 입력 → <kbd>Enter</kbd></li>
      <li>터미널 창에 <kbd>⌘</kbd> + <kbd>V</kbd> (붙여 넣기)</li>
      <li><kbd>Enter</kbd> → 끝! 잠시 뒤 ${esc(p.name)}가 켜져요</li>
    </ol>
    <div class="qdlg-cmd"><code></code><button type="button" class="btn" data-copy="">다시 복사</button></div>
    <div class="qdlg-actions"><a class="alt" data-file href="#">그냥 설치 파일로 받을래요</a><button type="button" class="btn" data-close>확인</button></div>
  </dialog>` : ""}
</section>
${p.webApp ? `<section class="wrap block" id="phone"><h2>휴대폰에서 쓰기</h2><div class="block-body">
  <p class="about">${esc(p.webApp.note)}</p>
  <div class="phone-box">
    <figure class="phone-qr"><img src="${esc(p.webApp.qr)}" alt="${esc(p.webApp.url)} QR 코드" width="148" height="148"><figcaption>카메라로 찍으면 열려요</figcaption></figure>
    <div class="two">${[["ios", "iPhone · iPad (Safari)"], ["android", "Android (Chrome)"]].filter(([k]) => p.webApp[k]).map(([k, t]) => `<div><h3>${t}</h3>${p.webApp.video?.[k] ? `<video class="guide-video phone-video" src="${esc(p.webApp.video[k])}?v=${ctx.assetV || 1}" controls muted playsinline preload="metadata" aria-label="${t} 설치 영상"></video>` : ""}<ol>${p.webApp[k].map(s => `<li>${esc(s)}</li>`).join("")}</ol></div>`).join("")}</div>
  </div>
  <p class="actions"><a class="btn soft" href="${esc(p.webApp.url)}">웹앱 열기</a> <span class="meta">${esc(p.webApp.url.replace(/^https?:\/\//, ""))}</span></p>
</div></section>` : ""}
${p.preview || p.screenshots.length ? `<section class="wrap gallery"><div class="gallery-head"><h2 id="screenshots">앱 화면</h2><div class="arrows" data-arrows hidden><button type="button" data-dir="-1" aria-label="이전 화면">${icon("prev")}</button><button type="button" data-dir="1" aria-label="다음 화면">${icon("next")}</button></div></div>
  <div class="shots" tabindex="0" role="group" aria-labelledby="screenshots">
    ${p.preview ? `<figure>
      <video controls playsinline preload="none" poster="${esc(p.preview.poster)}" aria-label="${esc(p.name)} 소개 영상" width="1280" height="720">
        <source src="${esc(p.preview.src)}" type="video/mp4">
        <a href="${esc(p.preview.src)}">소개 영상 열기</a>
      </video>
      <figcaption>앱 미리보기</figcaption>
    </figure>` : ""}
    ${p.screenshots.map(s => `<figure><img src="${esc(s.src)}" alt="${esc(s.alt)}" width="${s.width}" height="${s.height}" loading="lazy">${s.title ? `<figcaption>${esc(s.title)}</figcaption>` : ""}</figure>`).join("")}
  </div>
</section>` : ""}
<section class="wrap block"><h2>앱 정보</h2><div class="block-body">
  <p class="about">${esc(p.description)}</p>
  ${p.features.length ? `<ul class="feats">${p.features.map(f => `<li><strong>${esc(f.title)}</strong><p>${esc(f.text)}</p></li>`).join("")}</ul>` : ""}
</div></section>
${r && r.notes.length ? `<section class="wrap block"><h2>새로운 기능 <span class="meta">v${esc(r.version)} · ${esc(r.date)}</span></h2><div class="block-body"><ul class="notes">${r.notes.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div></section>` : ""}
<section class="wrap block"><h2>더 알아보기</h2><div class="block-body">
  <a class="row-link" href="/products/${p.slug}/guide"><span><strong>사용 설명서${p.slug === "timer" ? " · 단축키" : ""}</strong><small>처음 쓰는 법을 한눈에</small></span><span class="chev"></span></a>
  ${p.install ? `<details class="row-link" id="howto"><summary><span><strong>설치 방법</strong><small>${p.installVideo ? "영상과 함께 차례대로 · " : ""}처음 열 때 경고가 뜨면</small></span><span class="chev"></span></summary>
    <div class="two">${Object.entries(p.install).map(([os, steps]) => `<div><h3>${OS[os]}</h3>${p.installVideo?.[os] ? `<video class="guide-video" src="${esc(p.installVideo[os])}?v=${ctx.assetV || 1}" ${p.installPoster?.[os] ? `poster="${esc(p.installPoster[os])}?v=${ctx.assetV || 1}" ` : ""}width="1280" height="960" controls muted playsinline preload="metadata" aria-label="${OS[os]} 설치 영상"></video>` : ""}<ol>${steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol></div>`).join("")}</div></details>` : ""}
  <details class="row-link"><summary><span><strong>이전 버전</strong><small>${p.releases.length}개 버전</small></span><span class="chev"></span></summary>
    <table class="tbl"><tbody>${p.releases.map(v => `<tr><td>v${esc(v.version)}<br><span class="meta">${esc(v.date)}</span></td><td>${v.files.map(f => `<a href="${dl(p, v, f)}">${OS[f.os]} · ${esc(f.name)}</a> <span class="meta">${fmtSize(f.size)}</span>`).join("<br>")}</td></tr>`).join("")}</tbody></table></details>
  <a class="row-link" href="/support?product=${p.slug}"><span><strong>오류 문의</strong><small>문제가 있으면 알려 주세요</small></span><span class="chev"></span></a>
</div></section>
${reviewsBlock(ctx, p, rv)}
<section class="wrap block"><h2>지원 환경</h2><div class="block-body"><dl class="info">
  ${Object.entries(p.platforms).map(([os, i]) => `<div><dt>${OS[os]}</dt><dd>${esc(i.minOs)}<br><span class="meta">${esc(i.arch)}</span></dd></div>`).join("")}
  <div><dt>확인한 환경</dt><dd>${Object.values(p.verified || {}).map(esc).join("<br>")}</dd></div>
  ${r ? `<div><dt>버전 기록</dt><dd><a href="${esc(r.url)}" rel="noopener">GitHub에서 보기</a></dd></div>` : ""}
</dl></div></section>`;
  return layout(ctx, {
    title: `${p.name} 다운로드 (${platformNames}) — ${ctx.site.name}`,
    description: `${p.summary} 무료 다운로드${r ? ` v${r.version}` : ""}. ${platformNames} 설치 파일과 설치 방법.`,
    path: `/products/${p.slug}`, body, jsonLd: softwareLd, app: p.slug,
  });
}

export function shortcutTable(os) {
  const k = os === "macos" ? "mac" : "win";
  return `<table class="tbl"><caption class="sr">${OS[os]} 단축키</caption><thead><tr><th scope="col">기능</th><th scope="col">단축키</th></tr></thead><tbody>
${Keys.helpRows(k).map(r => `<tr><td>${esc(r.label)}</td><td>${Keys.keycaps(r.keys).map(k => `<kbd>${esc(k)}</kbd>`).join('<span class="then" aria-hidden="true">+</span>')}</td></tr>`).join("\n")}
</tbody></table>
<p class="meta">${esc(Keys.HELP[k].note)}</p>`;
}

export function guide(ctx, p) {
  const g = p.guide || { intro: "", steps: [], faq: [] };
  const body = `<section class="wrap app-head">
  <img class="appicon" src="${esc(p.icon)}" alt="" width="64" height="64">
  <div class="app-title"><a class="dev" href="/products/${p.slug}">${esc(p.name)}</a><h1>사용 설명서</h1></div>
</section>
<section class="wrap block"><h2>이렇게 써요</h2><div class="block-body">
${g.intro ? `<p class="about">${esc(g.intro)}</p>` : ""}
<ol class="steps">${g.steps.map(([t, x], i) => `<li><span class="num" aria-hidden="true">${i + 1}</span><div><h3>${esc(t)}</h3><p>${esc(x)}</p></div></li>`).join("")}</ol></div></section>
${p.slug === "timer" ? `<section class="wrap block"><h2 id="shortcuts">단축키</h2><div class="block-body">
<div class="tabs" data-tabs role="group" aria-label="운영체제"><button type="button" data-tab="macos" aria-pressed="true">macOS</button><button type="button" data-tab="windows" aria-pressed="false">Windows</button></div>
<div class="scroll" data-panel="macos">${shortcutTable("macos")}</div>
<div class="scroll" data-panel="windows">${shortcutTable("windows")}</div></div></section>` : ""}
<section class="wrap block"><h2>자주 묻는 질문</h2><div class="block-body">${g.faq.map(([q, a]) => `<details class="row-link"><summary><span><strong>${esc(q)}</strong></span><span class="chev"></span></summary><p>${esc(a)}</p></details>`).join("")}</div></section>
<section class="wrap actions"><a class="btn" href="/products/${p.slug}">다운로드</a><a class="btn ghost" href="/support?product=${p.slug}">오류 문의</a></section>`;
  return layout(ctx, {
    title: `${p.name} 사용 설명서${p.slug === "timer" ? "·단축키" : ""} — ${ctx.site.name}`,
    description: `${g.intro || `${p.name} 사용 방법과 자주 묻는 질문.`}`,
    path: `/products/${p.slug}/guide`, body, app: p.slug,
    jsonLd: { "@context": "https://schema.org", "@type": "HowTo", name: `${p.name} 사용법`, step: g.steps.map(([t, x]) => ({ "@type": "HowToStep", name: t, text: x })) },
  });
}

const stars = k => "★★★★★".slice(0, k) + "☆☆☆☆☆".slice(0, 5 - k);
const maskName = n => { n = String(n || "사용자"); return n.length <= 1 ? n : n[0] + "*".repeat(Math.min(n.length - 1, 2)); };
const day = t => String(t || "").slice(0, 10).replace(/-/g, ".");

function reviewsBlock(ctx, p, rv) {
  const { summary: s, list, mine } = rv;
  const bars = [5, 4, 3, 2, 1].map(k => { const c = s.dist[k] || 0, w = s.count ? Math.round(c / s.count * 100) : 0; return `<div class="bar"><span>${k}</span><i><b style="width:${w}%"></b></i></div>`; }).join("");
  const form = ctx.user ? `<form class="review-form" method="post" action="/products/${p.slug}/reviews">
    <fieldset class="rate"><legend>${mine ? "내 리뷰 고치기" : "평가하기"}</legend>
      ${[5, 4, 3, 2, 1].map(k => `<input type="radio" id="r${k}" name="rating" value="${k}"${mine?.rating === k ? " checked" : ""} required><label for="r${k}" title="${k}점">★</label>`).join("")}
    </fieldset>
    <textarea name="body" aria-label="리뷰 내용" maxlength="1000" rows="3" placeholder="어땠는지 짧게 남겨 주세요 (선택)">${esc(mine?.body || "")}</textarea>
    <div class="actions"><button class="btn" type="submit">${mine ? "고치기" : "올리기"}</button>${mine ? `<button class="btn ghost" type="submit" formaction="/products/${p.slug}/reviews/delete">지우기</button>` : ""}</div>
  </form>` : `<a class="btn ghost" href="/login?next=${encodeURIComponent(`/products/${p.slug}#reviews`)}">로그인하고 리뷰 쓰기</a>`;
  return `<section class="wrap block" id="reviews"><h2>평점 및 리뷰</h2><div class="block-body">
  ${s.count ? `<div class="rating-sum"><div class="big"><strong>${s.avg}</strong><span class="stars" role="img" aria-label="5점 중 ${s.avg || 0}점">${stars(Math.round(s.avg || 0))}</span><span class="meta">리뷰 ${n(s.count)}개</span></div><div class="bars" aria-hidden="true">${bars}</div></div>` : ""}
  ${form}
  <ul class="reviews">${list.map(x => `<li><div class="rv-head"><span class="avatar" aria-hidden="true">${esc(maskName(x.name)[0])}</span><strong>${esc(maskName(x.name))}</strong></div>
    <div><span class="stars small" role="img" aria-label="${x.rating}점">${stars(x.rating)}</span> <span class="meta">${day(x.updated_at)}${x.app_version ? ` · v${esc(x.app_version)}` : ""}</span></div>${x.body ? `<p>${esc(x.body)}</p>` : ""}</li>`).join("") || `<li class="meta">아직 리뷰가 없어요. 첫 리뷰를 남겨 주세요.</li>`}</ul>
</div></section>`;
}

export function login(ctx, { next, devLogin, ready }) {
  const body = `<section class="wrap prose">
  <h1>로그인</h1><p class="lead">로그인하면 오류 문의와 리뷰를 남길 수 있어요. 이름과 이메일만 받아요.</p>
  ${ready ? `<a class="btn" href="/login?go=1&next=${encodeURIComponent(next)}"><span class="g" aria-hidden="true">G</span> Google 계정으로 계속하기</a>` : `<p class="status err">지금은 구글 로그인을 쓸 수 없어요. 잠시 뒤에 다시 시도해 주세요.</p>`}
  ${devLogin ? `<form class="dev-login" action="/auth/dev"><input type="hidden" name="next" value="${esc(next)}"><p class="meta">개발용 로그인 (localhost 전용)</p><input name="email" type="email" aria-label="이메일" placeholder="이메일" required><input name="name" aria-label="이름" placeholder="이름"><button class="btn ghost" type="submit">개발용으로 로그인</button></form>` : ""}
</section>`;
  return layout(ctx, { title: `로그인 — ${ctx.site.name}`, description: "로그인", path: "/login", body, noindex: true });
}

export function message(ctx, title, text, back = "/") {
  return layout(ctx, { title: `${title} — ${ctx.site.name}`, description: title, path: "/message", noindex: true, body: `<section class="wrap prose"><h1>${esc(title)}</h1><p class="lead">${esc(text)}</p><a class="btn ghost" href="${esc(back)}">돌아가기</a></section>` });
}

const STATUS = { new: "확인 중", answered: "답변 완료", closed: "닫힘" };
// "Windows"를 고르고 버전에 "Windows 11"이라고 적으면 한 번만 보여 줘요.
const osText = i => { const name = OS[i.os] || i.os, v = String(i.os_version || ""); return v.toLowerCase().startsWith(name.toLowerCase()) ? v : `${name} ${v}`.trim(); };
function inquiryCard(ctx, i, admin) {
  const productName = slug => ctx.catalog.products.find(p => p.slug === slug)?.name || slug;
  return `<li class="inq" id="inq-${i.id}">
  <div class="inq-head"><span class="pill ${esc(i.status)}">${STATUS[i.status] || esc(i.status)}</span><strong>#${i.id} ${esc(i.title)}</strong><span class="meta">${day(i.created_at)}</span></div>
  <p class="meta">${esc(productName(i.product))} ${esc(i.app_version || "")} · ${esc(osText(i))}${admin ? ` · ${esc(i.user_name || "")} &lt;${esc(i.user_email || i.contact || "비로그인")}&gt;` : ""}</p>
  <p>${esc(i.description)}</p>${i.steps ? `<pre>${esc(i.steps)}</pre>` : ""}
  ${admin ? `<form method="post" action="/admin/inquiries/${i.id}/reply" class="reply-form">
    <textarea name="reply" aria-label="답변" rows="3" maxlength="4000" placeholder="답변 쓰기">${esc(i.reply || "")}</textarea>
    <div class="actions"><select name="status" aria-label="상태">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${(i.reply ? (i.status === "new" ? "answered" : i.status) : i.status) === k ? " selected" : ""}>${v}</option>`).join("")}</select><button class="btn" type="submit">답변 저장</button></div>
  </form>` : i.reply ? `<div class="answer"><strong>개발자 답변</strong> <span class="meta">${day(i.replied_at)}</span><p>${esc(i.reply)}</p></div>` : ""}
</li>`;
}

export function myInquiries(ctx, list) {
  const body = `<section class="wrap prose"><h1>내 문의</h1>
  <ul class="inqs">${list.map(i => inquiryCard(ctx, i, false)).join("") || `<li class="meta">보낸 문의가 없어요.</li>`}</ul>
  <a class="btn" href="/support">새 문의</a></section>`;
  return layout(ctx, { title: `내 문의 — ${ctx.site.name}`, description: "내 문의", path: "/me/inquiries", body, noindex: true });
}

export function support(ctx, q = {}) {
  const { catalog } = ctx;
  const sel = q.product || catalog.products[0]?.slug;
  const body = `<section class="wrap prose">
<h1>오류 문의</h1>
<p class="lead">문제가 생겼나요? 남겨 주시면 확인하고 답변할게요.</p>
${!ctx.user ? `<div class="box"><p>문의는 로그인한 뒤에 보낼 수 있어요.</p><a class="btn" href="/login?next=${encodeURIComponent("/support" + (q.product ? "?product=" + q.product : ""))}"><span class="g" aria-hidden="true">G</span> Google 계정으로 로그인</a></div>` : `<p class="meta">${esc(ctx.user.name)} (${esc(ctx.user.email)}) 계정으로 보내요 · <a href="/me/inquiries">내 문의 보기</a></p>
<form id="inq" class="form" method="post" action="/support" novalidate>
  <div class="row"><label for="f-product">제품</label><select id="f-product" name="product" required>${catalog.products.map(p => `<option value="${p.slug}"${p.slug === sel ? " selected" : ""}>${esc(p.name)}</option>`).join("")}</select></div>
  <div class="row"><label for="f-version">앱 버전 <span class="opt">(선택)</span></label><input id="f-version" name="version" maxlength="20" placeholder="예: ${esc(latest(catalog.products.find(p => p.slug === sel) || catalog.products[0])?.version || "1.0.0")}" value="${esc(q.version || "")}"></div>
  <div class="row"><label for="f-os">운영체제</label><select id="f-os" name="os" required><option value="">선택</option><option value="macos">macOS</option><option value="windows">Windows</option></select></div>
  <div class="row"><label for="f-osv">운영체제 버전 <span class="opt">(선택)</span></label><input id="f-osv" name="osVersion" maxlength="40" placeholder="예: macOS 15, Windows 11"></div>
  <div class="row"><label for="f-title">무슨 문제인가요?</label><input id="f-title" name="title" required maxlength="120" placeholder="한 줄로 적어 주세요"></div>
  <div class="row"><label for="f-desc">자세한 설명</label><textarea id="f-desc" name="description" required maxlength="4000" rows="5"></textarea></div>
  <div class="row"><label for="f-steps">다시 생기게 하는 방법 <span class="opt">(선택)</span></label><textarea id="f-steps" name="steps" maxlength="4000" rows="4" placeholder="1. 앱을 켠다&#10;2. ..."></textarea></div>
  <div class="hp" aria-hidden="true"><label for="f-web">비워 두세요</label><input id="f-web" name="website" tabindex="-1" autocomplete="off"></div>
  <p class="meta">답변은 '내 문의'에서 볼 수 있어요. 보낸 내용과 로그인한 계정(이름·이메일)만 문제 해결에 써요.</p>
  <button class="btn" type="submit">보내기</button>
  <p id="inq-status" class="status" role="status" aria-live="polite"></p>
</form>`}
</section>`;
  return layout(ctx, { title: `오류 문의 — ${ctx.site.name}`, description: "앱 사용 중 생긴 문제를 알려 주세요. 제품, 버전, 운영체제와 재현 방법을 남기면 확인해서 고쳐요.", path: "/support", body });
}

export function supportResult(ctx, ok, msg) {
  const body = `<section class="wrap prose"><h1>${ok ? "문의를 받았어요" : "보내지 못했어요"}</h1><p class="status ${ok ? "ok" : "err"}" role="status">${esc(msg)}</p><p><a class="btn ghost" href="/support">돌아가기</a></p></section>`;
  return layout(ctx, { title: `오류 문의 — ${ctx.site.name}`, description: "오류 문의 결과", path: "/support", body, noindex: true });
}

function statsBody(ctx, s) {
  return ctx.catalog.products.map(p => {
    const rows = s.rows.filter(r => r.product === p.slug);
    const byOs = s.byOs.filter(r => r.product === p.slug);
    const total = s.total.find(r => r.product === p.slug)?.count || 0;
    return `<h2>${esc(p.name)} <span class="meta">다운로드 요청 수 총 ${n(total)}회</span></h2>
<div class="stats">${byOs.map(r => `<div class="stat"><strong>${n(r.count)}</strong><span>${OS[r.os] || esc(r.os)}</span></div>`).join("") || `<div class="stat"><strong>0</strong><span>아직 없어요</span></div>`}</div>
${rows.length ? `<div class="scroll"><table class="tbl keep"><thead><tr><th scope="col">버전</th><th scope="col">운영체제</th><th scope="col">파일</th><th scope="col">요청 수</th><th scope="col">마지막</th></tr></thead><tbody>${rows.map(r => `<tr><td>v${esc(r.version)}</td><td>${OS[r.os] || esc(r.os)}</td><td>${esc(r.file)}</td><td>${n(r.count)}</td><td class="meta">${day(r.last_at)}</td></tr>`).join("")}</tbody></table></div>` : ""}`;
  }).join("") + `<p class="meta">로봇·미리 불러오기·잘못된 주소는 세지 않아요. 파일은 GitHub에서 받기 때문에 '다운로드 요청 수'예요. JSON: <a href="/api/stats">/api/stats</a></p>`;
}

export function admin(ctx, { stats, inquiries, reviews, tab }) {
  const open = inquiries.filter(i => i.status === "new").length;
  const tabs = [["inquiries", `오류 문의${open ? ` <span class="badge">${open}</span>` : ""}`], ["stats", "다운로드 통계"], ["reviews", "평점"]];
  const panel = tab === "stats" ? statsBody(ctx, stats)
    : tab === "reviews" ? `<div class="stats">${reviews.map(r => `<div class="stat"><strong>${r.count ? r.avg + "★" : "—"}</strong><span><a href="/products/${r.slug}#reviews">${esc(r.name)} · 리뷰 ${n(r.count)}개</a></span></div>`).join("")}</div>`
    : `<ul class="inqs">${inquiries.map(i => inquiryCard(ctx, i, true)).join("") || `<li class="meta">문의가 없어요.</li>`}</ul>`;
  const body = `<section class="wrap prose wide"><h1>관리</h1>
<nav class="tabs" aria-label="관리 메뉴">${tabs.map(([k, v]) => `<a href="/admin?tab=${k}" aria-current="${k === tab ? "page" : "false"}">${v}</a>`).join("")}</nav>
${panel}</section>`;
  return layout(ctx, { title: "관리", description: "관리자", path: "/admin", body, noindex: true });
}

export function notFound(ctx) {
  return layout(ctx, { title: `페이지가 없어요 — ${ctx.site.name}`, description: "찾는 페이지가 없어요.", path: "/404", noindex: true, body: `<section class="wrap prose"><h1>페이지가 없어요</h1><p class="lead">주소가 바뀌었거나 잘못 적힌 것 같아요.</p><div class="actions"><a class="btn" href="/">홈으로</a><a class="btn ghost" href="/support">오류 문의</a></div></section>` });
}

// 받아온 HTML을 페이지에 넣기 전에 검사해요: 실행될 수 있는 태그는 지우고,
// on으로 시작하는 속성(onerror, onclick 등)과 javascript: 같은 위험한 주소는 없애요.
var BAD_TAGS = "script,iframe,frame,frameset,object,embed,applet,base,link,meta,style,template,noscript,svg,math,form";
var URL_ATTRS = { href: 1, src: 1, action: 1, formaction: 1, xlink_href: 1, poster: 1, srcset: 1, background: 1 };
function sanitize(root) {
  root.querySelectorAll(BAD_TAGS).forEach(function (el) { el.remove(); });
  [root].concat(Array.prototype.slice.call(root.querySelectorAll("*"))).forEach(function (el) {
    Array.prototype.slice.call(el.attributes).forEach(function (attr) {
      var name = attr.name.toLowerCase(), value = attr.value.replace(/[\u0000-\u0020]/g, "").toLowerCase();
      if (name.indexOf("on") === 0 || name === "style" || name === "srcdoc") return el.removeAttribute(attr.name);
      if (URL_ATTRS[name.replace(":", "_")] && !/^(https:|\/(?!\/)|#|\?|$)/.test(value)) el.removeAttribute(attr.name);
    });
  });
  return root;
}

// 사이트 보조 스크립트: 없어도 모든 내용·링크·양식은 동작해요(점진적 향상).
(function () {
  // 1) 방문자 운영체제를 찾아 그 버튼을 강조(다른 운영체제도 그대로 고를 수 있어요)
  var ua = navigator.userAgent || "", plat = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
  var phone = /iPhone|iPad|iPod|Android/i.test(ua) || (/Mac/i.test(plat) && navigator.maxTouchPoints > 1);
  var os = phone ? "phone" : /Win/i.test(plat + ua) ? "windows" : /Mac/i.test(plat) ? "macos" : null;
  document.querySelectorAll("[data-dl]").forEach(function (box) {
    if (!os) return;
    var mine = box.querySelector('[data-os="' + os + '"]');
    if (!mine) return;
    mine.classList.add("mine");
    box.insertBefore(mine, box.firstChild);
    var tag = document.createElement("p"); tag.className = "mine-tag"; tag.textContent = os === "phone" ? "지금 쓰는 휴대폰에 맞는 방법" : "지금 쓰는 컴퓨터에 맞는 파일";
    mine.insertBefore(tag, mine.firstChild);
  });
  // 다운로드 버튼: 설치 명령을 자동으로 복사하고 붙여 넣는 법을 보여 줘요(파일로 받기도 고를 수 있어요).
  var dlg = document.getElementById("quickDlg");
  if (dlg && dlg.showModal) {
    document.querySelectorAll("[data-quick]").forEach(function (a) {
      a.addEventListener("click", function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;   // 새 탭 등은 그대로 파일로
        e.preventDefault();
        var cmd = a.dataset.quick, win = a.dataset.quickApp === "PowerShell";
        if (navigator.clipboard) navigator.clipboard.writeText(cmd).catch(function () {});
        dlg.querySelector("code").textContent = cmd;
        dlg.querySelector("[data-copy]").dataset.copy = cmd;
        dlg.querySelector("[data-mac]").hidden = win;
        dlg.querySelector("[data-win]").hidden = !win;
        dlg.querySelector("[data-file]").href = a.href;
        dlg.showModal();
      });
    });
    dlg.querySelector("[data-close]").addEventListener("click", function () { dlg.close(); });
    dlg.querySelector("[data-file]").addEventListener("click", function () { dlg.close(); });
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
  }
  // 한 줄 설치 명령 복사
  document.querySelectorAll("[data-copy]").forEach(function (b) {
    b.addEventListener("click", function () {
      var done = function () { b.textContent = "복사됨 ✓"; setTimeout(function () { b.textContent = "복사"; }, 1800); };
      if (navigator.clipboard) navigator.clipboard.writeText(b.dataset.copy).then(done, function () {});
      else { var t = document.createElement("textarea"); t.value = b.dataset.copy; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); done(); } catch (e) {} t.remove(); }
    });
  });
  // 2) 단축키 표 탭
  document.querySelectorAll("[data-tabs]").forEach(function (tabs) {
    var show = function (name) {
      tabs.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.tab === name)); });
      document.querySelectorAll("[data-panel]").forEach(function (p) { p.hidden = p.dataset.panel !== name; });
    };
    tabs.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) show(b.dataset.tab); });
    show(os || "macos");
  });
  // 배너는 포커스나 포인터가 안에 있을 때 정지해요.
  var banner = document.querySelector("[data-banner]");
  if (banner && banner.querySelectorAll("[data-slide]").length > 1) {
    var slides = Array.from(banner.querySelectorAll("[data-slide]"));
    var controls = banner.querySelector(".banner-controls");
    var pause = controls.querySelector('[data-banner-action="pause"]');
    var dots = Array.from(controls.querySelectorAll("[data-banner-page]"));
    var motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    var index = 0, paused = motion.matches;
    var show = function (next, animate) {
      slides[index].hidden = true;
      dots[index].removeAttribute("aria-current");
      index = next;
      dots[index].setAttribute("aria-current", "true");
      var slide = slides[index];
      slide.hidden = false;
      if (animate && !motion.matches) slide.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 220, easing: "ease-out" });
    };
    var syncPause = function () { pause.textContent = paused ? "▶" : "Ⅱ"; pause.setAttribute("aria-label", paused ? "재생" : "일시정지"); };
    controls.hidden = false;
    syncPause();
    controls.addEventListener("click", function (event) {
      var action = event.target.dataset.bannerAction;
      if (action === "pause") { paused = !paused; syncPause(); }
      if (event.target.hasAttribute("data-banner-page")) show(Number(event.target.dataset.bannerPage), event.detail > 0);
    });
    motion.addEventListener("change", function () { if (motion.matches) { paused = true; syncPause(); } });
    window.setInterval(function () {
      if (!paused && !document.hidden && !banner.matches(":hover, :focus-within")) show((index + 1) % slides.length, true);
    }, 6000);
  }
  var projectForm = document.querySelector("[data-project-form]");
  if (projectForm) {
    var photo = projectForm.elements.photo;
    var preview = projectForm.querySelector(".project-photo-preview");
    var previewUrl;
    photo.addEventListener("change", function () {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      preview.hidden = !photo.files.length;
      if (!preview.hidden) {
        previewUrl = URL.createObjectURL(photo.files[0]);
        preview.src = previewUrl;
      } else preview.removeAttribute("src");
    });
    projectForm.addEventListener("submit", function () {
      var submit = projectForm.querySelector('button[type="submit"]');
      submit.disabled = true;
      submit.textContent = "저장 중…";
    });
    window.addEventListener("pageshow", function () {
      var submit = projectForm.querySelector('button[type="submit"]');
      submit.disabled = false;
      submit.textContent = projectForm.elements.kind.value === "web" ? "웹 등록" : "앱 등록";
    });
  }
  // 3) 제품 검색
  var q = document.getElementById("q");
  if (q) {
    var projects = document.getElementById("projects");
    var nav = projects.querySelector(".project-nav");
    var pending;
    var filterProjects = function () {
      var query = q.value.trim().toLowerCase(), found = false;
      projects.querySelectorAll("#cards [data-search]").forEach(function (card) {
        card.hidden = !card.dataset.search.includes(query);
        if (!card.hidden) found = true;
      });
      document.getElementById("empty").hidden = found;
    };
    var changeView = async function (url, push) {
      if (pending) pending.abort();
      var request = new AbortController();
      pending = request;
      projects.setAttribute("aria-busy", "true");
      try {
        var response = await fetch(url, { signal: request.signal });
        if (!response.ok) throw new Error("Project view unavailable");
        var page = new DOMParser().parseFromString(await response.text(), "text/html");
        var nextCards = page.querySelector("#projects #cards");
        if (!nextCards) throw new Error("Project list missing");
        sanitize(nextCards);   // 페이지에 넣기 전에 위험한 태그·속성을 걸러요 (DOM XSS 막기)
        if (request.signal.aborted) return;
        projects.querySelector("#cards").replaceWith(nextCards);
        var current = new URL(url, location.href).searchParams.get("view") === "web";
        nav.querySelectorAll("a").forEach(function (link, index) {
          if (index === Number(current)) link.setAttribute("aria-current", "page");
          else link.removeAttribute("aria-current");
        });
        var add = projects.querySelector(".project-add");
        if (add) {
          add.href = "/admin/projects?kind=" + (current ? "web" : "apps");
          add.textContent = current ? "+ 웹 추가" : "+ 앱 추가";
        }
        filterProjects();
        if (push) history.pushState(null, "", url);
      } catch (error) {
        if (!request.signal.aborted) location.assign(url);
      } finally {
        if (pending === request) { pending = null; projects.removeAttribute("aria-busy"); }
      }
    };
    q.addEventListener("input", filterProjects);
    nav.addEventListener("click", function (event) {
      var link = event.target.closest("a");
      if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (pending || !link.hasAttribute("aria-current")) changeView(link.href, link.href !== location.href);
    });
    window.addEventListener("popstate", function () { changeView(location.href, false); });
  }
  // 4) 오류 문의: 화면을 떠나지 않고 결과 표시
  var f = document.getElementById("inq");
  if (f) {
    var osSel = f.querySelector("[name=os]"); if (os && !osSel.value) osSel.value = os;
    var st = document.getElementById("inq-status");
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      f.querySelectorAll("[aria-invalid]").forEach(function (x) { x.removeAttribute("aria-invalid"); });
      var btn = f.querySelector("button[type=submit]"); btn.disabled = true;
      st.className = "status"; st.textContent = "보내는 중…";
      var data = {}; new FormData(f).forEach(function (v, k) { data[k] = v; });
      fetch(f.action, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(data) })
        .then(function (r) { return r.json().catch(function () { return { ok: false, message: "서버 응답을 읽지 못했어요." }; }); })
        .then(function (j) {
          st.className = "status " + (j.ok ? "ok" : "err"); st.textContent = j.message;
          if (j.ok) f.reset(); else if (j.field) { var el = f.querySelector('[name="' + j.field + '"]'); if (el) { el.setAttribute("aria-invalid", "true"); el.focus(); } }
        })
        .catch(function () { st.className = "status err"; st.textContent = "인터넷 연결을 확인하고 다시 보내 주세요. (내용은 그대로 있어요)"; })
        .then(function () { btn.disabled = false; });
    });
  }
})();

// '설치 방법' 버튼: 아래 설치 방법을 펼치고 그쪽으로 내려가요.
document.addEventListener("click", function (e) {
  var a = e.target.closest && e.target.closest("[data-howto]"); if (!a) return;
  var d = document.getElementById("howto"); if (!d) return;
  e.preventDefault(); d.open = true; d.scrollIntoView({ behavior: "smooth", block: "start" });
});

// 사이트 보조 스크립트: 없어도 모든 내용·링크·양식은 동작해요(점진적 향상).
(function () {
  // 1) 방문자 운영체제를 찾아 그 버튼을 강조(다른 운영체제도 그대로 고를 수 있어요)
  var ua = navigator.userAgent || "", plat = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
  var os = /Win/i.test(plat + ua) ? "windows" : /Mac/i.test(plat) && !/iPhone|iPad/.test(ua) ? "macos" : null;
  document.querySelectorAll("[data-dl]").forEach(function (box) {
    if (!os) return;
    var mine = box.querySelector('[data-os="' + os + '"]');
    if (!mine) return;
    mine.classList.add("mine");
    box.insertBefore(mine, box.firstChild);
    var tag = document.createElement("p"); tag.className = "mine-tag"; tag.textContent = "지금 쓰는 컴퓨터에 맞는 파일";
    mine.insertBefore(tag, mine.firstChild);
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
  if (q) q.addEventListener("input", function () {
    var t = q.value.trim().toLowerCase(), n = 0;
    document.querySelectorAll("#cards [data-search]").forEach(function (c) { var hit = !t || c.dataset.search.indexOf(t) >= 0; c.hidden = !hit; if (hit) n++; });
    document.getElementById("empty").hidden = n > 0;
  });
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

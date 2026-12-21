// 타이머 핵심 규칙 — 화면(index.html)과 테스트(Node)가 함께 써요. DOM에 손대지 않는 순수 함수만 둬요.
(function (root) {
  const MAX_SEC = 99 * 3600 + 59 * 60 + 59;   // 99:59:59
  const DEFAULTS = { total: 300, onTop: false, sound: "rattle", tickSound: "figjam", vol: 0.8, loop: false, tick: true, muted: false, bg: "glass", bgAlpha: 1, fg: "auto" };
  const PRESETS = ["glass", "#1d1d1f", "#ffffff", "#ffc943", "#ff8577", "#ffa3e5", "#9747ff", "#5eb5ff", "#66d575"];

  // "7" → 7분, "130" → 1분 30초, "10:30" → 10분 30초, "1:05:00" → 1시간 5분. 못 읽으면 null
  function parseTime(v) {
    v = String(v == null ? "" : v).trim();
    if (!v) return null;
    if (v.includes(":")) {
      const parts = v.split(":");
      if (parts.length > 3 || parts.some(x => !/^\d*$/.test(x))) return null;
      const n = parts.map(x => parseInt(x || "0", 10));
      return parts.length === 3 ? n[0] * 3600 + n[1] * 60 + n[2] : n[0] * 60 + n[1];
    }
    if (!/^\d+$/.test(v)) return null;
    if (v.length <= 2) return parseInt(v, 10) * 60;
    return parseInt(v.slice(0, -2), 10) * 60 + parseInt(v.slice(-2), 10);
  }

  // 전자레인지·구글 타이머처럼 숫자가 오른쪽부터 채워져요: "4"→0:04, "400"→4:00, "13000"→1:30:00
  function digitsToSec(d) {
    d = String(d || "").replace(/\D/g, "").slice(-6);
    if (!d) return null;
    const p = d.padStart(6, "0");
    return (+p.slice(0, 2)) * 3600 + (+p.slice(2, 4)) * 60 + (+p.slice(4, 6));
  }
  function digitsLabel(d) {
    const p = String(d || "").padStart(6, "0").slice(-6), h = +p.slice(0, 2);
    return h ? `${h}:${p.slice(2, 4)}:${p.slice(4, 6)}` : `${p.slice(2, 4)}:${p.slice(4, 6)}`;
  }

  // "#1E90FF", "1e90ff", "#abc" → "#1e90ff" / "#aabbcc". 아니면 null
  function normalizeHex(v) {
    let s = String(v == null ? "" : v).trim().toLowerCase();
    if (s && s[0] !== "#") s = "#" + s;
    if (/^#[0-9a-f]{3}$/.test(s)) s = "#" + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
    return /^#[0-9a-f]{6}$/.test(s) ? s : null;
  }

  // WCAG 대비 계산
  function luminance(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255]
      .map(c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); })
      .reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
  }
  const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  // 순수한 검정·흰색이어야 어떤 배경에서도 둘 중 하나는 대비 4.5:1 이상이 나와요(최저 약 4.58:1).
  const DARK_TEXT = "#000000", LIGHT_TEXT = "#ffffff";
  // 유리 효과(불투명도 alpha<1)일 때 실제로 보이는 색: 뒤에 비치는 어두운 유리(#2a2a2c)와 섞인 색
  const GLASS_BASE = [42, 42, 44];
  function blend(hex, alpha) {
    const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255];
    return "#" + c.map((v, i) => Math.round(v * alpha + GLASS_BASE[i] * (1 - alpha)).toString(16).padStart(2, "0")).join("");
  }
  // HEX ↔ HSV (색 고르기 판에서 써요). h 0~360, s·v 0~1
  function hexToHsv(hex) {
    const n = parseInt(normalizeHex(hex).slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    let h = 0;
    if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
  }
  function hsvToHex(h, s, v) {
    const f = k => { const x = (k + h / 60) % 6; return v - v * s * Math.max(0, Math.min(x, 4 - x, 1)); };
    return "#" + [f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, "0")).join("");
  }
  // 배경색에 맞는 글자색을 골라요. light=true면 어두운 글자. alpha<1이면 유리와 섞인 색으로 계산해요.
  function themeFor(bg, alpha = 1) {
    let hex = normalizeHex(bg);
    if (hex && alpha < 1) hex = blend(hex, Math.max(0, alpha));
    if (!hex) return { light: false, fg: LIGHT_TEXT, ratio: null };
    const light = contrast(hex, DARK_TEXT) >= contrast(hex, LIGHT_TEXT);
    const fg = light ? DARK_TEXT : LIGHT_TEXT;
    return { light, fg, ratio: Math.round(contrast(hex, fg) * 10) / 10 };
  }

  // 저장된 설정(예전 버전 포함)을 지금 형식으로 맞춰요. 원본은 바꾸지 않아요.
  function loadSettings(saved) {
    saved = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
    const S = Object.assign({}, DEFAULTS, saved);
    S.onTop = false;                                        // 켤 때는 항상 고정이 풀린 상태
    if (!saved.v2) { S.sound = "rattle"; S.v2 = true; }
    if (!saved.figmaAudioV1) { S.sound = "figjam"; S.figmaAudioV1 = true; }
    S.vol = Number.isFinite(Number(S.vol)) ? Math.max(0, Math.min(1, Number(S.vol))) : 0.8;
    const total = Math.round(Number(S.total));
    S.total = total >= 1 ? Math.min(total, MAX_SEC) : 300;
    S.bg = S.bg === "glass" ? "glass" : (normalizeHex(S.bg) || "glass");
    for (const k of ["loop", "tick", "muted"]) S[k] = typeof S[k] === "boolean" ? S[k] : DEFAULTS[k];
    const a = Number(S.bgAlpha);
    S.bgAlpha = Number.isFinite(a) ? Math.max(0.3, Math.min(1, Math.round(a * 100) / 100)) : 1;
    S.myColors = Array.isArray(S.myColors) ? [...new Set(S.myColors.map(normalizeHex).filter(Boolean))].slice(0, 20) : [];
    S.hiddenPresets = Array.isArray(S.hiddenPresets) ? S.hiddenPresets.filter(c => c !== "glass" && PRESETS.includes(c)) : [];
    if (!["auto", "white", "black"].includes(S.fg)) S.fg = "auto";
    if (typeof S.sound !== "string") S.sound = "figjam";
    if (typeof S.tickSound !== "string") S.tickSound = "figjam";
    return S;
  }

  // 키 입력 하나를 앱 동작으로 바꿔요. 아무 일도 안 하면 null.
  // st: { isMac, editing, panelOpen, finished, running, focusTag }
  function keyAction(e, st) {
    // 일부 윈도우 입력(원격 데스크톱·화면 키보드·자동 입력 도구)은 e.code를 비워서 보내요. 그럴 땐 e.key로 채워요.
    const k = e.key || "";
    const code = e.code || (k === " " ? "Space" : /^[a-z]$/i.test(k) ? "Key" + k.toUpperCase() : /^[0-9]$/.test(k) ? "Digit" + k : k === "/" || k === "?" ? "Slash" : "");
    if (st.editing) return null;                            // 시간 입력칸은 자기 키 처리를 따로 해요
    const cmd = st.isMac ? e.metaKey : e.ctrlKey;
    if (cmd && !e.altKey && !e.shiftKey) {
      if (e.key === ",") return { action: "settings" };
      if (st.isMac && (e.key === "/" || code === "Slash")) return { action: "help" };
      return null;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return null;   // 그 밖의 조합은 운영체제·다른 기능 몫
    if (!st.isMac && e.key === "F1") return { action: "help" };
    if (e.key === "Escape") return st.panelOpen ? { action: "close" } : st.finished ? { action: "toggle" } : null;
    const tag = st.focusTag || "";
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(tag)) return null; // 글자를 치는 중에는 가로채지 않아요
    if (tag === "BUTTON" && (code === "Space" || e.key === "Enter")) return null; // 버튼 자체 동작
    const repeatable = /^Arrow(Up|Down)$/.test(e.key) || /^[-+=_]$/.test(e.key);
    if (e.repeat && !repeatable) return null;               // 길게 눌러도 시작·정지가 오가지 않게
    switch (code) {
      case "Space": case "KeyS": return { action: "toggle" };
      case "KeyR": return { action: "reset" };
      case "KeyM": return { action: "compact" };
      case "KeyP": return { action: "pin" };
    }
    if (e.key === "?" || (code === "Slash" && e.shiftKey)) return { action: "help" };
    if (e.key === "ArrowLeft") return { action: "unitBigger" };
    if (e.key === "ArrowRight") return { action: "unitSmaller" };
    if (e.key === "ArrowUp" || e.key === "+" || e.key === "=" || code === "NumpadAdd") return { action: "plus" };
    if (e.key === "ArrowDown" || e.key === "-" || e.key === "_" || code === "NumpadSubtract") return { action: "minus" };
    const d = /^(Digit|Numpad)([0-9])$/.exec(code);
    const digit = d ? d[2] : /^[0-9]$/.test(e.key) ? e.key : null;
    if (digit !== null && !st.running && !st.finished) return { action: "edit", digit };
    return null;
  }

  const api = { MAX_SEC, DEFAULTS, PRESETS, parseTime, digitsToSec, digitsLabel, normalizeHex, themeFor, hexToHsv, hsvToHex, blend, contrast, loadSettings, keyAction };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TimerCore = api;
})(typeof window !== "undefined" ? window : this);

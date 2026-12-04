// 타이머 핵심 규칙·단축키·설정 호환 테스트 — `node --test tests/`
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Core = require("../app/Resources/core.js");
const Keys = require("../app/Resources/shortcuts.js");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

test("시간 입력 해석", () => {
  const cases = { "7": 420, "130": 90, "10:30": 630, "1:05:00": 3900, ":45": 45, "0": 0, " 5 ": 300, "99:99": 6039 };
  for (const [v, sec] of Object.entries(cases)) assert.equal(Core.parseTime(v), sec, v);
  for (const v of ["", "abc", "1:2:3:4", "1a", "-5", "1.5", null, undefined]) assert.equal(Core.parseTime(v), null, String(v));
});

test("HEX 색 검사", () => {
  assert.equal(Core.normalizeHex("#1E90FF"), "#1e90ff");
  assert.equal(Core.normalizeHex("1e90ff"), "#1e90ff");
  assert.equal(Core.normalizeHex("#abc"), "#aabbcc");
  assert.equal(Core.normalizeHex("  #FFF  "), "#ffffff");
  for (const v of ["", "#12345", "#1234567", "#ggg000", "red", "rgb(0,0,0)", null]) assert.equal(Core.normalizeHex(v), null, String(v));
});

test("어떤 배경색에서도 글자 대비가 충분해요", () => {
  for (const c of Core.PRESETS.filter(c => c !== "glass")) assert.ok(Core.themeFor(c).ratio >= 4.5, c);
  // 0~255를 고르게 훑어 최악의 경우도 확인(글자색을 둘 중 대비 큰 쪽으로 고르면 최소 4.5:1 이상)
  let worst = 99;
  for (let r = 0; r < 256; r += 17) for (let g = 0; g < 256; g += 17) for (let b = 0; b < 256; b += 17) {
    const hex = "#" + [r, g, b].map(n => n.toString(16).padStart(2, "0")).join("");
    worst = Math.min(worst, Core.themeFor(hex).ratio);
  }
  assert.ok(worst >= 4.5, "최저 대비 " + worst);
  assert.equal(Core.themeFor("#ffffff").light, true);
  assert.equal(Core.themeFor("#1d1d1f").light, false);
  assert.equal(Core.themeFor("glass").light, false);
});

test("예전 버전 설정을 그대로 읽어요", () => {
  // 1.1 무렵: 압정 켬, 끝 소리 파일, 대문자 색
  const v11 = Core.loadSettings({ total: "90", onTop: true, sound: "file", bg: "#FF8577", vol: 2 });
  assert.equal(v11.total, 90); assert.equal(v11.onTop, false); assert.equal(v11.bg, "#ff8577"); assert.equal(v11.vol, 1);
  // 1.3~1.8: 지금 형식 그대로
  const v18 = { total: 754, onTop: false, sound: "bell", tickSound: "wood", vol: 0.37, loop: true, tick: false, muted: true, bg: "#123456", v2: true, figmaAudioV1: true };
  const s = Core.loadSettings(v18);
  for (const k of Object.keys(v18)) assert.deepEqual(s[k], v18[k], k);
  // 고장 난 값
  const bad = Core.loadSettings({ total: -5, bg: "javascript:alert(1)", vol: "x", tick: "yes", sound: 3 });
  assert.equal(bad.total, 300); assert.equal(bad.bg, "glass"); assert.equal(bad.vol, 0.8); assert.equal(bad.tick, true); assert.equal(bad.sound, "figjam");
  assert.equal(Core.loadSettings(null).total, 300);
  assert.equal(Core.loadSettings([1, 2]).bg, "glass");
  assert.equal(Core.loadSettings({ total: 10 ** 9 }).total, Core.MAX_SEC);
  // 원본은 바꾸지 않아요
  const orig = { total: 60 }; Core.loadSettings(orig); assert.deepEqual(orig, { total: 60 });
});

const key = (o, st = {}) => Core.keyAction(
  Object.assign({ key: "", code: "", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false }, o),
  Object.assign({ isMac: true, editing: false, panelOpen: false, finished: false, running: false, focusTag: "" }, st));

test("창 안 키 → 동작", () => {
  assert.equal(key({ key: " ", code: "Space" }).action, "toggle");
  assert.equal(key({ key: "s", code: "KeyS" }).action, "toggle");
  assert.equal(key({ key: "ㄴ", code: "KeyS" }).action, "toggle", "한글 입력기 상태에서도");
  assert.equal(key({ key: "ㄱ", code: "KeyR" }).action, "reset");
  assert.equal(key({ key: "m", code: "KeyM" }).action, "compact");
  assert.equal(key({ key: "p", code: "KeyP" }).action, "pin");
  assert.equal(key({ key: "?", code: "Slash", shiftKey: true }).action, "help");
  assert.equal(key({ key: "ArrowUp" }).action, "plus");
  assert.equal(key({ key: "+", code: "NumpadAdd" }).action, "plus");
  assert.equal(key({ key: "-", code: "Minus" }).action, "minus");
  assert.equal(key({ key: "ArrowLeft" }).action, "unitBigger");
  assert.equal(key({ key: "ArrowRight" }).action, "unitSmaller");
  assert.deepEqual(key({ key: "7", code: "Digit7" }), { action: "edit", digit: "7" });
  assert.deepEqual(key({ key: "3", code: "Numpad3" }), { action: "edit", digit: "3" });
});

test("글자 입력과 시스템 단축키는 가로채지 않아요", () => {
  for (const tag of ["INPUT", "SELECT", "TEXTAREA"]) {
    assert.equal(key({ key: "s", code: "KeyS" }, { focusTag: tag }), null, tag);
    assert.equal(key({ key: "1", code: "Digit1" }, { focusTag: tag }), null, tag);
    assert.equal(key({ key: " ", code: "Space" }, { focusTag: tag }), null, tag);
  }
  assert.equal(key({ key: " ", code: "Space" }, { focusTag: "BUTTON" }), null, "버튼의 스페이스는 버튼 몫");
  assert.equal(key({ key: "Enter" }, { focusTag: "BUTTON" }), null);
  assert.equal(key({ key: "s", code: "KeyS" }, { focusTag: "BUTTON" }).action, "toggle", "버튼에 포커스가 있어도 글자 키는 동작");
  assert.equal(key({ key: "s", code: "KeyS" }, { editing: true }), null, "시간 입력 중");
  assert.equal(key({ key: "q", metaKey: true }), null, "⌘Q는 시스템");
  assert.equal(key({ key: "c", metaKey: true }), null, "⌘C 복사");
  assert.equal(key({ key: "s", code: "KeyS", altKey: true }), null, "⌥S는 특수문자 입력");
  assert.equal(key({ key: "s", code: "KeyS", ctrlKey: true }, { isMac: false }), null, "Ctrl+S");
  assert.equal(key({ key: " ", code: "Space", repeat: true }), null, "길게 눌러도 반복 안 함");
  assert.equal(key({ key: "ArrowUp", repeat: true }).action, "plus", "↑는 길게 누르면 반복");
  assert.equal(key({ key: "7", code: "Digit7" }, { running: true }), null, "도는 중 숫자는 무시");
});

test("메뉴·창 상태별 키", () => {
  assert.equal(key({ key: ",", metaKey: true }).action, "settings");
  assert.equal(key({ key: ",", ctrlKey: true }, { isMac: false }).action, "settings");
  assert.equal(key({ key: ",", ctrlKey: true }), null, "맥에서 ⌃,는 아님");
  assert.equal(key({ key: "/", code: "Slash", metaKey: true }).action, "help");
  assert.equal(key({ key: "F1" }, { isMac: false }).action, "help");
  assert.equal(key({ key: "F1" }), null, "맥 F1은 밝기 키");
  assert.equal(key({ key: "Escape" }, { panelOpen: true }).action, "close");
  assert.equal(key({ key: "Escape" }, { finished: true }).action, "toggle");
  assert.equal(key({ key: "Escape" }), null);
  assert.equal(key({ key: "s", code: "KeyS" }, { panelOpen: true }).action, "toggle", "설정이 열려 있어도 시작 가능");
});

test("단축키 정의: 겹침·예약 키 없음", () => {
  for (const os of ["mac", "win"]) {
    const rows = Keys.rows(os);
    const globals = rows.map(r => r.global).filter(Boolean);
    assert.equal(new Set(globals).size, globals.length, os + " 전역 키 중복");
    for (const g of globals) assert.ok(!Keys.RESERVED[os].includes(g), `${os} 예약 키 ${g}`);
    for (const g of globals) assert.match(g, os === "mac" ? /^⌃⌥/ : /^Ctrl\+Alt\+/, g);
    const win = rows.filter(r => r.scope === "window").flatMap(r => r.window.split(" · ")).filter(Boolean);
    assert.equal(new Set(win).size, win.length, os + " 창 키 중복: " + win);
  }
  assert.equal(Keys.GLOBAL_KEYS.unitBigger.win, "Control+Alt+Left");
  assert.equal(Keys.GLOBAL_KEYS.unitSmaller.win, "Control+Alt+Right");
  assert.equal(Keys.GLOBAL_KEYS.unit.win, undefined);
  assert.deepEqual(Keys.keycaps("Ctrl+Alt+="), ["Ctrl", "Alt", "="]);
  const ids = Object.values(Keys.GLOBAL_KEYS).map(k => k.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const k of Object.values(Keys.GLOBAL_KEYS).filter(k => k.win)) {
    assert.match(k.win, /^Control\+Alt\+(?:[A-Z=-]|Left|Right)$/);
  }
});

test("맥·윈도우 앱이 같은 전역 키를 등록해요", () => {
  const swift = read("src/main.swift");
  const table = /let hotkeyTable[^=]*=\s*\[([^\n]*)\]/.exec(swift)[1];
  const pairs = [...table.matchAll(/\((\d+), kVK_(?:ANSI_)?(\w+)\)/g)].map(m => [Number(m[1]), m[2]]);
  const name = { S: "S", R: "R", M: "M", P: "P", U: "U", Up: "UpArrow", Down: "DownArrow", Left: "LeftArrow", Right: "RightArrow" };
  for (const k of Object.values(Keys.GLOBAL_KEYS)) assert.ok(pairs.some(([id, c]) => id === k.id && c === name[k.mac]), "맥에 없음: " + k.mac);
  assert.equal(pairs.length, Object.keys(Keys.GLOBAL_KEYS).length);
  assert.match(swift, /UInt32\(controlKey \| optionKey\), EventHotKeyID/, "맥 전역 키는 ⌃⌥");
  assert.doesNotMatch(swift, /RegisterEventHotKey\([^)]*, 0, EventHotKeyID/, "보조키 없는 전역 키 금지");
  assert.match(swift, /systemTakenKeys\(\)/, "맥에 이미 등록된 시스템 단축키는 건너뛰어요");
  const js = read("windows/main.js");
  assert.match(js, /GLOBAL_KEYS/); assert.match(js, /globalShortcut\.register\(k\.win/);
});

test("다른 앱 창 뒤에 있어도 끌면 앞으로 와요", () => {
  const swift = read("src/main.swift");
  assert.match(swift, /orderFrontRegardless\(\)[^\n]*\n\s*window\?\.performDrag/, "끌기 전에 맨 앞으로");
  assert.match(swift, /app\.activate[\s\S]{0,400}w is MainPanel && w\.isVisible \{ w\.orderFrontRegardless\(\) \}/, "키보드를 돌려줘도 창은 위에");
});

test("모든 단축키 동작이 화면 코드에 연결돼 있어요", () => {
  const html = read("app/Resources/index.html");
  const handled = ["toggle", "reset", "plus", "minus", "compact", "pin", "unitMin", "unitSec", "unit", "unitBigger", "unitSmaller", "edit", "settings", "help"];
  for (const a of handled) assert.match(html, new RegExp(`case "${a}":`), a);
  const known = new Set([...handled, "escape", "editApply", "editCancel", "reopen", "quit"]);
  for (const s of Keys.SHORTCUTS) assert.ok(known.has(s.action), "처리 안 된 동작 " + s.action);
});

test("HSV ↔ HEX 왕복과 유리 투명도 범위", () => {
  const Core = require("../app/Resources/core.js");
  for (const h of ["#1E90FF", "#000000", "#FFFFFF", "#7A3B10"]) {
    const { h: H, s, v } = Core.hexToHsv(h);
    assert.equal(Core.hsvToHex(H, s, v).toUpperCase(), h);
  }
  assert.ok(Core.themeFor("#ffffff", 0.4).ratio > 0);
});

test("내가 추가한 색 목록은 올바른 색만, 중복 없이 남겨요", () => {
  const Core = require("../app/Resources/core.js");
  assert.deepEqual(Core.loadSettings({ myColors: ["#ABCDEF", "nope", "#abcdef", "#123456"] }).myColors.map(c => c.toLowerCase()), ["#abcdef", "#123456"]);
  assert.deepEqual(Core.loadSettings({}).myColors, []);
});

test("지운 기본 색 목록: 유리와 없는 색은 빼요", () => {
  const Core = require("../app/Resources/core.js");
  assert.deepEqual(Core.loadSettings({ hiddenPresets: ["glass", "#ffffff", "#123456"] }).hiddenPresets, ["#ffffff"]);
});

test("시간 입력은 오른쪽부터 채워져요", () => {
  const Core = require("../app/Resources/core.js");
  const c = { "4": 4, "40": 40, "400": 240, "1500": 900, "130": 90, "13000": 5400, "": null };
  for (const [d, s] of Object.entries(c)) assert.equal(Core.digitsToSec(d), s, d);
  assert.equal(Core.digitsLabel("400"), "04:00");
  assert.equal(Core.digitsLabel("13000"), "1:30:00");
});

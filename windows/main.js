// 타이머 — 윈도우판
// 화면은 맥판과 같은 index.html을 쓰고, 맥에서 Swift가 하던 일(창 고정·작게 보기·알람·포커스)을 여기서 해요.
const { app, net, shell, BrowserWindow, ipcMain, screen, powerSaveBlocker, Tray, Menu, nativeImage, globalShortcut } = require("electron");
const path = require("path"), fs = require("fs");

const WEB = path.join(__dirname, "web");
const NORMAL = { width: 480, height: 352, minWidth: 360, minHeight: 300 };
const MINI = { width: 280, height: 120 };

// 자동 점검 모드: Timer.exe --smoke-test[=write|read] [--smoke-dir=폴더]
// 화면을 띄워 핵심 동작을 확인하고 결과(JSON)를 출력한 뒤 끝나요. 사용자 설정·단축키는 건드리지 않아요.
const t0 = Date.now();
const argOf = n => { const a = process.argv.find(x => x.startsWith(n)); return a ? (a.includes("=") ? a.slice(a.indexOf("=") + 1) : "check") : null; };
const smokeMode = argOf("--smoke-test");
const smokeDir = argOf("--smoke-dir");
if (smokeMode) app.setPath("userData", smokeDir && smokeDir !== "check" ? smokeDir : path.join(app.getPath("temp"), "timer-smoke-" + process.pid));

// 두 번 켜면 먼저 켠 타이머를 보여 주고 이번 것은 바로 끝나요.
const gotLock = smokeMode ? true : app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); process.exit(0); }

// 어디서나 쓰는 단축키(Ctrl+Alt+…): shortcuts.js의 GLOBAL_KEYS를 그대로 써요.
let hotkeyFailed = [];
function registerHotkeys() {
  let keys;
  try { keys = require(path.join(WEB, "shortcuts.js")).GLOBAL_KEYS; } catch (e) { return; }
  hotkeyFailed = [];
  for (const k of Object.values(keys)) {
    if (!k.win) continue;
    const fire = () => js(`window.__hotKey && window.__hotKey(${k.id})`);
    const ok = globalShortcut.register(k.win, fire);
    if (!ok) hotkeyFailed.push(k.id);   // 다른 앱이 이미 쓰는 조합
    for (const a of k.also || []) { try { globalShortcut.register(a, fire); } catch (e) {} }   // 보조 키(⇧·숫자 패드)
  }
}

// ── 창 위치 기억 ──
const statePath = () => path.join(app.getPath("userData"), "window.json");
const loadState = () => { try { return JSON.parse(fs.readFileSync(statePath(), "utf8")); } catch (e) { return {}; } };
const saveState = s => { try { fs.writeFileSync(statePath(), JSON.stringify({ ...loadState(), ...s })); } catch (e) {} };

let win = null, tray = null, creditsWin = null;
let onTop = false, normalBounds = null, sheetBounds = null;
let alarm = null, ticks = [], blocker = null;
let wantsKey = false;

// 화면 배율(125%·150%)에서는 창 크기를 읽을 때마다 1픽셀 크게 나올 수 있어요. 읽은 값을 다시 쓰면 창이 점점 커져서,
// 우리가 정한 크기(want)와 거의 같으면 정한 크기를 써요. 사용자가 직접 바꾼 크기는 그대로 따라가요.
let want = null;
const setBounds = b => { want = [b.width, b.height]; win.setBounds(b); };
function bounds() {
  const b = win.getBounds();
  if (want && Math.abs(b.width - want[0]) <= 1 && Math.abs(b.height - want[1]) <= 1) { b.width = want[0]; b.height = want[1]; }
  return b;
}

function visibleOn(b) { return screen.getAllDisplays().some(d => { const a = d.workArea; return b.x < a.x + a.width - 40 && b.x + b.width > a.x + 40 && b.y < a.y + a.height - 40 && b.y + b.height > a.y + 40; }); }

function createWindow() {
  const saved = loadState().bounds;
  const first = { ...NORMAL, ...(saved && saved.width >= NORMAL.minWidth && saved.height >= NORMAL.minHeight && visibleOn(saved) ? saved : {}) };
  want = [first.width, first.height];
  win = new BrowserWindow({
    ...first,
    frame: false,
    resizable: true,
    backgroundColor: "#2c2c2e",
    title: "타이머",
    icon: path.join(__dirname, "icon.png"),
    show: false,
    // 윈도우에서는 보통 창처럼 포커스를 받아요: 그래야 클릭·키보드(스페이스·화살표·숫자)가 모두 바로 먹어요.
    // (다른 앱에서 쓸 때는 전역 단축키가 그대로 동작해요)
    focusable: true,
    webPreferences: { preload: path.join(__dirname, "preload.js"), backgroundThrottling: false },
  });
  win.loadFile(path.join(WEB, "index.html"));
  win.once("ready-to-show", () => { if (!smokeMode) win.showInactive(); });
  win.webContents.on("did-finish-load", () => {
    js(`window.__hotkeyStatus && window.__hotkeyStatus({failed:${JSON.stringify(hotkeyFailed)}})`);
    if (!smokeMode) return;
    win.webContents.executeJavaScript(`window.__smoke(${JSON.stringify(smokeMode)})`).then(json => {
      const out = JSON.parse(json);
      out.readyMs = Date.now() - t0; out.path = process.execPath; out.platform = process.platform + "-" + process.arch;
      process.stdout.write(JSON.stringify(out) + "\n");
      // 윈도우의 GUI 프로그램은 표준 출력이 안 보일 때가 있어서 파일로도 남겨요.
      try { fs.writeFileSync(path.join(app.getPath("userData"), "smoke-result.json"), JSON.stringify(out)); } catch {}
      app.exit(out.ok ? 0 : 1);
    }).catch(e => { process.stdout.write(JSON.stringify({ ok: false, error: String(e) }) + "\n"); app.exit(1); });
  });
  win.on("moved", () => { if (!normalBounds && !sheetBounds) saveState({ bounds: bounds() }); else if (normalBounds) saveState({ miniPos: win.getPosition() }); });
  win.on("resized", () => { want = win.getSize(); if (!normalBounds && !sheetBounds) saveState({ bounds: bounds() }); });
  win.on("closed", () => { win = null; });
  // 오른쪽 클릭 메뉴(새로고침 등)는 화면에서 이미 막아요. 새 창 열기는 크레딧 미리보기 말고는 막아요.
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
}

function js(code) { if (win && !win.isDestroyed()) win.webContents.executeJavaScript(code).catch(() => {}); }

// ── 항상 위에 고정: PPT 전체 화면(슬라이드 쇼) 위에도 떠 있게 ──
function applyTop() {
  if (!win) return;
  win.setAlwaysOnTop(onTop, onTop ? "screen-saver" : "normal");
}

// ── 작게 보기 ──
function setCompact(on) {
  if (!win) return;
  if (on) {
    if (normalBounds) return;
    normalBounds = bounds();
    win.setMinimumSize(240, 110);
    win.setResizable(false);
    const wa = screen.getDisplayMatching(normalBounds).workArea;
    let pos = loadState().miniPos;
    const b = pos ? { x: pos[0], y: pos[1], ...MINI } : null;
    if (!b || !visibleOn(b)) pos = [wa.x + wa.width - MINI.width - 20, wa.y + 20];
    setBounds({ x: pos[0], y: pos[1], ...MINI });
  } else {
    if (!normalBounds) return;
    saveState({ miniPos: win.getPosition() });
    const nb = normalBounds; normalBounds = null;
    win.setResizable(true);
    win.setMinimumSize(NORMAL.minWidth, NORMAL.minHeight);
    setBounds(nb);
  }
  applyTop();
}

// ── 설정이 다 보이게 창을 아래로만 늘렸다가, 닫으면 원래대로 ──
function fitHeight(h) {
  if (!win || normalBounds) return;
  if (h) {
    const [cw, ch] = win.getContentSize();
    if (h <= ch) return;
    const b = bounds(), wa = screen.getDisplayMatching(b).workArea;
    const extra = Math.max(0, Math.min(h - ch, wa.y + wa.height - (b.y + b.height)));
    if (!extra) return;
    if (!sheetBounds) sheetBounds = b;
    setBounds({ ...b, height: b.height + Math.round(extra) });
  } else if (sheetBounds) {
    const sb = sheetBounds; sheetBounds = null;
    setBounds(sb);
  }
}

// ── 정확한 알람: 창이 가려져 있어도 정해진 시각에 화면을 깨워요 ──
function scheduleAlarm(at, tickTimes) {
  clearTimeout(alarm); alarm = null;
  ticks.forEach(clearTimeout); ticks = [];
  if (at == null) return;
  alarm = setTimeout(() => js("window.__nativeAlarm && window.__nativeAlarm()"), Math.max(0, at - Date.now()));
  ticks = (tickTimes || []).map(t => setTimeout(() => js("window.__nativeTick && window.__nativeTick()"), Math.max(0, t + 20 - Date.now())));
}

// ── 키보드가 필요할 때(시간 직접 입력)만 포커스를 받아요 ──
function needKey() { if (!win) return; wantsKey = true; win.focus(); }
function releaseKey() { wantsKey = false; }

// ── 창 끌기: 윈도우는 CSS 끌기 영역(app-region)이 그 위의 클릭·마우스 올리기를 막아서,
//    빈 곳을 누르면 여기서 마우스를 따라 창을 직접 옮겨요. 손을 떼면(endDrag) 멈춰요.
let drag = null;
function startDrag() {
  if (!win || drag) return;
  const c = screen.getCursorScreenPoint(), { x, y, width: w, height: h } = bounds();
  drag = { dx: c.x - x, dy: c.y - y, w, h, timer: setInterval(() => {
    if (!win || win.isDestroyed() || Date.now() > drag.until) return endDrag();
    const p = screen.getCursorScreenPoint();
    setBounds({ x: p.x - drag.dx, y: p.y - drag.dy, width: drag.w, height: drag.h });
  }, 8), until: Date.now() + 60000 };
}
function endDrag() {
  if (!drag) return;
  clearInterval(drag.timer); drag = null;
  if (win && !win.isDestroyed()) win.emit("moved");
}

// ── 엔딩 크레딧: 화면 전체 ──
function showCredits(vol) {
  if (creditsWin) return;
  const d = win ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay();
  creditsWin = new BrowserWindow({
    ...d.bounds, frame: false, backgroundColor: "#000000", show: false, skipTaskbar: true,
    alwaysOnTop: true, fullscreen: true, resizable: false,
    webPreferences: { preload: path.join(__dirname, "credits-preload.js"), backgroundThrottling: false },
  });
  creditsWin.setAlwaysOnTop(true, "screen-saver");
  creditsWin.loadFile(path.join(WEB, "credits.html"), { query: { vol: String(vol), ver: app.getVersion() } });
  creditsWin.once("ready-to-show", () => { creditsWin.show(); creditsWin.focus(); });
  creditsWin.on("closed", () => { creditsWin = null; });
}

// ── 화면에서 오는 말 처리 (맥판 Bridge와 같은 이름) ──
ipcMain.on("tm", (_e, b) => {
  if (!b || !win) return;
  switch (b.type) {
    case "onTop": onTop = !!b.on; applyTop(); break;
    case "compact": setCompact(!!b.on); break;
    case "fitHeight": fitHeight(b.h); break;
    case "alarm": scheduleAlarm(b.at, b.ticks); break;
    case "needKey": needKey(); break;
    case "releaseKey": releaseKey(); break;
    case "startDrag": startDrag(); break;
    case "endDrag": endDrag(); break;
    case "busy":
      if (b.on && blocker == null) blocker = powerSaveBlocker.start("prevent-app-suspension");
      else if (!b.on && blocker != null) { powerSaveBlocker.stop(blocker); blocker = null; }
      break;
    case "badge":   // 맥의 Dock 숫자 대신: 알림 영역 아이콘에 남은 시간을 보여 줘요
      if (tray) tray.setToolTip(b.text ? `타이머 · ${b.text}` : "타이머");
      win.setTitle(b.text ? `${b.text} · 타이머` : "타이머");
      break;
    case "finish":
      if (win.isMinimized()) win.restore();
      if (!win.isVisible()) win.showInactive();
      win.flashFrame(true);
      break;
    case "update": autoUpdate(); break;
    case "credits": showCredits(b.vol ?? 0.6); break;
    // play / volume / stopSound: 맥 기본 소리 전용이라 윈도우에서는 쓰지 않아요 (목록에서도 숨겨요)
  }
});
ipcMain.on("version", e => { e.returnValue = app.getVersion(); });
ipcMain.on("win", (_e, what) => {
  if (!win) return;
  if (what === "close") app.quit();
  else if (what === "minimize") win.minimize();
});
ipcMain.on("credits-close", () => { if (creditsWin) creditsWin.close(); });

// ── 알림 영역(시계 옆) 아이콘: 창 보이기 · 종료 ──
function createTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, "icon.png")).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip("타이머");
  const show = () => { if (!win) return; if (win.isMinimized()) win.restore(); win.showInactive(); };
  tray.on("click", show);
  const act = a => () => js(`window.__menu && window.__menu(${JSON.stringify(a)})`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "타이머 보기", click: show },
    { type: "separator" },
    { label: "시작 / 일시정지\tCtrl+Alt+S", click: act("toggle") },
    { label: "초기화\tCtrl+Alt+R", click: act("reset") },
    { label: "작게 보기\tCtrl+Alt+M", click: act("compact") },
    { label: "항상 위에 고정\tCtrl+Alt+P", click: act("pin") },
    { label: "단축키 도움말", click: () => { show(); act("help")(); } },
    { type: "separator" },
    { label: "종료", click: () => app.quit() },
  ]));
}

app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.showInactive(); } });
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  if (smokeMode) { setTimeout(() => { process.stdout.write('{"ok":false,"error":"timeout"}\n'); app.exit(2); }, 30000); }
  else registerHotkeys();
  createWindow();
  if (!smokeMode) { createTray(); cleanUpdates(); }
});
app.on("will-quit", () => globalShortcut.unregisterAll());
app.on("before-quit", () => {
  if (win && normalBounds) saveState({ bounds: normalBounds });
  else if (win && sheetBounds) saveState({ bounds: sheetBounds });
});
app.on("window-all-closed", () => app.quit());

// 업데이트: 새 설치 파일을 받아 조용히(/S) 설치하고, 설치 프로그램이 새 버전을 다시 켜요(--force-run). 사용자는 버튼만 누르면 돼요.
let updating = false;
async function autoUpdate() {
  if (updating) return;
  updating = true;
  const name = process.arch === "arm64" ? "Timer-Setup-arm64.exe" : "Timer-Setup.exe";
  const say = (t, busy) => js(`window.__updateState && window.__updateState(${JSON.stringify(t)}, ${busy})`);
  try {
    say("새 버전을 받는 중…", true);
    const res = await net.fetch(`https://github.com/kimkh0118/timer/releases/latest/download/${name}`);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const file = path.join(app.getPath("temp"), `Timer-Update-${Date.now()}.exe`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    say("설치하고 다시 켜는 중…", true);
    // 설치 프로그램이 실제로 켜진 것을 확인한 뒤에만 앱을 꺼요. 못 켜면 아래 안내로 넘어가요.
    await new Promise((ok, no) => {
      const p = require("child_process").spawn(file, ["--updated", "/S", "--force-run"], { detached: true, stdio: "ignore" });
      p.once("spawn", ok); p.once("error", no); p.unref();
    });
    setTimeout(() => app.quit(), 300);
  } catch (e) {
    updating = false;
    say("자동 업데이트에 실패해서 설치 파일을 열어요", false);
    shell.openExternal(`https://github.com/kimkh0118/timer/releases/latest/download/${name}`);
  }
}
// 지난 업데이트 때 받은 설치 파일(약 75MB)은 다음에 켤 때 지워요.
function cleanUpdates() {
  const dir = app.getPath("temp");
  try { for (const f of fs.readdirSync(dir)) if (/^Timer-Update-\d+\.exe$/.test(f)) fs.rm(path.join(dir, f), { force: true }, () => {}); } catch (e) {}
}

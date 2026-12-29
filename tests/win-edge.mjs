#!/usr/bin/env node
// 윈도우판 "까다로운 상황" 점검: 실제로 설치한 앱을 진짜 마우스·키보드로 써 봐요 (windows-edge.yml에서 실행).
//   node tests/win-edge.mjs <새 설치 파일> <이전 버전 설치 파일> <결과 폴더>
// 실패해도 멈추지 않고 끝까지 돌아서, 무엇이 되고 안 되는지 모두 적어요.
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const [setup, oldSetup, outDir = "edge"] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const PS = fileURLToPath(new URL("./win-input.ps1", import.meta.url));
const EXE = path.join(process.env.LOCALAPPDATA, "Programs", "Timer", "Timer.exe");
const LNK = path.join(process.env.USERPROFILE, "Desktop", "타이머.lnk");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const input = (...a) => (spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", PS, ...a.map(String)], { encoding: "utf8" }).stdout || "").trim();
const ps = c => (spawnSync("powershell", ["-NoProfile", "-Command", c], { encoding: "utf8" }).stdout || "").trim();
const VK = { space: 32, enter: 13, esc: 27, up: 38, down: 40, f4: 115, s: 83, r: 82, m: 77, p: 80 };
const key = async k => { input("key", VK[k] ?? k); await sleep(200); };
const digits = async t => { for (const c of t) await key(c.charCodeAt(0)); };
const version = () => ps(`(Get-Item '${EXE}').VersionInfo.ProductVersion`);
const mains = () => +ps(`@(Get-Process Timer -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0).Count`);
const killAll = async () => { ps("Stop-Process -Name Timer -Force -ErrorAction SilentlyContinue"); await sleep(1200); };

// ── 앱 연결 ──
let ws = null, id = 0; const waits = new Map(), errors = [];
async function launch(...extra) {
  spawn(EXE, ["--remote-debugging-port=9333", ...extra], { stdio: "ignore", detached: true }).unref();
  await attach(/index\.html/); await sleep(1800);
}
async function attach(re) {
  try { ws?.close(); } catch {}
  for (let i = 0; i < 50; i++) {
    try {
      const page = (await (await fetch("http://127.0.0.1:9333/json")).json()).find(p => p.type === "page" && re.test(p.url));
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
        ws.onmessage = m => {
          const d = JSON.parse(m.data);
          if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
          if (waits.has(d.id)) { waits.get(d.id)(d); waits.delete(d.id); }
        };
        await cdp("Runtime.enable");
        return;
      }
    } catch {}
    await sleep(400);
  }
  throw new Error("앱 화면에 연결하지 못했어요");
}
const cdp = (method, params = {}) => new Promise((ok, no) => {
  const n = ++id, t = setTimeout(() => { waits.delete(n); no(new Error("앱이 응답하지 않아요")); }, 8000);
  waits.set(n, d => { clearTimeout(t); ok(d); }); ws.send(JSON.stringify({ id: n, method, params }));
});
const ev = async expression => {
  const r = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || "eval 오류");
  return r.result?.result?.value;
};
const at = async sel => {
  const r = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const b = e.getBoundingClientRect(); if (!b.width) return null;
    return [Math.round((screenX + b.left + b.width / 2) * devicePixelRatio), Math.round((screenY + b.top + b.height / 2) * devicePixelRatio)]; })()`);
  if (!r) throw new Error(`${sel} 가 화면에 없어요`);
  return r;
};
const click = async sel => { const [x, y] = await at(sel); input("click", x, y); await sleep(350); };
const empty = () => ev(`(() => { const I = "button, input, select, label, summary, a, .u, .sheet, .time, .winbtns";
  for (let y = innerHeight - 14; y > 12; y -= 6) for (let x = 24; x < innerWidth - 24; x += 10) { const e = document.elementFromPoint(x, y); if (e && !e.closest(I)) return [Math.round((screenX + x) * devicePixelRatio), Math.round((screenY + y) * devicePixelRatio)]; } return null; })()`);
const box = () => ev(`[screenX, screenY, outerWidth, outerHeight]`);
const label = () => ev(`document.querySelector("#play").textContent`);
const total = () => ev(`S.total`);
const setTime = async d => { await click("#reset"); const [x, y] = await at("#tm"); input("dbl", x, y); await sleep(300); await digits(d); await key("enter"); };
const until = async (expr, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return Date.now(); await sleep(50); } return 0; };

// ── 기록 ──
const t0 = +(process.env.REC_START || Date.now());
const results = []; let n = 0;
async function check(group, name, fn) {
  const at0 = (Date.now() - t0) / 1000; let ok = false, info = "";
  console.log(`· ${name}`);
  try { const r = await fn(); ok = r === true || !!r?.ok; info = String(r?.info ?? ""); } catch (e) { info = String(e.message || e).split("\n")[0]; }
  input("shot", path.join(outDir, `${String(++n).padStart(2, "0")}.png`));
  results.push({ n, group, name, ok, info, from: at0, to: (Date.now() - t0) / 1000 });
  console.log(`${ok ? "✔" : "✖"} [${group}] ${name}${info ? "  — " + info : ""}`);
  writeFileSync(path.join(outDir, "results.json"), JSON.stringify(results, null, 1));
}
const stage = async (name, fn) => { try { await fn(); } catch (e) { results.push({ n: ++n, group: name, name: `${name} 준비`, ok: false, info: String(e.message || e), from: (Date.now() - t0) / 1000, to: (Date.now() - t0) / 1000 + 1 }); console.log("✖", name, e); } };

input("clear"); await sleep(800);

await stage("업데이트", async () => {
  execFileSync(oldSetup, ["/S"]); await sleep(1500); await killAll();
  const before = version();
  await launch();
  await check("업데이트", "이전 버전에서 새 버전 버튼이 뜸", async () => { const ok = await until(`!document.querySelector("#update").hidden`, 15000); return { ok, info: `${before}: ${await ev(`document.querySelector("#update").textContent`)}` }; });
  await check("업데이트", "받는 동안 버튼이 다시 눌리지 않음", async () => { const [x, y] = await at("#update"); input("click", x, y); const u = await ev("updating").catch(() => null); return { ok: u === true, info: `updating=${u}` }; });
  await check("업데이트", "버튼 하나로 새 버전 설치 후 다시 켜짐", async () => { for (let i = 0; i < 90; i++) { await sleep(1000); if (version() !== before && mains() > 0) break; } await sleep(2500); const v = version(), m = mains(); return { ok: v !== before && m === 1, info: `${before} → ${v}, 창 ${m}개` }; });
  await killAll();
});

await stage("설치", async () => {
  await check("설치", "덮어 설치 · 바탕화면 바로가기", async () => { execFileSync(setup, ["/S"]); await sleep(1500); await killAll(); return { ok: existsSync(EXE) && existsSync(LNK), info: version() }; });
});

await stage("알람", async () => {
  await launch();
  await check("알람", "3초 타이머가 제시간에 끝남", async () => { await setTime("3"); await click("#play"); const end = await ev("endAt"); const got = await until("finished", 8000); return { ok: got && Math.abs(got - end) < 400 && (await label()) === "알람 끄기", info: `오차 ${got - end}ms, ${await label()}, 소리장치 ${await ev("ac ? ac.state : '없음'")}` }; });
  await check("알람", "알람 끄기 → 원래 시간으로", async () => { await click("#play"); return { ok: (await label()) === "시작" && (await total()) === 3, info: `${await label()} ${await total()}초` }; });
  await check("알람", "최소화해 둬도 끝나면 창이 돌아옴", async () => { await setTime("8"); await click("#play"); await click(".winbtns .wmin"); await sleep(400); const min = input("iconic"); await until("finished", 14000); await sleep(900); const after = input("iconic"); return { ok: min === "True" && after === "False", info: `최소화 ${min} → 끝난 뒤 ${after}` }; });
  await click("#play");
  await check("알람", "작게 보기에서도 끝나고 ■로 끔", async () => { await setTime("6"); await click("#play"); await click("#shrink"); await sleep(400); await until("finished", 12000); await sleep(200); const s = await ev(`document.querySelector("#miniPlay").textContent`); await click("#miniPlay"); const done = await ev("finished"); await click("#grow"); return { ok: s === "■" && done === false, info: s }; });
});

await stage("입력", async () => {
  await check("입력", "너무 큰 시간은 99:59:59로", async () => { await setTime("999999"); return { ok: (await total()) === 359999, info: `${await total()}초` }; });
  await check("입력", "0만 입력하면 그대로 둠", async () => { await setTime("500"); await setTime("0"); return { ok: (await total()) === 300, info: `${await total()}초` }; });
  await check("입력", "입력 중 Esc는 취소", async () => { const [x, y] = await at("#tm"); input("dbl", x, y); await digits("99"); await key("esc"); return { ok: (await total()) === 300, info: `${await total()}초` }; });
  await check("입력", "시작 버튼 10번 연타", async () => { const [x, y] = await at("#play"); input("rapid", x, y, 10); await sleep(400); const l = await label(); await click("#reset"); return { ok: l === "계속" || l === "시작", info: l }; });
  await check("입력", "+ 길게 누르면 계속 늘어남", async () => { await setTime("500"); await click("#tm"); const a = await total(); const [x, y] = await at("#plus"); input("hold", x, y, 1500); await sleep(200); const b = await total(); await sleep(500); return { ok: b - a >= 180 && (await total()) === b, info: `${a} → ${b}초` }; });
  await check("입력", "오른쪽 클릭해도 문제없음", async () => { const p = await empty(); input("rclick", ...p); await sleep(300); await click("#play"); const ok = (await label()) === "일시정지"; await click("#reset"); return ok; });
});

await stage("다른 앱과 함께", async () => {
  spawn("notepad.exe", [], { detached: true, stdio: "ignore" }).unref(); await sleep(2500);
  ps(`$w = New-Object -ComObject WScript.Shell; $w.AppActivate((Get-Process notepad | Select-Object -First 1).Id) | Out-Null`); await sleep(500);
  const [cx, cy] = await at("#time");
  const toNote = async () => { input("click", 60, 740); ps(`$w = New-Object -ComObject WScript.Shell; $w.AppActivate((Get-Process notepad | Select-Object -First 1).Id) | Out-Null`); await sleep(500); };
  await toNote();
  await check("다른 앱", "메모장 쓰는 중 Ctrl+Alt+S로 시작", async () => { const f = input("fg"); input("combo", VK.s, "ctrl+alt"); await sleep(400); const l = await label(), f2 = input("fg"); return { ok: l === "일시정지" && /notepad/i.test(f) && f2 === f, info: `앞 창 ${f} → ${f2}, ${l}` }; });
  await check("다른 앱", "Ctrl+Alt+R로 초기화", async () => { if ((await label()) !== "일시정지") await ev("start()"); input("combo", VK.r, "ctrl+alt"); await sleep(400); return { ok: (await label()) === "시작", info: await label() }; });
  await check("다른 앱", "Ctrl+Alt+P 고정하면 최대화한 메모장 위에 보임", async () => {
    input("combo", VK.p, "ctrl+alt"); await sleep(400);
    ps(`Add-Type 'using System;using System.Runtime.InteropServices;public class S{[DllImport("user32.dll")]public static extern bool ShowWindow(IntPtr h,int c);}'; [S]::ShowWindow((Get-Process notepad | Select-Object -First 1).MainWindowHandle, 3)`); await sleep(700);
    const u = input("under", cx, cy); return { ok: u === "Timer", info: `그 자리의 창: ${u}` }; });
  await check("다른 앱", "알람이 울려도 메모장 입력을 안 뺏음", async () => { await setTime("6"); await click("#play"); await toNote(); const f = input("fg"); await until("finished", 12000); await sleep(600); const f2 = input("fg"); await click("#play"); return { ok: /notepad/i.test(f) && f2 === f, info: `${f} → ${f2}` }; });
  await check("다른 앱", "고정을 풀면 다른 창 뒤로 감", async () => { await click("#pin"); await toNote(); const u = input("under", cx, cy); return { ok: /notepad/i.test(u), info: `그 자리의 창: ${u}` }; });
  ps("Stop-Process -Name notepad -Force"); await sleep(800);
});

await stage("창", async () => {
  await check("창", "모서리를 끌어 크기 바꾸기", async () => { const [x, y, w, h] = await box(); input("drag", x + w - 3, y + h - 3, x + w + 90, y + h + 60); await sleep(600); const b = await box(); return { ok: b[2] > w + 50 && b[3] > h + 30, info: `${w}×${h} → ${b[2]}×${b[3]}` }; });
  await check("창", "아주 작게 줄여도 버튼이 안 잘림", async () => { const [x, y, w, h] = await box(); input("drag", x + w - 3, y + h - 3, x + 60, y + 60); await sleep(600); const b = await box(); const cut = await ev(`["#play","#reset","#plus","#minus","#gear"].filter(s => { const r = document.querySelector(s).getBoundingClientRect(); return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight; }).join()`); return { ok: !cut && b[2] >= 350 && b[3] >= 290, info: `${b[2]}×${b[3]} 잘린 것: ${cut || "없음"}` }; });
  await check("창", "화면 아래쪽에서 설정을 열어도 쓸 수 있음", async () => { const p = await empty(), b = await box(); input("drag", p[0], p[1], p[0], p[1] + (700 - (b[1] + b[3]))); await sleep(400); await click("#gear"); await sleep(500); const r = await ev(`(() => { const s = document.querySelector("#sheet"), q = s.getBoundingClientRect(); return [q.bottom <= innerHeight + 1, screenY + innerHeight <= screen.height, getComputedStyle(s).overflowY]; })()`); await key("esc"); return { ok: r[0] && r[1], info: JSON.stringify(r) }; });
  await check("창", "타이머가 도는 중에 창 끌기", async () => { await click("#play"); const b = await box(), p = await empty(); input("drag", p[0], p[1], p[0] + 60, p[1] - 250); await sleep(500); const c = await box(), l = await label(); await click("#reset"); return { ok: Math.abs(c[0] - b[0] - 60) < 12 && Math.abs(c[1] - b[1] + 250) < 12 && b[2] === c[2] && b[3] === c[3] && l === "일시정지", info: `${b} → ${c}` }; });
  await check("창", "작은 창도 끌어서 옮기기", async () => { await click("#shrink"); await sleep(500); const b = await box(), p = await empty(); if (!p) return { ok: false, info: "잡을 곳이 없어요" }; input("drag", p[0], p[1], p[0] - 200, p[1] + 150); await sleep(500); const c = await box(); await click("#grow"); await sleep(400); return { ok: Math.abs(c[0] - b[0] + 200) < 12 && Math.abs(c[1] - b[1] - 150) < 12, info: `${b} → ${c}` }; });
  await check("창", "아이콘을 또 눌러도 하나만 켜지고 최소화가 풀림", async () => { await click(".winbtns .wmin"); await sleep(400); spawn(EXE, [], { detached: true, stdio: "ignore" }).unref(); await sleep(3000); const m = mains(), i = input("iconic"); return { ok: m === 1 && i === "False", info: `창 ${m}개, 최소화 ${i}` }; });
  await check("창", "엔딩 크레딧 열고 Esc로 닫기", async () => { await click("#gear"); await ev(`document.querySelector("#verBtn").scrollIntoView()`); await click("#verBtn"); await sleep(2500); const has = async () => (await (await fetch("http://127.0.0.1:9333/json")).json()).some(p => /credits\.html/.test(p.url)); const open = await has(); await key("esc"); await sleep(2500); const still = await has(); return { ok: open && !still, info: `열림 ${open}, 닫힘 ${!still}` }; });
});

await stage("다시 켜기", async () => {
  await click("#gear").catch(() => {}); await click("#swatches .sw:nth-child(4)"); await key("esc"); await setTime("1230"); await click("#pin");
  const b = await box(), bg = await ev("S.bg"), was = await ev("[S.onTop, JSON.stringify(localStorage)]"); await click(".winbtns .wclose"); await sleep(2000);
  await check("다시 켜기", "✕로 완전히 꺼짐", async () => { const c = ps("@(Get-Process Timer -ErrorAction SilentlyContinue).Count"); return { ok: c === "0", info: `남은 프로세스 ${c}개` }; });
  await killAll(); await launch();
  await check("다시 켜기", "색 · 시간 · 위치가 그대로(고정은 풀린 채로 시작)", async () => { const c = await box(), v = await ev("[S.bg, S.total, S.onTop]"); return { ok: v[0] === bg && v[1] === 750 && v[2] === false && c.join() === b.join(), info: `끄기 전 고정=${was[0]} → 켠 뒤 ${JSON.stringify(v)}, 위치 ${b} → ${c}` }; });
  await check("다시 켜기", "화면 밖으로 밀어 두고 꺼도 다시 보임", async () => { const p = await empty(), q = await box(); input("drag", p[0], p[1], 1022, 720); await sleep(500); const o = await box(); input("combo", VK.f4, "alt"); await sleep(2000); const c = ps("@(Get-Process Timer -ErrorAction SilentlyContinue).Count"); await killAll(); await launch(); const r = await box(); return { ok: r[0] + 80 < 1024 && r[1] + 80 < 720, info: `${q} → ${o} → 다시 켜면 ${r} (Alt+F4 뒤 ${c}개)` }; });
  await check("다시 켜기", "설정 파일이 깨져도 켜짐", async () => { await killAll(); for (const d of ["timer", "Timer", "타이머"]) { const f = path.join(process.env.APPDATA, d); if (existsSync(f)) writeFileSync(path.join(f, "window.json"), "{깨진 파일"); } await launch(); await click("#play"); const l = await label(); await click("#reset"); return { ok: l === "일시정지", info: l }; });
  await killAll();
});

await stage("환경", async () => {
  await launch("--force-device-scale-factor=1.5");
  await check("환경", "화면 배율 150%: 클릭과 끌기", async () => { await click("#play"); const l = await label(); await click("#reset"); const b = await box(), p = await empty(); input("drag", p[0], p[1], p[0] - 90, p[1] + 60); await sleep(500); const c = await box(); return { ok: l === "일시정지" && Math.abs(c[0] - b[0] + 60) < 12 && Math.abs(c[1] - b[1] - 40) < 12 && Math.abs(b[2] - c[2]) <= 1 && Math.abs(b[3] - c[3]) <= 1, info: `${l}, ${b} → ${c}` }; });
  await check("환경", "화면 배율 150%: 여섯 번 끌어도 창이 안 커짐", async () => { const b = await box(), sizes = []; for (let i = 0; i < 6; i++) { const p = await empty(), d = i % 2 ? -60 : 60; input("drag", p[0], p[1], p[0] + d, p[1] + d); await sleep(400); const c = await box(); sizes.push(c[2] + "×" + c[3]); if (i === 5) return { ok: Math.abs(c[2] - b[2]) <= 1 && Math.abs(c[3] - b[3]) <= 1, info: `${b[2]}×${b[3]} → ${sizes.join(", ")}` }; } });
  await killAll(); await launch("--proxy-server=127.0.0.1:9");
  await check("환경", "인터넷이 끊겨도 동작", async () => { await click("#play"); const l = await label(); await click("#reset"); return { ok: l === "일시정지" && await ev(`document.querySelector("#update").hidden`), info: l }; });
  await check("환경", "글꼴이 앱 안에 들어 있음(인터넷 없이)", async () => ev(`document.fonts.ready.then(() => [...document.fonts].some(f => f.family.includes("Pretendard") && f.status === "loaded"))`));
  await check("환경", "여기까지 화면 오류 없음", async () => ({ ok: !errors.length, info: [...new Set(errors)].slice(0, 3).join(" | ") }));
  await killAll();
});

await stage("삭제", async () => {
  await check("삭제", "깨끗하게 제거됨", async () => { spawnSync(path.join(path.dirname(EXE), "Uninstall Timer.exe"), ["/S"]); await sleep(8000); return { ok: !existsSync(EXE) && !existsSync(LNK), info: `앱 ${existsSync(EXE) ? "남음" : "없음"}, 바로가기 ${existsSync(LNK) ? "남음" : "없음"}` }; });
});

const bad = results.filter(r => !r.ok).length;
console.log(`\n${results.length - bad}/${results.length} 통과`);
process.exit(0);

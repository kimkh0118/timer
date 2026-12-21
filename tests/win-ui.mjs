#!/usr/bin/env node
// 윈도우판을 진짜 마우스·키보드로 눌러 보는 점검 (GitHub의 윈도우 컴퓨터에서 실행해요).
//   node tests/win-ui.mjs "C:\...\Timer.exe" shots
// 화면 상태는 개발자 도구 연결(CDP)로 읽고, 누르기는 tests/win-input.ps1이 실제 입력으로 해요.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const [exe, outDir = "shots"] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const PS = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "win-input.ps1");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const input = (...a) => spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", PS, ...a.map(String)], { encoding: "utf8" }).stdout.trim();
const VK = { space: 32, enter: 13, esc: 27, up: 38, down: 40, left: 37, right: 39, n1: 49, n0: 48 };

const app = spawn(exe, ["--remote-debugging-port=9333"], { stdio: "ignore", detached: false });
let ws, id = 0; const waits = new Map();
async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch("http://127.0.0.1:9333/json")).json();
      const page = list.find(p => p.type === "page" && /index\.html/.test(p.url));
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
        ws.onmessage = m => { const d = JSON.parse(m.data); if (waits.has(d.id)) { waits.get(d.id)(d); waits.delete(d.id); } };
        return;
      }
    } catch {}
    await sleep(500);
  }
  throw new Error("앱 화면에 연결하지 못했어요");
}
const cdp = (method, params = {}) => new Promise(r => { const n = ++id; waits.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async expr => { const r = await cdp("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); return r.result?.result?.value; };
// 요소 가운데의 화면 좌표
const at = async sel => {
  const r = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const b = e.getBoundingClientRect(); if (!b.width) return null;
    return [Math.round(window.screenX + (b.left + b.width / 2) * devicePixelRatio), Math.round(window.screenY + (b.top + b.height / 2) * devicePixelRatio)]; })()`);
  if (!r) throw new Error(`${sel} 가 화면에 없어요`);
  return r;
};
const click = async sel => { const [x, y] = await at(sel); input("click", x, y); await sleep(350); };
const key = async k => { input("key", VK[k]); await sleep(300); };
let n = 0; const shot = async name => { input("shot", path.join(outDir, `${String(++n).padStart(2, "0")}-${name}.png`)); };

const results = [];
const check = async (name, fn) => {
  let ok = false, info = "";
  try { const r = await fn(); ok = r === true || (r && r.ok); info = r && r.info ? r.info : ""; } catch (e) { info = String(e.message || e); }
  results.push({ name, ok, info }); console.log(`${ok ? "✔" : "✖"} ${name}${info ? "  — " + info : ""}`);
  await shot(name.replace(/[^\w가-힣]+/g, "_").slice(0, 40));
};
const label = () => ev(`document.querySelector("#play").textContent`);

try {
  await connect(); await sleep(2500);
  await shot("start");
  await check("시작 버튼 클릭 → 일시정지", async () => { await click("#play"); return { ok: (await label()) === "일시정지", info: await label() }; });
  await check("다시 클릭 → 계속", async () => { await click("#play"); return { ok: (await label()) === "계속", info: await label() }; });
  await check("초기화 버튼", async () => { await click("#reset"); return { ok: (await label()) === "시작", info: await label() }; });
  await check("+ 버튼으로 시간 늘리기", async () => { const a = await ev(`document.querySelector("#time").textContent`); await click("#plus"); const b = await ev(`document.querySelector("#time").textContent`); return { ok: a !== b, info: `${a} → ${b}` }; });
  await check("− 버튼으로 시간 줄이기", async () => { const a = await ev(`document.querySelector("#time").textContent`); await click("#minus"); const b = await ev(`document.querySelector("#time").textContent`); return { ok: a !== b, info: `${a} → ${b}` }; });
  await check("분/초 단위 누르기", async () => { await click("#ts"); return await ev(`document.querySelector("#ts").classList.contains("sel")`); });
  await ev(`window.__keys = []; addEventListener("keydown", e => __keys.push([e.code, e.key, document.activeElement && (document.activeElement.id || document.activeElement.tagName), e.defaultPrevented]), true); true`);
  await check("키보드 스페이스로 시작", async () => { await key("space"); return { ok: (await label()) === "일시정지", info: (await label()) + " " + JSON.stringify(await ev("window.__keys")) + " focus=" + (await ev("document.hasFocus()")) }; });
  await check("키보드 스페이스로 멈춤", async () => { await key("space"); return { ok: (await label()) === "계속", info: await label() }; });
  await check("키보드 ↑로 시간 바꾸기", async () => { const a = await ev(`document.querySelector("#time").textContent`); await key("up"); const b = await ev(`document.querySelector("#time").textContent`); return { ok: a !== b, info: `${a} → ${b}` }; });
  await click("#reset");
  await check("시간 두 번 눌러 직접 입력", async () => { const [x, y] = await at("#tm"); input("dbl", x, y); await sleep(500); const on = await ev(`!!document.querySelector(".time.edit") || !document.querySelector("#timeEdit").hidden`); await key("n1"); await key("n0"); await key("enter"); await sleep(300); return { ok: on, info: await ev(`document.querySelector("#time").textContent`) }; });
  await check("빈 곳 끌어서 창 옮기기", async () => {
    const before = await ev(`[window.screenX, window.screenY]`);
    const p = await ev(`(() => { const I = "button, input, select, label, summary, a, .u, .sheet, .time, .winbtns, #bar";
      for (let y = innerHeight - 12; y > 20; y -= 6) for (let x = 20; x < innerWidth - 20; x += 10) { const e = document.elementFromPoint(x, y); if (e && !e.closest(I)) return [Math.round(screenX + x * devicePixelRatio), Math.round(screenY + y * devicePixelRatio)]; } return null; })()`);
    if (!p) return { ok: false, info: "빈 곳을 못 찾았어요" };
    input("drag", p[0], p[1], p[0] + 140, p[1] + 90); await sleep(500);
    const after = await ev(`[window.screenX, window.screenY]`);
    const label2 = await label();
    return { ok: Math.abs(after[0] - before[0] - 140) < 12 && Math.abs(after[1] - before[1] - 90) < 12 && label2 === "시작", info: `${before} → ${after}` };
  });
  await check("끌고 난 뒤에도 버튼이 눌림", async () => { await click("#play"); const ok = (await label()) === "일시정지"; await click("#play"); await click("#reset"); return ok; });
  await check("창 버튼에 마우스 올리면 ✕ 표시", async () => { const [x, y] = await at(".winbtns .wclose"); input("move", x, y); await sleep(500);
    const c = await ev(`getComputedStyle(document.querySelector(".winbtns .wclose")).color`); return { ok: !/rgba\(0, 0, 0, 0\)|transparent/.test(c), info: c }; });
  await check("설정 열기(톱니)", async () => { input("move", 5, 5); await click("#gear"); return await ev(`!document.querySelector("#sheet").hidden`); });
  await check("설정에서 배경색 고르기", async () => { const a = await ev(`document.body.style.getPropertyValue("--bg")`); await click("#swatches .sw:nth-child(3)"); const b = await ev(`document.body.style.getPropertyValue("--bg")`); return { ok: a !== b, info: `${a} → ${b}` }; });
  await check("색 직접 고르기 탭 · 색판 끌기", async () => { await click(".sw.rainbow"); await sleep(400); const a = await ev(`document.querySelector("#bgHex").value`); const [x, y] = await at("#sv"); input("drag", x - 40, y - 20, x + 40, y + 20); await sleep(300); const b = await ev(`document.querySelector("#bgHex").value`); return { ok: a !== b, info: `${a} → ${b}` }; });
  await check("음량 슬라이더", async () => { await click("#tabSettings"); await sleep(300); const a = await ev(`document.querySelector("#vol").value`); const [x, y] = await at("#vol"); input("click", x - 50, y); await sleep(300); const b = await ev(`document.querySelector("#vol").value`); return { ok: a !== b, info: `${a} → ${b}` }; });
  await check("Esc로 설정 닫기", async () => { await key("esc"); return await ev(`document.querySelector("#sheet").hidden`); });
  await check("도움말(단축키) 열기", async () => { await click("#gear"); await click("#helpBtn"); const ok = await ev(`!document.querySelector("#helpView").hidden`); await key("esc"); return ok; });
  await check("항상 위 고정 버튼", async () => { await click("#pin"); const ok = (await ev(`document.querySelector("#pin").getAttribute("aria-pressed")`)) === "true"; await click("#pin"); return ok; });
  await check("작게 보기 → 다시 크게", async () => { await click("#shrink"); await sleep(600); const small = await ev(`document.body.classList.contains("compact")`); await click("#grow"); await sleep(600); const big = !(await ev(`document.body.classList.contains("compact")`)); return { ok: small && big, info: `small=${small} big=${big}` }; });
  await check("최소화 버튼", async () => { const [x, y] = await at(".winbtns .wmin"); input("click", x, y); await sleep(800); return { ok: input("iconic") === "True", info: input("iconic") }; });
} catch (e) {
  results.push({ name: "실행", ok: false, info: String(e.stack || e) }); console.log("✖", e);
}
writeFileSync(path.join(outDir, "results.json"), JSON.stringify(results, null, 2));
try { app.kill(); } catch {}
const bad = results.filter(r => !r.ok).length;
console.log(`\n${results.length - bad}/${results.length} 통과`);
process.exit(bad ? 1 : 0);

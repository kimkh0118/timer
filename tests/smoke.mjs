#!/usr/bin/env node
// 실제로 빌드한 앱을 켜서 확인하는 자동 점검(설치 → 첫 실행 → 설정 저장 → 다시 실행 → 설정 유지).
//   맥:     node tests/smoke.mjs mac  "build/타이머.app/Contents/MacOS/Timer"
//   윈도우: node tests/smoke.mjs win  "C:\...\Timer.exe"
//   (개발용) node tests/smoke.mjs electron windows   ← 맥에서 윈도우판 코드를 electron으로
// 사용자 설정은 건드리지 않아요: 맥은 따로 만든 저장소, 윈도우는 한글 이름 임시 폴더를 써요.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const [kind, target] = process.argv.slice(2);
if (!kind || !target) { console.error("사용법: node tests/smoke.mjs mac|win|electron <실행 파일>"); process.exit(2); }

const dir = mkdtempSync(path.join(tmpdir(), "타이머 점검-"));   // 한글·공백 경로
const store = "smoke-" + process.pid;

function run(mode) {
  let cmd = target, args = [`--smoke-test=${mode}`];
  if (kind === "mac") args.push(`--smoke-store=${store}`);
  else {
    args.push(`--smoke-dir=${dir}`);
    if (kind === "electron") { cmd = path.join(target, "node_modules", ".bin", process.platform === "win32" ? "electron.cmd" : "electron"); args.unshift(target); }
  }
  const t = Date.now();
  const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 60000, shell: kind === "electron" && process.platform === "win32" });
  const wall = Date.now() - t;
  let line = (r.stdout || "").split("\n").reverse().find(l => l.startsWith("{"));
  const file = path.join(dir, "smoke-result.json");
  if (!line && existsSync(file)) line = readFileSync(file, "utf8");
  if (!line) throw new Error(`${mode}: 결과가 없어요 (exit ${r.status}, ${r.error || ""})\n${r.stdout}\n${r.stderr}`);
  const out = JSON.parse(line);
  if (existsSync(file)) rmSync(file);
  return { ...out, exit: r.status, wallMs: wall };
}

const checks = [];
const check = (name, ok, info = "") => { checks.push({ name, ok }); console.log(`${ok ? "✔" : "✖"} ${name}${info ? "  " + info : ""}`); };
try {
  const a = run("write");
  check("첫 실행·단축키로 시작", a.ok && a.exit === 0, JSON.stringify({ v: a.version, readyMs: a.readyMs, wallMs: a.wallMs, platform: a.platform }));
  check("시간 조절·일시정지·재개 후 초기화하면 시작값으로 돌아감", a.resetToStart);
  check("첫 실행은 기본 설정", a.bg === "glass" && a.total === 300, `bg=${a.bg} total=${a.total}`);
  const b = run("read");
  check("다시 실행해도 배경색 유지", b.bg === "#123456", b.bg);
  check("다시 실행해도 시간 유지", b.total === 754, String(b.total));
  check("다시 실행 정상 종료", b.ok && b.exit === 0, `readyMs=${b.readyMs}`);
  if (kind !== "mac") check("한글 경로에 설정 저장", true, dir);
} catch (e) { check("실행", false, e.message); }
rmSync(dir, { recursive: true, force: true });
const bad = checks.filter(c => !c.ok).length;
console.log(bad ? `실패 ${bad}개` : `모두 통과 (${checks.length}개)`);
process.exit(bad ? 1 : 0);

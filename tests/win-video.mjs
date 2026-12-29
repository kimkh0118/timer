// 점검 녹화에 "무엇을 하는지 + 결과" 자막을 넣어요: node tests/win-video.mjs raw.mkv edge/results.json edge/windows-test.mp4
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
const [raw, json, out] = process.argv.slice(2);
const rs = JSON.parse(readFileSync(json, "utf8")); mkdirSync("cap", { recursive: true });
const f = [];
rs.forEach((r, i) => {
  const end = Math.max(r.to, r.from + 1);
  writeFileSync(`cap/${i}.txt`, `${i + 1}/${rs.length}  [${r.group}] ${r.name}`); writeFileSync(`cap/${i}r.txt`, r.ok ? "통과" : "이상 발견");
  const base = `fontfile='C\\:/Windows/Fonts/malgunbd.ttf':expansion=none`;
  f.push(`drawtext=${base}:textfile=cap/${i}.txt:fontsize=24:fontcolor=white:box=1:boxcolor=black@0.8:boxborderw=12:x=20:y=20:enable='between(t,${r.from.toFixed(2)},${end.toFixed(2)})'`);
  f.push(`drawtext=${base}:textfile=cap/${i}r.txt:fontsize=26:fontcolor=white:box=1:boxcolor=${r.ok ? "0x1b8a3a" : "0xc62828"}:boxborderw=12:x=20:y=74:enable='between(t,${Math.max(r.from, end - 1.6).toFixed(2)},${end.toFixed(2)})'`);
});
writeFileSync("filter.txt", f.join(",\n"));
const r = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-i", raw, "-filter_script:v", "filter.txt", "-c:v", "libx264", "-crf", "28", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out], { stdio: "inherit" });
process.exit(r.status);

#!/usr/bin/env node
// 카탈로그의 모든 다운로드 파일 주소가 실제로 열리는지, 크기가 맞는지 확인해요(HEAD 요청).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
const catalog = JSON.parse(readFileSync(process.env.CATALOG || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "catalog.json"), "utf8"));
let bad = 0, n = 0;
for (const p of catalog.products) for (const r of p.releases) for (const f of r.files) {
  n++;
  try {
    const res = await fetch(f.url, { method: "HEAD", redirect: "follow" });
    const len = Number(res.headers.get("content-length"));
    const ok = res.ok && (!len || len === f.size);
    if (!ok) bad++;
    console.log(`${ok ? "OK " : "BAD"} ${p.slug} v${r.version} ${f.name} ${res.status} ${len || "?"}/${f.size}`);
  } catch (e) { bad++; console.log(`BAD ${p.slug} v${r.version} ${f.name} ${e.message}`); }
}
console.log(`${n - bad}/${n} 정상`);
process.exit(bad ? 1 : 0);

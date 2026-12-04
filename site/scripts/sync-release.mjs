#!/usr/bin/env node
// GitHub 릴리스의 실제 파일(이름·크기·주소·날짜)을 catalog.json에 옮겨 적어요.
//   node site/scripts/sync-release.mjs            → 모든 제품
//   node site/scripts/sync-release.mjs timer      → 한 제품만
// GITHUB_TOKEN이 있으면 써요(없어도 공개 저장소는 돼요).
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const catalogPath = process.env.CATALOG || path.join(here, "..", "catalog.json");
const keep = Number(process.env.KEEP_RELEASES || 5);

export function releaseFromGitHub(product, r) {
  const files = [];
  for (const a of r.assets || []) {
    const m = product.assetMap[a.name];
    if (!m) continue;
    files.push({ id: m.id, os: m.os, name: a.name, kind: m.kind, primary: !!m.primary, size: a.size, url: a.browser_download_url });
  }
  const notes = String(r.body || "").split("\n").map(l => l.trim()).filter(l => /^[-*] /.test(l)).map(l => l.slice(2).replace(/\*\*/g, ""));
  return { version: r.tag_name.replace(/^v/, ""), date: (r.published_at || r.created_at || "").slice(0, 10), notes, url: r.html_url, files };
}

async function main() {
  const only = process.argv[2];
  const catalog = JSON.parse(await readFile(catalogPath, "utf8"));
  const headers = { "User-Agent": "release-sync", Accept: "application/vnd.github+json" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  for (const p of catalog.products) {
    if (only && p.slug !== only) continue;
    const res = await fetch(`https://api.github.com/repos/${p.repo}/releases?per_page=20`, { headers });
    if (!res.ok) throw new Error(`${p.slug}: GitHub API ${res.status}`);
    const list = (await res.json()).filter(r => !r.draft && !r.prerelease);
    p.releases = list.map(r => releaseFromGitHub(p, r)).filter(r => r.files.length).slice(0, keep);
    const v = p.releases[0];
    console.log(`${p.slug}: 최신 ${v ? v.version : "없음"} (${p.releases.length}개 버전, 파일 ${v ? v.files.map(f => f.name).join(", ") : "-"})`);
  }
  await writeFile(catalogPath, JSON.stringify(catalog, null, 2) + "\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e.message); process.exit(1); });

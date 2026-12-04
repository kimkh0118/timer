#!/usr/bin/env node
// 서버에 저장된 오류 문의를 터미널에서 읽어요.  DATA_DIR=./data node site/scripts/inquiries.mjs [개수] [--json]
import { openDb } from "../lib/db.mjs";
import { fileURLToPath } from "node:url";
import path from "node:path";
const dir = process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const store = openDb(dir);
const n = Number(process.argv.find(a => /^\d+$/.test(a)) || 50);
const list = store.inquiries(n);
if (process.argv.includes("--json")) console.log(JSON.stringify(list, null, 2));
else if (!list.length) console.log("문의가 없어요.");
else for (const i of list) console.log(`#${i.id} ${i.created_at.slice(0, 16)} [${i.product} ${i.app_version || "?"} · ${i.os} ${i.os_version || ""}] ${i.title}\n  ${i.description.replace(/\n/g, "\n  ")}${i.steps ? "\n  재현: " + i.steps.replace(/\n/g, " / ") : ""}${i.contact ? "\n  연락처: " + i.contact : ""}\n`);
store.close();

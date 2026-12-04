#!/usr/bin/env node
// 배포 사이트 — Node로 실행(로컬 개발·테스트용). 실제 배포는 Cloudflare Workers(worker.mjs)를 써요.
//   PORT=8080 BASE_URL=http://localhost:8080 DATA_DIR=./data DEV_LOGIN=1 ADMIN_EMAILS=me@example.com node site/server.mjs
import http from "node:http";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { openDb } from "./lib/db.mjs";
import { createApp, isCountable } from "./lib/app.mjs";

export { isCountable };
const here = path.dirname(fileURLToPath(import.meta.url));

export function createSite(opts = {}) {
  const env = process.env;
  const catalog = opts.catalog || JSON.parse(readFileSync(opts.catalogPath || env.CATALOG || path.join(here, "catalog.json"), "utf8"));
  const baseUrl = opts.baseUrl || env.BASE_URL || "http://localhost:8080";
  const store = openDb(opts.dataDir || env.DATA_DIR || path.join(here, "data"));
  const handler = createApp({
    catalog, store, baseUrl,
    webhookUrl: opts.webhookUrl ?? env.INQUIRY_WEBHOOK_URL ?? "",
    salt: opts.salt || env.IP_SALT || "site",
    googleClientId: opts.googleClientId ?? env.GOOGLE_CLIENT_ID ?? "",
    googleClientSecret: opts.googleClientSecret ?? env.GOOGLE_CLIENT_SECRET ?? "",
    adminEmails: opts.adminEmails ?? env.ADMIN_EMAILS ?? "",
    devLogin: opts.devLogin ?? env.DEV_LOGIN === "1",
    rateMax: opts.rateMax, fetchImpl: opts.fetchImpl,
    staticFile: async rel => { try { return await readFile(path.join(here, "public", rel)); } catch { return null; } },
  });
  // Node 요청 → 표준 Request, 표준 Response → Node 응답
  const server = http.createServer(async (req, res) => {
    try {
      const chunks = []; let size = 0;
      if (req.method === "POST") for await (const c of req) { size += c.length; if (size > 64 * 1024) break; chunks.push(c); }
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v != null) headers.set(k, [].concat(v).join(", "));
      if (!headers.has("x-real-ip")) headers.set("x-real-ip", req.socket.remoteAddress || "");
      const request = new Request(new URL(req.url, `http://${req.headers.host || "localhost"}`), { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
      const r = await handler(request);
      const out = {};
      r.headers.forEach((v, k) => { if (k !== "set-cookie") out[k] = v; });
      const cookies = r.headers.getSetCookie();
      if (cookies.length) out["set-cookie"] = cookies;
      res.writeHead(r.status, out);
      res.end(req.method === "HEAD" ? undefined : Buffer.from(await r.arrayBuffer()));
    } catch (e) { console.error(e); if (!res.headersSent) res.writeHead(500); res.end(); }
  });
  server.on("close", () => store.close());
  return { server, store, handler };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8080);
  const { server } = createSite();
  server.listen(port, () => console.log(`사이트: http://localhost:${port}`));
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => server.close(() => process.exit(0)));
}

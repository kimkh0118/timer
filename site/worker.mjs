// Cloudflare Workers 진입점: 무료(Workers + D1 + 정적 파일). 설정은 wrangler.toml, 비밀값은 `wrangler secret put`.
import catalog from "./catalog.json";
import { createApp } from "./lib/app.mjs";
import { d1Store } from "./lib/db-d1.mjs";

let app = null, appKey = "";
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if ((request.method === "GET" || request.method === "HEAD") &&
        /^\/static\/products\/[a-z0-9-]+\/preview\.mp4$/.test(url.pathname)) {
      url.pathname = url.pathname.slice("/static".length);
      return env.ASSETS.fetch(new Request(url, request));
    }
    const key = [env.BASE_URL, env.GOOGLE_CLIENT_ID, env.ADMIN_EMAILS].join("|");
    if (!app || key !== appKey) {
      appKey = key;
      app = createApp({
        catalog, store: d1Store(env.DB),
        baseUrl: env.BASE_URL || new URL(request.url).origin,
        webhookUrl: env.INQUIRY_WEBHOOK_URL, salt: env.IP_SALT,
        googleClientId: env.GOOGLE_CLIENT_ID, googleClientSecret: env.GOOGLE_CLIENT_SECRET,
        adminEmails: env.ADMIN_EMAILS,
        staticFile: async rel => {
          const r = await env.ASSETS.fetch(new URL("/" + rel, request.url));
          return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
        },
      });
    }
    return app(request, { waitUntil: p => ctx.waitUntil(p) });
  },
};

// 구글 로그인(OpenID Connect, 서버에서 코드 교환). 외부 라이브러리 없이 동작해요.
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const newId = () => b64url(crypto.getRandomValues(new Uint8Array(24)));
const fromB64url = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), c => c.charCodeAt(0)));

// header: Cookie 헤더 문자열(또는 예전처럼 req 객체)
export function parseCookies(header) {
  if (header && typeof header === "object") header = header.headers?.cookie;
  const out = {};
  for (const part of String(header || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function cookie(name, value, { maxAge, secure } = {}) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}${maxAge != null ? `; Max-Age=${maxAge}` : ""}`;
}

// 로그인 뒤 돌아갈 곳은 이 사이트 안 주소만 허용해요(열린 리다이렉트 막기).
export const safeNext = n => (typeof n === "string" && /^\/(?!\/)[^\s\\]*$/.test(n) ? n : "/");

export function googleAuthUrl({ clientId, redirectUri, state }) {
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: "openid email profile", state, prompt: "select_account" });
  return "https://accounts.google.com/o/oauth2/v2/auth?" + q;
}

// 코드를 토큰으로 바꾸고 id_token을 확인해요. 토큰은 구글 서버와 TLS로 직접 받은 것이라 서명 대신 내용(aud·iss·만료·이메일 확인)을 검사해요.
export async function exchangeCode({ code, clientId, clientSecret, redirectUri, fetchImpl = fetch }) {
  const res = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error("token " + res.status);
  const { id_token } = await res.json();
  const claims = JSON.parse(fromB64url(String(id_token).split(".")[1] || ""));
  if (claims.aud !== clientId) throw new Error("aud");
  if (!["accounts.google.com", "https://accounts.google.com"].includes(claims.iss)) throw new Error("iss");
  if (!(claims.exp * 1000 > Date.now())) throw new Error("exp");
  if (!claims.email || claims.email_verified === false) throw new Error("email");
  return { sub: String(claims.sub), email: String(claims.email).toLowerCase(), name: String(claims.name || claims.email.split("@")[0]).slice(0, 60) };
}

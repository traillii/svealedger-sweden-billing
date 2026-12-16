// Bearer-token authentication for MVP APIs.
// Token format (issued by login.js): base64url(payload).base64url(hmac)
// payload: { uid: Users.User_ID, email, tv: Users.token_version, exp }
// The token is verified against SESSION_SECRET || JWT_SECRET, then the
// user row is loaded and token_version compared, so a password reset
// (which bumps token_version) invalidates previously issued tokens.

function base64UrlToBytes(str) {
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (str.length % 4)) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return new Uint8Array(sig);
}

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export function unauthorized() {
  return json({ error: "Please sign in again." }, 401);
}

// Returns { user } on success or { response } with a 401 to return as-is.
export async function requireUser(request, env) {
  const secret = env.SESSION_SECRET || env.JWT_SECRET;
  if (!secret) return { response: json({ error: "Server auth is not configured." }, 500) };

  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const [payloadB64, sigB64] = token.split(".");
  if (!payloadB64 || !sigB64) return { response: unauthorized() };

  const expected = await hmac(secret, payloadB64);
  let actual;
  try { actual = base64UrlToBytes(sigB64); } catch { return { response: unauthorized() }; }
  if (actual.length !== expected.length) return { response: unauthorized() };
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  if (diff !== 0) return { response: unauthorized() };

  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadB64)));
  } catch { return { response: unauthorized() }; }

  if (!payload.uid || !payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
    return { response: unauthorized() };
  }

  const user = await env.DB
    .prepare("SELECT id, Email, User_ID, token_version FROM Users WHERE User_ID = ? LIMIT 1")
    .bind(String(payload.uid))
    .first();
  if (!user) return { response: unauthorized() };
  if ((payload.tv || 0) !== (user.token_version || 0)) {
    return { response: unauthorized() };
  }
  return { user };
}

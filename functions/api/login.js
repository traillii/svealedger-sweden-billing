import { verifyPassword, createSessionCookie } from "./_crypto.js";
function toBase64Url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function signBearerToken(uid, email, secret, tokenVersion = 0, ttlSeconds = 60 * 60 * 24 * 7) {
  if (!secret || !uid) return "";
  const payload = {
    uid: String(uid),
    email: String(email || ""),
    tv: tokenVersion,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const payloadB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuffer = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payloadB64)
  );
  const sigB64 = toBase64Url(new Uint8Array(sigBuffer));
  return `${payloadB64}.${sigB64}`;
}
export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json();
    const rawEmail = body.Email || body.email || "";
    const password = body.password || "";

    if (!rawEmail || !password) {
      return Response.json(
        { error: "Please enter both your email address and password." },
        { status: 400 }
      );
    }

    const cleanEmail = rawEmail.toLowerCase().trim();
    const user = await env.DB.prepare("SELECT * FROM Users WHERE Email = ?")
      .bind(cleanEmail)
      .first();

    if (!user) {
      // Spend similar time as a real verification to avoid leaking
      // whether the email is registered through response timing.
      await verifyPassword(password, "0".repeat(64), "0".repeat(32));
      return Response.json(
        { error: "Invalid email address or password." },
        { status: 401 }
      );
    }

    const isValid = await verifyPassword(
      password,
      user.password_hash,
      user.salt
    );
    if (!isValid) {
      return Response.json(
        { error: "Invalid email address or password." },
        { status: 401 }
      );
    }

    const userId = user.User_ID || user.uid || "";
    const secret = env.SESSION_SECRET || env.JWT_SECRET;
    const cookie = await createSessionCookie(
      user.id,
      user.Email,
      env.JWT_SECRET,
      user.token_version || 0
    );
    const token = await signBearerToken(
      userId,
      user.Email,
      secret,
      user.token_version || 0
    );

    return new Response(
      JSON.stringify({
        success: true,
        Email: user.Email,
        User_ID: userId,
        uid: userId,
        token,
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Set-Cookie": cookie,
        },
      }
    );
  } catch (err) {
    return Response.json(
      { error: "Sign in failed. Please try again." },
      { status: 500 }
    );
  }
}

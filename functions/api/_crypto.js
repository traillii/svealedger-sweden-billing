export async function hashPassword(password, saltHex = null) {
  const encoder = new TextEncoder();
  const salt = saltHex
    ? new Uint8Array(saltHex.match(/.{1,2}/g).map((b) => parseInt(b, 16)))
    : crypto.getRandomValues(new Uint8Array(16));

  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );

  const derivedBits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
    keyMaterial,
    256
  );

  const hashHex = Array.from(new Uint8Array(derivedBits))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const finalSaltHex = Array.from(salt)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return { hashHex, saltHex: finalSaltHex };
}

export async function verifyPassword(password, storedHashHex, saltHex) {
  if (!password || !storedHashHex || !saltHex) return false;
  const { hashHex } = await hashPassword(password, saltHex);
  if (hashHex.length !== storedHashHex.length) return false;
  let diff = 0;
  for (let i = 0; i < hashHex.length; i++) {
    diff |= hashHex.charCodeAt(i) ^ storedHashHex.charCodeAt(i);
  }
  return diff === 0;
}

export async function createSessionCookie(userId, email, secret, tokenVersion = 0) {
  if (!secret) {
    // Never fall back to a known secret: anyone could forge session cookies.
    throw new Error("JWT_SECRET is not configured");
  }
  const encoder = new TextEncoder();
  const payload = JSON.stringify({
    userId,
    email,
    tv: tokenVersion,
    exp: Date.now() + 7 * 24 * 3600 * 1000,
  });
  const payloadB64 = btoa(payload);

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(payloadB64));
  const sigHex = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return `nordic_session=${payloadB64}.${sigHex}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800`;
}


// --- Password reset tokens -------------------------------------------------
// Plaintext token goes only into the email link; the database stores its
// SHA-256 hash.

export function generateResetToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text)
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

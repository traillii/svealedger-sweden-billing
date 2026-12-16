// POST /api/forgot-password  { Email }
// Always returns the same generic success message, whether or not the
// email is registered, to prevent account enumeration.

import { generateResetToken, sha256Hex } from './_crypto.js';
import { sendPasswordResetEmail } from './_email.js';

const TOKEN_TTL_SECONDS = 30 * 60;
const MAX_PER_EMAIL_PER_HOUR = 3;
const MAX_PER_IP_PER_HOUR = 10;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const GENERIC = {
  ok: true,
  message: 'If an account exists for that email, we have sent a password reset link. Please check your inbox.',
};

export async function onRequestPost({ request, env }) {
  let email = '';
  try {
    const body = await request.json();
    email = String(body.Email || body.email || '').trim().toLowerCase();
  } catch {
    return json(GENERIC);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(GENERIC);

  const now = Math.floor(Date.now() / 1000);
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const pepper = env.RESET_PEPPER || '';
  const emailHash = await sha256Hex(`${pepper}:email:${email}`);
  const ipHash = await sha256Hex(`${pepper}:ip:${ip}`);

  try {
    // Rate limiting (counts include this request once logged below).
    const since = now - 3600;
    const emailCount = await env.DB
      .prepare('SELECT COUNT(*) AS c FROM password_reset_requests WHERE email_hash = ? AND created_at > ?')
      .bind(emailHash, since).first();
    const ipCount = await env.DB
      .prepare('SELECT COUNT(*) AS c FROM password_reset_requests WHERE ip_hash = ? AND created_at > ?')
      .bind(ipHash, since).first();

    await env.DB
      .prepare('INSERT INTO password_reset_requests (email_hash, ip_hash, created_at) VALUES (?, ?, ?)')
      .bind(emailHash, ipHash, now).run();

    if ((emailCount?.c || 0) >= MAX_PER_EMAIL_PER_HOUR ||
        (ipCount?.c || 0) >= MAX_PER_IP_PER_HOUR) {
      return json(GENERIC); // silently drop; response must not change
    }

    const user = await env.DB
      .prepare('SELECT id, Email AS email FROM Users WHERE lower(Email) = ? LIMIT 1')
      .bind(email).first();
    if (!user) return json(GENERIC);

    const token = generateResetToken();
    const tokenHash = await sha256Hex(token);

    // Invalidate any earlier unused tokens for this user, then store the new one.
    await env.DB.batch([
      env.DB.prepare('UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL')
        .bind(now, user.id),
      env.DB.prepare(
        'INSERT INTO password_resets (id, user_id, token_hash, expires_at, used_at, created_at) VALUES (?, ?, ?, ?, NULL, ?)'
      ).bind(crypto.randomUUID(), user.id, tokenHash, now + TOKEN_TTL_SECONDS, now),
    ]);

    const base = (env.APP_BASE_URL || '').replace(/\/$/, '');
    const resetUrl = `${base}/reset-password.html?token=${encodeURIComponent(token)}`;
    await sendPasswordResetEmail(env, user.email, resetUrl);
  } catch (err) {
    // Never leak internals; the generic response stays the same.
    console.error('forgot-password error:', err && err.message);
  }

  return json(GENERIC);
}

export async function onRequest() {
  return json({ ok: false, error: 'Method not allowed.' }, 405);
}

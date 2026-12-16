// POST /api/reset-password  { token, password }
// Validates the single-use token and sets the new password.

import { hashPassword, sha256Hex } from './_crypto.js';

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const INVALID = {
  ok: false,
  error: 'This reset link is invalid or has expired. Please request a new one.',
};

export async function onRequestPost({ request, env }) {
  let token = '';
  let password = '';
  try {
    const body = await request.json();
    token = String(body.token || '');
    password = String(body.password || '');
  } catch {
    return json(INVALID, 400);
  }

  if (!token || password.length < 8) {
    return json({ ok: false, error: 'Your password needs at least 8 characters.' }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  const tokenHash = await sha256Hex(token);

  try {
    const row = await env.DB
      .prepare('SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ? LIMIT 1')
      .bind(tokenHash).first();

    if (!row || row.used_at !== null || row.expires_at < now) {
      return json(INVALID, 400);
    }

    // Same PBKDF2 format as register/login: hex hash + separate hex salt.
    const { hashHex, saltHex } = await hashPassword(password);

    // Mark every outstanding token used, update the password, and bump
    // token_version so previously issued session/bearer tokens stop
    // matching (the data worker must compare the tv claim — see docs).
    await env.DB.batch([
      env.DB.prepare('UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL')
        .bind(now, row.user_id),
      env.DB.prepare(
        'UPDATE Users SET password_hash = ?, salt = ?, token_version = token_version + 1 WHERE id = ?'
      ).bind(hashHex, saltHex, row.user_id),
    ]);

    return json({ ok: true, message: 'Your password has been reset. You can now sign in.' });
  } catch (err) {
    console.error('reset-password error:', err && err.message);
    return json({ ok: false, error: 'Something went wrong. Please try again.' }, 500);
  }
}

export async function onRequest() {
  return json({ ok: false, error: 'Method not allowed.' }, 405);
}

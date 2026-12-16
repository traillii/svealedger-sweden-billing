// Sends the password-reset email via the Resend API.
// Requires env.RESEND_API_KEY and env.EMAIL_FROM (verified sending domain).

export async function sendPasswordResetEmail(env, toEmail, resetUrl) {
  const subject = 'Reset your SveaLedger password';
  const text = [
    'Hi,',
    '',
    'We received a request to reset the password for your SveaLedger account.',
    'Open this link within 30 minutes to choose a new password:',
    '',
    resetUrl,
    '',
    'If you did not request this, you can ignore this email — your password stays unchanged.',
    '',
    '— SveaLedger',
  ].join('\n');

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;color:#202124;max-width:520px;margin:0 auto;padding:24px">
      <h2 style="font-size:20px;margin:0 0 12px">Reset your SveaLedger password</h2>
      <p style="color:#5F6368;line-height:1.6">We received a request to reset the password for your SveaLedger account. Use the button below within <strong>30 minutes</strong> to choose a new password.</p>
      <p style="margin:24px 0">
        <a href="${resetUrl}" style="background:#1A73E8;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:999px;font-weight:500;display:inline-block">Choose a new password</a>
      </p>
      <p style="color:#5F6368;line-height:1.6;font-size:14px">If the button does not work, paste this link into your browser:<br><a href="${resetUrl}" style="color:#1A73E8;word-break:break-all">${resetUrl}</a></p>
      <p style="color:#5F6368;line-height:1.6;font-size:14px">If you did not request this, you can ignore this email — your password stays unchanged.</p>
    </div>`;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [toEmail], subject, text, html }),
  });

  if (!res.ok) {
    // Log status only — never log the reset URL or token.
    console.error('Resend send failed with status', res.status);
    throw new Error('email_send_failed');
  }
}

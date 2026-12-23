// Email sending abstraction. With EMAIL_API_KEY set, sends through a
// Resend-compatible HTTP API (POST {from,to,subject,text}). EMAIL_API_URL can
// point at another provider with the same shape. Without a key, the message is
// logged instead of sent (body only when SITE_URL is local, so reset links
// don't land in production logs).

const DEFAULT_API_URL = 'https://api.resend.com/emails';

function isLocal(env) {
  if (!env.SITE_URL) return true;
  try {
    const h = new URL(env.SITE_URL).hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
  } catch {
    return false;
  }
}

/** Returns 'sent' | 'logged' | 'failed'. Never throws. */
export async function sendEmail(env, { to, subject, text, replyTo }) {
  if (!env.EMAIL_API_KEY || !env.EMAIL_FROM) {
    if (env.EMAIL_API_KEY && !env.EMAIL_FROM) console.warn('[email] EMAIL_API_KEY is set but EMAIL_FROM is not; not sending');
    if (isLocal(env)) console.log(`[email] (not sent — no provider configured)\nTo: ${to}\nSubject: ${subject}\n\n${text}`);
    else console.log(`[email] not sent — no provider configured (subject: ${subject})`);
    return 'logged';
  }
  try {
    const body = { from: env.EMAIL_FROM, to: [to], subject, text };
    if (replyTo) body.reply_to = replyTo;
    const res = await fetch(env.EMAIL_API_URL || DEFAULT_API_URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.EMAIL_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      console.error(`[email] provider returned HTTP ${res.status}`);
      return 'failed';
    }
    return 'sent';
  } catch (err) {
    console.error('[email] send failed:', err && err.message);
    return 'failed';
  }
}

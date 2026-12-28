// POST /api/report-data  {state, huntCode?, year?, issue, explanation, source?, email?} → 201 {ok:true, id}
// "Report incorrect hunt data" (spec §59). Public; rate limited per IP. Linked to the
// account when signed in. Notifies SUPPORT_EMAIL when email sending is configured.
import { uuid } from '../_lib/crypto.js';
import { getDb, now } from '../_lib/db.js';
import { sendEmail } from '../_lib/email.js';
import { json, methods, readJson } from '../_lib/http.js';
import { rateLimit } from '../_lib/ratelimit.js';
import { getSession } from '../_lib/session.js';
import * as v from '../_lib/validate.js';

export const onRequest = methods({
  async POST(context) {
    const db = getDb(context.env);
    await rateLimit(context, 'report-data');
    const body = await readJson(context.request, 32 * 1024);
    const report = {
      state: v.stateSlug(body.state),
      huntCode: v.string(body.huntCode, 'huntCode', { max: 200, required: false }),
      year: v.integer(body.year, 'year', { min: 1990, max: 2100, required: false }),
      issue: v.string(body.issue, 'issue', { max: 200 }),
      explanation: v.string(body.explanation, 'explanation', { max: 5000, multiline: true }),
      source: v.httpUrl(body.source, 'source'),
      email: body.email == null || body.email === '' ? null : v.email(body.email),
    };
    const session = await getSession(context);
    const id = uuid();
    await db
      .prepare(
        `INSERT INTO data_reports (id, user_id, state, hunt_code, year, issue, explanation, source, email, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)`,
      )
      .bind(id, session ? session.user.id : null, report.state, report.huntCode, report.year, report.issue, report.explanation, report.source, report.email, now())
      .run();

    if (context.env.SUPPORT_EMAIL) {
      const text = [
        `Report ${id}`,
        `State: ${report.state}`,
        `Hunt code: ${report.huntCode || '—'}`,
        `Year: ${report.year ?? '—'}`,
        `Issue: ${report.issue}`,
        `Source: ${report.source || '—'}`,
        `Reply-to: ${report.email || (session ? session.user.email : '—')}`,
        '',
        report.explanation,
      ].join('\n');
      const send = sendEmail(context.env, {
        to: context.env.SUPPORT_EMAIL,
        subject: `[HuntPlan data report] ${report.state} ${report.huntCode || ''} ${report.year ?? ''}`.trim(),
        text,
        replyTo: report.email || undefined,
      });
      if (typeof context.waitUntil === 'function') context.waitUntil(send);
      else await send;
    }
    return json({ ok: true, id }, 201);
  },
});

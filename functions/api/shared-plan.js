// POST /api/shared-plan { token } → { plan }: what someone with a party plan's link sees (docs/PARTY-PLAN.md).
// Public, rate limited per IP. A POST, so the token is in no address and no server log; only its SHA-256 is stored.
// The plan is the one saved now, from this calendar year on, as sharedPlan() leaves it. 404 for a link that is unknown
// or turned off.
import { todayIn } from '../../public/js/deadlines-core.js';
import { sharedPlan } from '../../public/js/party-plan-core.js';
import { TOKEN_RE, sha256Hex } from '../_lib/crypto.js';
import { getDb, now, parseJsonColumn } from '../_lib/db.js';
import { HttpError, json, methods, readJson } from '../_lib/http.js';
import { LIMITS, rateLimit } from '../_lib/ratelimit.js';

Object.assign(LIMITS, { 'shared-plan': LIMITS['shared-plan'] || { limit: 60, windowSec: 600 } });

export const onRequest = methods({
  async POST(context) {
    const db = getDb(context.env);
    await rateLimit(context, 'shared-plan');
    const { token } = await readJson(context.request, 1024);
    const row = typeof token === 'string' && TOKEN_RE.test(token)
      ? await db.prepare('SELECT data FROM party_plans WHERE share_hash = ?').bind(await sha256Hex(token)).first()
      : null;
    const plan = row ? parseJsonColumn(row.data, null) : null;
    if (!plan) throw new HttpError(404, 'This link does not work. It may have been turned off or replaced.', { code: 'not_found' });
    // The year in the West, not UTC, which is a year ahead on the evening of December 31.
    const year = Number(todayIn('', new Date(now())).slice(0, 4));
    return json({ plan: sharedPlan(plan, year) }, 200, { 'cache-control': 'no-store' });
  },
});

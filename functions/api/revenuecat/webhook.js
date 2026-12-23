// POST /api/revenuecat/webhook — called by RevenueCat on purchase/renewal/cancel/expire/transfer.
// Auth: Authorization header must equal REVENUECAT_WEBHOOK_AUTH exactly.
// The event body is only used to find which customers changed; their entitlements
// are then re-read from the RevenueCat API (never trusted from the payload).
import { timingSafeEqual } from '../../_lib/crypto.js';
import { getDb } from '../../_lib/db.js';
import { refreshEntitlements } from '../../_lib/entitlements.js';
import { errorResponse, json, methods, readJson } from '../../_lib/http.js';
import { isRevenueCatConfigured } from '../../_lib/revenuecat.js';

function candidateIds(event) {
  const ids = new Set();
  const add = (v) => typeof v === 'string' && v && !v.startsWith('$RCAnonymousID') && v.length <= 100 && ids.add(v);
  add(event.app_user_id);
  add(event.original_app_user_id);
  for (const key of ['aliases', 'transferred_from', 'transferred_to']) {
    if (Array.isArray(event[key])) event[key].forEach(add);
  }
  return [...ids].slice(0, 20);
}

export const onRequest = methods({
  async POST(context) {
    const { env, request } = context;
    if (!env.REVENUECAT_WEBHOOK_AUTH) return errorResponse(503, 'Webhook not configured', { code: 'unconfigured' });
    const auth = request.headers.get('authorization') || '';
    if (!timingSafeEqual(auth, env.REVENUECAT_WEBHOOK_AUTH)) return errorResponse(401, 'Unauthorized', { code: 'unauthorized' });

    const db = getDb(env);
    const body = await readJson(request, 256 * 1024);
    const event = body.event && typeof body.event === 'object' ? body.event : null;
    if (!event) return json({ ok: true, updated: 0 });

    const ids = candidateIds(event);
    let updated = 0;
    for (const id of ids) {
      const user = await db.prepare('SELECT id FROM users WHERE id = ?').bind(id).first();
      if (!user) continue;
      if (isRevenueCatConfigured(env)) {
        try {
          await refreshEntitlements(env, user.id);
        } catch (err) {
          // Drop the cache so the next request re-reads RevenueCat; ask RevenueCat to retry.
          console.error('[webhook] refresh failed:', err && err.message);
          await db.prepare('DELETE FROM entitlement_cache WHERE user_id = ?').bind(user.id).run();
          return errorResponse(502, 'Entitlement refresh failed', { code: 'upstream' });
        }
      } else {
        await db.prepare('DELETE FROM entitlement_cache WHERE user_id = ?').bind(user.id).run();
      }
      updated++;
    }
    return json({ ok: true, updated });
  },
});

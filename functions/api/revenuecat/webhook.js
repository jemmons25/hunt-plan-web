// POST /api/revenuecat/webhook — called by RevenueCat on purchase/renewal/cancel/expire/transfer.
// Auth: Authorization header must equal REVENUECAT_WEBHOOK_AUTH exactly.
// The event body is only used to find which customers changed; their entitlements
// are then re-read from the RevenueCat API (never trusted from the payload).
// Linked app purchases (docs/APP-LINK.md): an event for an app customer ($RCAnonymousID:…) that is linked in
// app_links refreshes the account it is linked to. A TRANSFER away from a linked app customer (the app's Restore
// Purchases after a reinstall moves the purchase to the new install's anonymous ID) moves the link with it, so the
// website stays unlocked without asking the user to link again.
import { timingSafeEqual } from '../../_lib/crypto.js';
import { getDb, now } from '../../_lib/db.js';
import { refreshEntitlements } from '../../_lib/entitlements.js';
import { errorResponse, json, methods, readJson } from '../../_lib/http.js';
import { isAppCustomerId, isRevenueCatConfigured } from '../../_lib/revenuecat.js';

const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x && x.length <= 100) : []);

export function candidateIds(event) {
  const ids = new Set();
  const add = (v) => typeof v === 'string' && v && v.length <= 100 && ids.add(v);
  add(event.app_user_id);
  add(event.original_app_user_id);
  for (const key of ['aliases', 'transferred_from', 'transferred_to']) list(event[key]).forEach(add);
  return [...ids].slice(0, 20);
}

/**
 * TRANSFER from a linked app customer: link each anonymous app customer it went to (and that no account has
 * linked yet) to the same account. The old link stays; it simply shows as not active. Returns the user ids touched.
 */
async function followTransfer(db, event) {
  if (event.type !== 'TRANSFER') return [];
  const from = list(event.transferred_from).filter(isAppCustomerId).slice(0, 20);
  const to = list(event.transferred_to).filter(isAppCustomerId).slice(0, 20);
  if (!from.length || !to.length) return [];
  const touched = new Set();
  for (const oldId of from) {
    const link = await db.prepare('SELECT user_id, platform, state FROM app_links WHERE rc_app_user_id = ?').bind(oldId).first();
    if (!link) continue;
    const t = now();
    for (const newId of to) {
      await db
        .prepare(
          `INSERT INTO app_links (rc_app_user_id, user_id, platform, state, linked_at, last_checked_at, active, plan)
           VALUES (?, ?, ?, ?, ?, ?, 0, NULL) ON CONFLICT (rc_app_user_id) DO NOTHING`,
        )
        .bind(newId, link.user_id, link.platform, link.state, t, t)
        .run();
    }
    touched.add(link.user_id);
  }
  return [...touched];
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

    // Accounts affected: website customers by user id, app customers through app_links.
    const userIds = new Set(await followTransfer(db, event));
    for (const id of candidateIds(event)) {
      if (isAppCustomerId(id)) {
        const link = await db.prepare('SELECT user_id FROM app_links WHERE rc_app_user_id = ?').bind(id).first();
        if (link) userIds.add(link.user_id);
      } else {
        const user = await db.prepare('SELECT id FROM users WHERE id = ?').bind(id).first();
        if (user) userIds.add(user.id);
      }
    }

    let updated = 0;
    for (const userId of userIds) {
      if (isRevenueCatConfigured(env)) {
        try {
          await refreshEntitlements(env, userId);
        } catch (err) {
          // Drop the cache so the next request re-reads RevenueCat; ask RevenueCat to retry.
          console.error('[webhook] refresh failed:', err && err.message);
          await db.prepare('DELETE FROM entitlement_cache WHERE user_id = ?').bind(userId).run();
          return errorResponse(502, 'Entitlement refresh failed', { code: 'upstream' });
        }
      } else {
        await db.prepare('DELETE FROM entitlement_cache WHERE user_id = ?').bind(userId).run();
      }
      updated++;
    }
    return json({ ok: true, updated });
  },
});

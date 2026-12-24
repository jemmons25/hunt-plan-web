// /api/link-app — app purchases linked to a website account ("Use my Pro on the website", docs/APP-LINK.md).
//
//   GET    → { links: AppLink[] }
//   POST   { appUserId: "$RCAnonymousID:<32 hex>", state?: "oregon" | "OR" }
//          → 201/200 { ok, link: AppLink, moved, alreadyLinked, access }
//            400 invalid_id · 409 not_active · 409 too_many · 429 rate_limited · 502 upstream · 503 unconfigured
//   DELETE { ref } (or ?ref=) → { ok, access } · 404 not_found
//
// The app has no account: its RevenueCat customer is anonymous. POST asks RevenueCat (secret key, server side) for
// that customer and links it only if it holds an active entitlement that unlocks a state now. The link is kept
// after that, so renewals (and lapses) follow automatically through the 5-minute cache and the webhook.
// One app customer belongs to one account: linking it from another account moves it (the ID itself is the proof).
// Session required; CSRF (same-origin) is enforced by functions/_middleware.js for POST and DELETE.
import {
  appCustomerSummary, appLinkRef, entitlementMap, getAccess, listAppLinks, publicAppLink,
} from '../_lib/entitlements.js';
import { getDb, now } from '../_lib/db.js';
import { HttpError, json, methods, readJson } from '../_lib/http.js';
import { LIMITS, rateLimit } from '../_lib/ratelimit.js';
import { fetchSubscriber, isAppCustomerId, isRevenueCatConfigured } from '../_lib/revenuecat.js';
import { requireSession } from '../_lib/session.js';
import { STATES } from '../../src/states.mjs';

/** Most app purchases one account can link (phones, reinstalls, family devices). */
export const MAX_LINKS = 10;

// Buckets for this endpoint (kept here so the shared table in _lib/ratelimit.js needs no edit).
Object.assign(LIMITS, {
  'link-app-user': LIMITS['link-app-user'] || { limit: 10, windowSec: 3600 },
  'link-app-ip': LIMITS['link-app-ip'] || { limit: 30, windowSec: 3600 },
});

/** State slug from the app's `s` value: a slug ("oregon") or postal code ("OR"); unknown → null. */
export function normalizeState(value) {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  if (!v || v.length > 40) return null;
  const s = STATES.find((x) => x.slug === v || String(x.abbr || '').toLowerCase() === v);
  return s ? s.slug : null;
}

async function linkByRef(db, userId, ref) {
  const { results } = await db.prepare('SELECT * FROM app_links WHERE user_id = ?').bind(userId).all();
  for (const row of results || []) if ((await appLinkRef(row.rc_app_user_id)) === ref) return row;
  return null;
}

export const onRequest = methods({
  async GET(context) {
    const { user } = await requireSession(context);
    return json({ links: await listAppLinks(context.env, user.id) });
  },

  async POST(context) {
    const { env } = context;
    const { user } = await requireSession(context);
    await rateLimit(context, 'link-app-ip');
    await rateLimit(context, 'link-app-user', user.id);
    const body = await readJson(context.request);
    const rcId = typeof body.appUserId === 'string' ? body.appUserId.trim() : '';
    if (!isAppCustomerId(rcId)) {
      throw new HttpError(400, 'This app link is not valid. Open it again from the app.', { field: 'appUserId', code: 'invalid_id' });
    }
    const state = normalizeState(body.state);
    if (!isRevenueCatConfigured(env)) {
      throw new HttpError(503, 'Linking app purchases is not available right now.', { code: 'unconfigured' });
    }

    let subscriber;
    try {
      subscriber = await fetchSubscriber(env, rcId);
    } catch (err) {
      console.error('[link-app] RevenueCat lookup failed:', err && err.message);
      throw new HttpError(502, 'Your app purchase could not be checked right now. Please try again in a few minutes.', { code: 'upstream' });
    }
    const summary = appCustomerSummary(subscriber, entitlementMap(env));
    const db = getDb(env);
    const existing = await db.prepare('SELECT user_id FROM app_links WHERE rc_app_user_id = ?').bind(rcId).first();
    const mine = Boolean(existing && existing.user_id === user.id);
    const t = now();

    if (!summary.active) {
      if (mine) {
        await db
          .prepare('UPDATE app_links SET last_checked_at = ?, active = 0, plan = NULL WHERE rc_app_user_id = ?')
          .bind(t, rcId)
          .run();
      }
      throw new HttpError(409, 'No active subscription was found for this app. If you subscribed, open the app, tap Restore Purchases, then try again.', { code: 'not_active' });
    }

    if (!mine) {
      const count = await db.prepare('SELECT COUNT(*) AS n FROM app_links WHERE user_id = ?').bind(user.id).first('n');
      if (Number(count) >= MAX_LINKS) {
        throw new HttpError(409, `This account already has ${MAX_LINKS} linked app purchases. Unlink one on your account page first.`, { code: 'too_many' });
      }
    }

    // SQLite evaluates DO UPDATE expressions against the row as it was, so linked_at is kept for the same account
    // and reset when the ID moves to this account.
    const stmts = [
      db
        .prepare(
          `INSERT INTO app_links (rc_app_user_id, user_id, platform, state, linked_at, last_checked_at, active, plan)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?)
           ON CONFLICT (rc_app_user_id) DO UPDATE SET
             user_id = excluded.user_id,
             platform = COALESCE(excluded.platform, app_links.platform),
             state = COALESCE(excluded.state, app_links.state),
             linked_at = CASE WHEN app_links.user_id = excluded.user_id THEN app_links.linked_at ELSE excluded.linked_at END,
             last_checked_at = excluded.last_checked_at,
             active = 1,
             plan = excluded.plan`,
        )
        .bind(rcId, user.id, summary.platform, state, t, t, summary.plan),
    ];
    // The account it moved from must re-read RevenueCat, so its access drops at once.
    if (existing && !mine) stmts.push(db.prepare('DELETE FROM entitlement_cache WHERE user_id = ?').bind(existing.user_id));
    await db.batch(stmts);

    const access = await getAccess(env, user.id, { fresh: true });
    const row = await db.prepare('SELECT * FROM app_links WHERE rc_app_user_id = ?').bind(rcId).first();
    return json(
      { ok: true, link: await publicAppLink(row), moved: Boolean(existing && !mine), alreadyLinked: mine, access },
      mine ? 200 : 201,
    );
  },

  async DELETE(context) {
    const { env, request } = context;
    const { user } = await requireSession(context);
    let ref = new URL(request.url).searchParams.get('ref');
    if (!ref && (request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) {
      const body = await readJson(request);
      ref = typeof body.ref === 'string' ? body.ref : null;
    }
    if (!ref || !/^[0-9a-f]{16}$/.test(ref)) throw new HttpError(400, 'Choose a linked app to unlink.', { field: 'ref', code: 'invalid_ref' });
    const db = getDb(env);
    const row = await linkByRef(db, user.id, ref);
    if (!row) throw new HttpError(404, 'That linked app was not found on this account.', { code: 'not_found' });
    // Drop the cached union too, so a RevenueCat outage can't keep the unlinked purchase unlocked.
    await db.batch([
      db.prepare('DELETE FROM app_links WHERE rc_app_user_id = ? AND user_id = ?').bind(row.rc_app_user_id, user.id),
      db.prepare('DELETE FROM entitlement_cache WHERE user_id = ?').bind(user.id),
    ]);
    return json({ ok: true, access: await getAccess(env, user.id, { fresh: true }) });
  },
});

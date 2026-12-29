// POST /api/account/delete  {confirm:"DELETE"} → {ok:true, revenuecat}
// Real, permanent deletion (spec §51–52): every row belonging to the user is removed
// in one D1 transaction (explicit deletes + ON DELETE CASCADE), the RevenueCat
// customer record is deleted when a key is configured (a failure is logged and
// reported but local deletion still happens), and the session cookie is cleared.
// Linked app purchases (app_links) are unlinked; the apps' own RevenueCat customers are never deleted — they hold
// the subscription on the phone (deleteSubscriber also refuses $RCAnonymousID:… IDs). Only the website's own
// customer (App User ID = user id) is deleted.
// Deleting the account does NOT cancel an App Store / Google Play / web subscription —
// the user must cancel billing with the store; the response and UI should say so.
import { getDb } from '../../_lib/db.js';
import { HttpError, json, methods, readJson } from '../../_lib/http.js';
import { deleteSubscriber } from '../../_lib/revenuecat.js';
import { clearSessionCookie, requireSession } from '../../_lib/session.js';

export function deleteUserStatements(db, userId, email) {
  return [
    db.prepare('DELETE FROM plans WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM saved_hunts WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM hunter_profiles WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM western_profiles WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM party_prefs WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM party_plans WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM entitlement_cache WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM app_links WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM state_picks WHERE user_id = ?').bind(userId),
    // The use still counts toward the code's limit, but no longer points to this account.
    db.prepare('UPDATE promo_redemptions SET user_id = NULL WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM password_resets WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM data_reports WHERE user_id = ? OR email = ?').bind(userId, email),
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM users WHERE id = ?').bind(userId),
  ];
}

export const onRequest = methods({
  async POST(context) {
    const { user } = await requireSession(context);
    const db = getDb(context.env);
    const body = await readJson(context.request);
    if (body.confirm !== 'DELETE') {
      throw new HttpError(400, 'Type DELETE to confirm permanent account deletion', { field: 'confirm', code: 'confirm_required' });
    }
    const revenuecat = await deleteSubscriber(context.env, user.id);
    if (revenuecat === 'failed') console.error('[account] RevenueCat customer deletion failed; local account deleted anyway');
    await db.batch(deleteUserStatements(db, user.id, user.email));
    return json({ ok: true, revenuecat }, 200, { 'set-cookie': clearSessionCookie() });
  },
});

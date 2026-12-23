// GET /api/offerings → {configured, plans:[{id,title,price,period,states,storeProductId}]}
// Public. Never returns invented plans or prices: {configured:false, plans:[]} when unconfigured.
import { entitlementMap } from '../_lib/entitlements.js';
import { json, methods } from '../_lib/http.js';
import { getOfferings } from '../_lib/revenuecat.js';

export const onRequest = methods({
  async GET(context) {
    const result = await getOfferings(context.env, entitlementMap(context.env));
    const cache = result.configured ? 'public, max-age=300' : 'public, max-age=60';
    return json(result, 200, { 'cache-control': cache });
  },
});

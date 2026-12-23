// JSON 404 for unknown /api/* routes (instead of the HTML 404 page).
import { errorResponse } from '../_lib/http.js';

export function onRequest() {
  return errorResponse(404, 'Not found', { code: 'not_found' });
}

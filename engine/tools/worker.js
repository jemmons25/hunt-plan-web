// Module worker for the heavy My Hunt Plan advisor (buildAiPlanRows scans every hunt for every year, species and
// party combination; ~1 s for Oregon, ~3 s for Idaho on a laptop). It runs the same engine/tools code as the page,
// off the main thread so the page stays responsive. Messages:
//   { id, type: 'init', slug, records }  → { id, ok }
//   { id, type: 'plan', args }           → { id, ok, result: { rows, premiumConflict, years } }
import { createTools } from './index.js';

let tools = null;

self.onmessage = (event) => {
  const { id, type, slug, records, args } = event.data || {};
  try {
    if (type === 'init') {
      tools = createTools(slug, records);
      self.postMessage({ id, ok: !!tools });
      return;
    }
    if (type === 'plan') {
      if (!tools) throw new Error('not initialised');
      const r = tools.myHuntPlan(args);
      self.postMessage({ id, ok: true, result: { rows: r.rows, premiumConflict: r.premiumConflict, years: r.years } });
      return;
    }
    throw new Error(`unknown message ${type}`);
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err && err.message) || err) });
  }
};

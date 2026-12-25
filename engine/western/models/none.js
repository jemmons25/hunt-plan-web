// Copied from jemmons25/ORHUNTPLAN planner/models/none.js at 3c09833f8d1c8b64965d3998c6b0fb72bb476f6d by scripts/sync-western-planner.mjs. Do not edit here; re-run the sync.
// No points, random drawing (for example Idaho and New Mexico). Reads the agency's overall drawn figures;
// there is no point level to read and no year count.
import { makeModel, systemQuote } from './common.js';

export default makeModel('none', {
  usesPoints: false,
  describe(system, agency) {
    const q = systemQuote(system);
    return `No points: ${agency} draws without points${q ? ` ("${q.quote}")` : ''}. Your chance is the drawing's overall figure; there is nothing to build.`;
  },
});

// Hunt pages: the Idaho application-code and tag-quota lines (app commit 528d8fb puts them in each hunt's
// description, which the app shows under "Regulation Description"). The description stays paid; only these two lines
// are copied out, word for word.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyLines, huntPages } from '../src/hunt-pages.mjs';
import { stateData } from '../src/site-data.mjs';

test('applyLines copies only the application-code and tag-quota lines, word for word', () => {
  const description = [
    '1001 - Deer Controlled Hunt 1001',
    'Success Rate: 51%',
    'Application codes (IDFG): 2026 controlled hunt drawing, first period: 1001 | 2026 second drawing: 1001',
    'Tag quota (In plain words, by HuntPlan): IDFG issues 60 tags for this hunt by drawing.',
  ].join('\n');
  assert.deepEqual(applyLines({ description }), [
    ['Application codes (IDFG)', '2026 controlled hunt drawing, first period: 1001 | 2026 second drawing: 1001'],
    ['Tag quota (In plain words, by HuntPlan)', 'IDFG issues 60 tags for this hunt by drawing.'],
  ]);
  assert.deepEqual(applyLines({ description: 'Success Rate: 51%' }), []);
  assert.deepEqual(applyLines(null), []);
  assert.deepEqual(applyLines({}), []);
});

test('every Idaho hunt page shows its lines from the app; no page shows the paid description', () => {
  const hunts = new Map(stateData('idaho').hunts.map((h) => [String(h.huntCode), h]));
  const pages = huntPages().filter((p) => p.path.startsWith('idaho/hunts/') && p.path !== 'idaho/hunts/');
  assert.ok(pages.length > 0);
  for (const p of pages) {
    const m = /data-hunt-code="([^"]+)"/.exec(p.body);
    const h = m && hunts.get(m[1].replace(/&amp;/g, '&'));
    assert.ok(h, `${p.path}: hunt not found`);
    const lines = applyLines(h.details);
    assert.equal(lines.length, 2, `${p.path}: expected both lines in the app's description`);
    assert.ok(p.body.includes('Application codes and tag quota'), p.path);
    assert.ok(!/Success Rate:/.test(p.body), `${p.path}: paid description text leaked`);
  }
  for (const p of huntPages().filter((x) => x.path.startsWith('oregon/'))) assert.ok(!p.body.includes('Application codes and tag quota'), p.path);
});

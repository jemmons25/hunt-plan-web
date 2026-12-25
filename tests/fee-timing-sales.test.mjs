// A license or tag bought outside a drawing: data/fees says when it is charged, and never speaks of a draw.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { feeTiming } from '../public/js/costs.js';

const fees = (slug) => JSON.parse(readFileSync(new URL(`../data/fees/${slug}.json`, import.meta.url), 'utf8'));
const at = (slug, cost_id, draws, more = {}) => feeTiming(fees(slug), { cost_id, once_per_year: true, species: null, ...more }, draws);

test('New Mexico: the junior license is bought with a youth encouragement elk license, and paid with a draw application', () => {
  for (const id of ['NM-R-otc-junior-game-hunting-license', 'NM-NR-otc-junior-game-hunting-license']) {
    const sale = at('new-mexico', id, ['NM-YOUTH-ENCOURAGEMENT-ELK-2027']);
    assert.equal(sale.when, 'at purchase');
    assert.equal(sale.refundable, false);
    assert.match(sale.source.quote, /will not be refunded/);
    assert.equal(at('new-mexico', id, ['NM-DRAW2-BIG-GAME-2027']).when, 'with application');
  }
});

test('California: a general-zone deer tag is bought, a drawing tag is paid with the application', () => {
  const tag = { once_per_year: false, species: 'deer' };
  assert.equal(at('california', 'CA-2026-DEER-APP-RES', ['CA-DEER-UNRESTRICTED-2026'], tag).when, 'at purchase');
  assert.equal(at('california', 'CA-2026-DEER-APP-RES', ['CA-BGD-DEER-2026'], tag).when, 'with application');
});

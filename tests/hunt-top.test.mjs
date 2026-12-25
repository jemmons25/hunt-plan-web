import test from 'node:test';
import assert from 'node:assert/strict';
import { actionRow, appHuntNumber, checkedLine, drawFor, huntNumber, numberLine } from '../src/hunt-top.mjs';
import { deadlineTiles } from '../src/charts-huntpage.mjs';
import { residencyHere } from '../public/js/hunt-top.js';
import { COST_STATES } from '../src/costs-data.mjs';
import { APPLY_LINKS } from '../src/agency-links.mjs';

test('official hunt number: only when the agency prints one', () => {
  assert.equal(huntNumber({ hunt_id: '2001' }).number, '2001');
  assert.equal(huntNumber({ hunt_id: 'BER-1-100-Y2027', features: { agency_hunt_id: 'BER-1-100' } }).number, 'BER-1-100');
  assert.equal(huntNumber({ hunt_id: 'BE004U1A-4', features: { parent_hunt_code: 'BE004U1A' } }).number, 'BE004U1A');
  assert.ok(huntNumber({ hunt_id: 'NM-OTC-BEAR-Z1-A', features: { agency_hunt_id: null } }).none);
  assert.ok(huntNumber({ hunt_id: '100-general-elk-1', features: { hunt_id_made_here: true } }).none);
  assert.equal(huntNumber({ hunt_id: '001-GEN' }).label, '001-GEN');
  assert.equal(appHuntNumber('121M').number, '121M');
  assert.equal(appHuntNumber('GEN-RD').number, undefined);
  for (const n of [{ label: 'X', none: true }, { label: 'X' }]) assert.doesNotMatch(numberLine(n), /Official/);
  assert.match(numberLine({ number: '<b>' }), /&lt;b&gt;/);
});

test('deadline by residency: one tile when the same, two when they differ', () => {
  const r = { draw_id: 'r', draw: 'Resident draw', residency: 'R', apply_close: { date: '2027-06-01' } };
  const nr = { draw_id: 'n', draw: 'Nonresident draw', residency: 'NR', apply_close: { date: '2027-02-02' } };
  const both = { ...r, residency: 'both' };
  const of = (list) => (x) => list.filter((d) => drawFor(d, x));
  assert.equal(deadlineTiles(of([both]), '2027-01-01').length, 1);
  const two = deadlineTiles(of([r, nr]), '2027-01-01');
  assert.deepEqual(two.map((t) => t && t.res), ['R', 'NR']);
  assert.match(JSON.stringify(two[0]), /2027-06-01/);
  assert.match(JSON.stringify(two[1]), /2027-02-02/);
});

test('residency: the hunter’s home state decides, else the last choice', () => {
  const p = { hunters: [{ home_state: 'MT' }] };
  assert.equal(residencyHere('MT', p, 'NR'), 'R');
  assert.equal(residencyHere('ID', p, 'R'), 'NR');
  assert.equal(residencyHere('ID', null, 'NR'), 'NR');
  assert.equal(residencyHere('ID', { hunters: [{ home_state: null }] }, 'junk'), null);
});

test('buttons: Apply or Buy, escaped, a link to the agency in all 12 states', () => {
  assert.equal(COST_STATES.length, 12);
  for (const slug of COST_STATES) assert.match(APPLY_LINKS[slug], /^https:\/\//, slug);
  const row = actionRow({ slug: 'montana', st: 'MT', huntId: 'w:montana:"x', record: 'MT:x:elk', agency: 'FWP', draw: false, regs: { url: 'https://a.gov/r.pdf', page: 12 } });
  assert.match(row, /Buy on FWP/);
  assert.match(row, /r\.pdf#page=12/);
  assert.match(row, /w:montana:&quot;x/);
  for (const k of ['save', 'compare', 'plan']) assert.match(row, new RegExp(`data-do="${k}"`));
  assert.match(checkedLine('Dec 4, 2026', [{ url: 'https://a.gov', title: 'Regs', page: 3, year: 2026 }]), /Last checked Dec 4, 2026.*page 3, 2026/);
});

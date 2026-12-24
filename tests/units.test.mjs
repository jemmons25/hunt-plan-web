// The unit pages', unit map's and video gallery's figures (src/charts-units.mjs, map-pages.mjs, unit-pages.mjs, video-pages.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { huntBin, huntBins, huntYearDay, landCompare, monthRuns, pctBin, printedPrivate, publicPct, seasonPicture, unitHuntCodes } from '../src/charts-units.mjs';
import { pages as mapPages, stateRegions, unitAreaMap } from '../src/map-pages.mjs';
import { unitPages } from '../src/unit-pages.mjs';
import { videoPages } from '../src/video-pages.mjs';
import { stateCtx } from '../src/hunt-common.mjs';

const day = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86400000;
const units = unitPages();
const page = (list, path) => list.find((p) => p.path === path).body;

test('hunt bins: every count up to the largest is in exactly one group, none in its own', () => {
  for (const max of [1, 5, 15, 31]) {
    const bins = huntBins(max);
    assert.equal(bins.length, 6);
    assert.equal(huntBin(bins, 0), '0');
    for (let n = 1; n <= max; n++) assert.equal(bins.filter((b) => n >= b.from && n <= b.to).length, 1, `${n} of ${max}`);
  }
  assert.deepEqual([0, 19.99, 20, 80, 100, null].map(pctBin), ['0', '0', '1', '4', '4', 'x']);
});

test('season days: the hunting year starts July 1 and Feb 29 counts as Feb 28', () => {
  assert.deepEqual(['2026-07-01', '2026-08-01', '2026-12-31', '2027-01-01', '2028-02-29', '2027-06-30'].map((d) => huntYearDay(day(d))), [0, 31, 183, 184, 242, 364]);
  assert.equal(monthRuns([4, 5, 8, 9, 10]), 'Aug to Oct, Apr to May');
  assert.equal(monthRuns([12, 1, 7]), 'Jul, Dec to Jan');
});

test('season picture: one line for each of the unit’s hunts with dates, the rest named as left out', () => {
  for (const state of ['oregon', 'idaho']) {
    const ctx = stateCtx(state);
    for (const u of [...ctx.units, ...ctx.deerAreas]) {
      const codes = unitHuntCodes(ctx, u);
      const html = seasonPicture(ctx, codes);
      if (!html) continue;
      const lanes = (html.match(/class="sp-lane"/g) || []).length;
      const left = Number((html.match(/(\d+) hunts? with no season dates/) || [0, 0])[1]);
      assert.equal(lanes + left, codes.length, `${state} ${u.code}`);
      for (const m of html.matchAll(/left:([\d.]+)%;width:([\d.]+)%/g)) assert.ok(Number(m[1]) + Number(m[2]) <= 100.02);
    }
  }
});

test('Idaho: no public-land percent anywhere, private land exactly as IDFG prints it', () => {
  const ctx = stateCtx('idaho');
  for (const u of ctx.units) {
    const row = (u.landOwnership || [])[0];
    assert.equal(publicPct(row), null);
    const p = printedPrivate(row);
    const line = row.idfg_land_by_manager.find((m) => /^private/i.test(m.manager));
    assert.equal(p ? p.printed : null, line && row.idfg_land_by_manager_usable ? line.printed : null, u.code);
  }
  assert.match(page(units, 'idaho/units/'), /IDFG publishes no public-land percent/);
  assert.doesNotMatch(page(units, 'idaho/units/'), /name="pmin"|% public|known public land/);
  assert.match(page(mapPages(), 'idaho/map/'), /IDFG publishes no public-land percent/);
});

test('unit list cards carry the unit’s own hunt count and land figure', () => {
  for (const state of ['oregon', 'idaho']) {
    const ctx = stateCtx(state);
    const cards = page(units, `${state}/units/`).split('<li data-n="').slice(1);
    const all = [...ctx.units, ...ctx.deerAreas];
    assert.equal(cards.length, all.length);
    all.forEach((u, i) => {
      assert.equal(Number(cards[i].split('"')[0]), unitHuntCodes(ctx, u).length, u.code);
      const pub = publicPct(u.landOwnership[0]);
      if (pub !== null) assert.ok(cards[i].includes(`data-p="${pub}"`), u.code);
    });
  }
});

test('land comparison counts only the units with a higher or lower figure', () => {
  const ctx = stateCtx('oregon');
  const top = [...ctx.units].sort((a, b) => publicPct(b.landOwnership[0]) - publicPct(a.landOwnership[0]))[0];
  assert.match(landCompare(ctx, top), new RegExp(`than ${ctx.units.length - 1} of the other ${ctx.units.length - 1} Oregon units`));
});

test('map legend: each group’s count is the units in it, and every unit is in one group', { skip: !stateRegions('oregon') && 'no boundary files' }, () => {
  for (const state of ['oregon', 'idaho']) {
    const n = stateRegions(state).filter((r) => r.role === 'unit').length;
    const body = page(mapPages(), `${state}/map/`);
    const blocks = [...body.matchAll(/<div class="lg-block lg-(\w+) lg-units">([\s\S]*?)<p class="small">/g)];
    assert.ok(blocks.length >= 2);
    for (const [, id, html] of blocks) assert.equal([...html.matchAll(/class="lg-n">(\d+)/g)].reduce((t, m) => t + Number(m[1]), 0), n, `${state} ${id}`);
  }
});

test('unit close-up map: the unit once, its neighbors as links to their own pages', { skip: !stateRegions('oregon') && 'no boundary files' }, () => {
  const u = stateCtx('oregon').unitByCode.get('46');
  const html = unitAreaMap('oregon', u);
  assert.equal((html.match(/class="ua-me"/g) || []).length, 1);
  assert.ok(!html.includes(`<a href="/${u.path}"`));
  assert.ok((html.match(/<a href="\/oregon\/units\//g) || []).length >= 3);
  assert.equal(unitAreaMap('oregon', { kind: 'unit', code: 'NOPE' }), '');
});

test('videos: every tour once, nothing plays or loads by itself, none claimed for Idaho', () => {
  const ctx = stateCtx('oregon');
  const body = page(videoPages(), 'oregon/videos/');
  assert.equal((body.match(/<li class="vid"/g) || []).length, ctx.videos.size);
  assert.equal((body.match(/<img [^>]*loading="lazy"[^>]*width="640" height="360"/g) || []).length, [...ctx.videos.values()].filter((v) => v.posterUrl).length);
  assert.ok(!/<video/.test(body));
  const unit = page(units, stateCtx('oregon').unitByCode.get('46').path);
  assert.ok(/<video controls preload="none"/.test(unit) && !/autoplay/.test(unit));
  assert.ok(!units.some((p) => p.path.startsWith('idaho/') && /<video/.test(p.body)));
});

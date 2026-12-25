// Shapefile polygons → simplified shapes whose neighbours still meet (scripts/build-map-data.mjs).
// Every line between two junctions is thinned once and used by the units on both sides, so no gap or overlap can
// open between them. Coordinates stay in the file's own projected system.

/** Polygon records of a .shp file: [[ring, ...], ...], ring = [[x, y], ...] without the repeated last point. */
export function readShpPolygons(buf) {
  if (buf.readInt32BE(0) !== 9994) throw new Error('not a shapefile');
  const out = [];
  let p = 100;
  while (p + 8 <= buf.length) {
    const len = buf.readInt32BE(p + 4) * 2;
    p += 8;
    const type = buf.readInt32LE(p);
    if (type === 0) out.push([]);
    else if (type === 5 || type === 15 || type === 25) {
      const parts = buf.readInt32LE(p + 36);
      const points = buf.readInt32LE(p + 40);
      const starts = Array.from({ length: parts }, (_, i) => buf.readInt32LE(p + 44 + 4 * i));
      const at = p + 44 + 4 * parts;
      out.push(starts.map((s, i) => {
        const end = i + 1 < parts ? starts[i + 1] : points;
        const ring = [];
        for (let k = s; k < end - 1; k++) ring.push([buf.readDoubleLE(at + 16 * k), buf.readDoubleLE(at + 16 * k + 8)]);
        return ring;
      }));
    } else throw new Error(`shape type ${type} is not a polygon`);
    p += len;
  }
  return out;
}

/** Rows of a .dbf table as objects of trimmed text. */
export function readDbf(buf) {
  const n = buf.readUInt32LE(4);
  const head = buf.readUInt16LE(8);
  const size = buf.readUInt16LE(10);
  const fields = [];
  for (let p = 32; buf[p] !== 13; p += 32) fields.push([buf.toString('latin1', p, p + 11).replace(/\0.*$/s, ''), buf[p + 16]]);
  return Array.from({ length: n }, (_, i) => {
    let q = head + i * size + 1;
    return Object.fromEntries(fields.map(([name, len]) => [name, buf.toString('latin1', q, (q += len)).trim()]));
  });
}

export function ringArea(r) {
  let a = 0;
  const [ox, oy] = r[0];
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - ox) * (r[i][1] - oy) - (r[i][0] - ox) * (r[j][1] - oy);
  return a / 2;
}
/** Area of a shape: outer rings and holes wind opposite ways. */
export const shapeArea = (rings) => Math.abs(rings.reduce((a, r) => a + ringArea(r), 0));

const key = (p) => `${p[0]},${p[1]}`;

function thin(pts, tol) {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a];
    const dx = pts[b][0] - ax;
    const dy = pts[b][1] - ay;
    const L = dx * dx + dy * dy;
    let best = tol;
    let bi = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0] - ax;
      const py = pts[i][1] - ay;
      const t = L ? Math.max(0, Math.min(1, (px * dx + py * dy) / L)) : 0;
      const d = Math.hypot(px - t * dx, py - t * dy);
      if (d > best) [best, bi] = [d, i];
    }
    if (bi > 0) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/**
 * shapes: [[ring, ...], ...]. grid: output step in map units. tol: how far a line may move. snap: vertices this close
 * are one vertex. minRing: drop rings smaller than this area (slivers), counted in `dropped`.
 * → { shapes (grid integers), arcs, sharedArcs, dropped }
 */
export function simplifyShared(shapes, { grid, tol, snap = 1, minRing = 0 }) {
  // Snap to a fine mesh first so both sides of a border use the same vertices.
  let dropped = 0;
  const snapped = shapes.map((rings) => rings.map((r) => {
    const out = [];
    for (const [x, y] of r) {
      const p = [Math.round(x / snap) * snap, Math.round(y / snap) * snap];
      const l = out[out.length - 1];
      if (!l || l[0] !== p[0] || l[1] !== p[1]) out.push(p);
    }
    while (out.length > 1 && key(out[0]) === key(out[out.length - 1])) out.pop();
    return out;
  }).filter((r) => {
    if (r.length >= 3 && Math.abs(ringArea(r)) >= minRing) return true;
    dropped += 1;
    return false;
  }));
  // A junction is a vertex with more than two different neighbours over all rings.
  const near = new Map();
  for (const rings of snapped) for (const r of rings) r.forEach((p, i) => {
    const k = key(p);
    if (!near.has(k)) near.set(k, new Set());
    near.get(k).add(key(r[(i + 1) % r.length])).add(key(r[(i + r.length - 1) % r.length]));
  });
  const cache = new Map();
  let shared = 0;
  const arc = (pts) => {
    const fwd = pts.map(key).join(' ');
    const back = [...pts].reverse();
    const bwd = back.map(key).join(' ');
    const flip = bwd < fwd;
    const id = flip ? bwd : fwd;
    if (cache.has(id)) shared += 1;
    else cache.set(id, thin(flip ? back : pts, tol).map(([x, y]) => [Math.round(x / grid), Math.round(y / grid)]));
    const got = cache.get(id);
    return flip ? [...got].reverse() : got;
  };
  const out = snapped.map((rings) => rings.map((r) => {
    let cuts = r.map((p, i) => (near.get(key(p)).size > 2 ? i : -1)).filter((i) => i >= 0);
    if (cuts.length < 2) {
      // An island or a hole: cut at its lowest vertex and the one farthest from it, the same from either side.
      let a = cuts[0] ?? 0;
      if (!cuts.length) r.forEach((p, i) => { if (p[0] < r[a][0] || (p[0] === r[a][0] && p[1] < r[a][1])) a = i; });
      let b = a;
      let far = -1;
      r.forEach((p, i) => { const d = Math.hypot(p[0] - r[a][0], p[1] - r[a][1]); if (d > far) [far, b] = [d, i]; });
      cuts = [a, b].sort((x, y) => x - y);
    }
    const ring = [];
    cuts.forEach((c, i) => {
      const end = cuts[(i + 1) % cuts.length];
      const pts = [];
      for (let k = c; ; k = (k + 1) % r.length) { pts.push(r[k]); if (k === end && pts.length > 1) break; }
      for (const p of arc(pts).slice(0, -1)) {
        const l = ring[ring.length - 1];
        if (!l || l[0] !== p[0] || l[1] !== p[1]) ring.push(p);
      }
    });
    while (ring.length > 1 && key(ring[0]) === key(ring[ring.length - 1])) ring.pop();
    return ring;
  }).filter((r) => { if (r.length >= 3 && ringArea(r)) return true; dropped += 1; return false; }));
  return { shapes: out, arcs: cache.size, sharedArcs: shared, dropped };
}

/** Pairs of edges of one shape that cross (not just touch at a vertex). */
export function selfCrossings(rings) {
  const edges = rings.flatMap((r) => r.map((p, i) => [p, r[(i + 1) % r.length]]))
    .map(([a, b]) => ({ a, b, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]) }))
    .sort((e, f) => e.x0 - f.x0);
  const side = (a, b, p) => Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
  const out = [];
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    for (let j = i + 1; j < edges.length && edges[j].x0 <= e.x1; j++) {
      const f = edges[j];
      if (f.y0 > e.y1 || f.y1 < e.y0) continue;
      if (side(e.a, e.b, f.a) * side(e.a, e.b, f.b) < 0 && side(f.a, f.b, e.a) * side(f.a, f.b, e.b) < 0) out.push([e.a, e.b, f.a, f.b]);
    }
  }
  return out;
}

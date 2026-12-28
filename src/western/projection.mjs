// From the state maps' own coordinates to web Mercator, the projection the detailed map's background uses.
// Formulas: Snyder, "Map Projections: A Working Manual" (USGS Professional Paper 1395), on the GRS80 ellipsoid.
// NAD83 is taken as WGS84, which is about a metre off. Checked against PROJ in tests/unit-view.test.mjs.

const A = 6378137;
const F = 1 / 298.257222101;
const E2 = F * (2 - F);
const E = Math.sqrt(E2);
const rad = Math.PI / 180;

// t, m and q of Snyder (15-9, 14-15, 3-12)
const tOf = (p) => Math.tan(Math.PI / 4 - p / 2) / ((1 - E * Math.sin(p)) / (1 + E * Math.sin(p))) ** (E / 2);
const mOf = (p) => Math.cos(p) / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
const qOf = (p) => { const s = Math.sin(p); return (1 - E2) * (s / (1 - E2 * s * s) - Math.log((1 - E * s) / (1 + E * s)) / (2 * E)); };
const again = (start, next) => { let p = start; for (let i = 0; i < 12; i += 1) p = next(p); return p; };

/** Transverse Mercator → [longitude, latitude] in degrees. */
function tm({ lat0 = 0, lon0, k, x0, y0 }) {
  const arc = (p) => A * ((1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256) * p - ((3 * E2) / 8 + (3 * E2 ** 2) / 32 + (45 * E2 ** 3) / 1024) * Math.sin(2 * p) + ((15 * E2 ** 2) / 256 + (45 * E2 ** 3) / 1024) * Math.sin(4 * p) - ((35 * E2 ** 3) / 3072) * Math.sin(6 * p));
  const ep2 = E2 / (1 - E2);
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  return (x, y) => {
    const mu = (arc(lat0 * rad) + (y - y0) / k) / (A * (1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256));
    const p = mu + ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) + ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) + ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) + ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
    const w = 1 - E2 * Math.sin(p) ** 2;
    const [c, t, n, r] = [ep2 * Math.cos(p) ** 2, Math.tan(p) ** 2, A / Math.sqrt(w), (A * (1 - E2)) / w ** 1.5];
    const d = (x - x0) / (n * k);
    const lat = p - ((n * Math.tan(p)) / r) * (d ** 2 / 2 - ((5 + 3 * t + 10 * c - 4 * c * c - 9 * ep2) * d ** 4) / 24 + ((61 + 90 * t + 298 * c + 45 * t * t - 252 * ep2 - 3 * c * c) * d ** 6) / 720);
    const lon = (d - ((1 + 2 * t + c) * d ** 3) / 6 + ((5 - 2 * c + 28 * t - 3 * c * c + 8 * ep2 + 24 * t * t) * d ** 5) / 120) / Math.cos(p);
    return [lon0 + lon / rad, lat / rad];
  };
}

/** Lambert conformal conic with two standard parallels. unit: metres in one unit of x and y. */
function lcc({ lat0, lon0, lat1, lat2, x0, y0, unit = 1 }) {
  const [p1, p2] = [lat1 * rad, lat2 * rad];
  const n = Math.log(mOf(p1) / mOf(p2)) / Math.log(tOf(p1) / tOf(p2));
  const f = mOf(p1) / (n * tOf(p1) ** n);
  const r0 = A * f * tOf(lat0 * rad) ** n;
  return (X, Y) => {
    const [x, y] = [X * unit - x0, r0 - (Y * unit - y0)];
    const t = (Math.sign(n) * Math.hypot(x, y) / (A * f)) ** (1 / n);
    const p = again(Math.PI / 2 - 2 * Math.atan(t), (q) => Math.PI / 2 - 2 * Math.atan(t * ((1 - E * Math.sin(q)) / (1 + E * Math.sin(q))) ** (E / 2)));
    return [lon0 + Math.atan2(x, y) / n / rad, p / rad];
  };
}

/** Albers equal-area conic. */
function albers({ lat0, lon0, lat1, lat2, x0 = 0, y0 = 0 }) {
  const [p1, p2] = [lat1 * rad, lat2 * rad];
  const n = (mOf(p1) ** 2 - mOf(p2) ** 2) / (qOf(p2) - qOf(p1));
  const c = mOf(p1) ** 2 + n * qOf(p1);
  const r0 = (A * Math.sqrt(c - n * qOf(lat0 * rad))) / n;
  return (X, Y) => {
    const [x, y] = [X - x0, r0 - (Y - y0)];
    const q = (c - ((x * x + y * y) * n * n) / (A * A)) / n;
    const p = again(Math.asin(q / 2), (v) => { const s = Math.sin(v); return v + ((1 - E2 * s * s) ** 2 / (2 * Math.cos(v))) * (q / (1 - E2) - s / (1 - E2 * s * s) + Math.log((1 - E * s) / (1 + E * s)) / (2 * E)); });
    return [lon0 + Math.atan2(x, y) / n / rad, p / rad];
  };
}

const utm = (zone) => tm({ lon0: zone * 6 - 183, k: 0.9996, x0: 500000, y0: 0 });

/** EPSG code → (x, y) → [longitude, latitude]. */
export const TO_LONLAT = {
  2855: lcc({ lat0: 47, lon0: -(120 + 50 / 60), lat1: 48 + 44 / 60, lat2: 47.5, x0: 500000, y0: 0 }),
  2992: lcc({ lat0: 41.75, lon0: -120.5, lat1: 43, lat2: 45.5, x0: 400000, y0: 0, unit: 0.3048 }),
  3310: albers({ lat0: 0, lon0: -120, lat1: 34, lat2: 40.5, y0: -4000000 }),
  3338: albers({ lat0: 50, lon0: -154, lat1: 55, lat2: 65 }),
  8826: tm({ lat0: 42, lon0: -114, k: 0.9996, x0: 2500000, y0: 1200000 }),
  26911: utm(11),
  26912: utm(12),
  26913: utm(13),
  32100: lcc({ lat0: 44.25, lon0: -109.5, lat1: 49, lat2: 45, x0: 600000, y0: 0 }),
};

/** The whole web Mercator world is WORLD units wide, so a tile at zoom z is WORLD / 2 ** z. One unit is under 10 m. */
export const WORLD = 2 ** 22;

/** Longitude and latitude → web Mercator units, y down. Longitudes past the date line run on west, so Alaska stays whole. */
export function mercator([lon, lat]) {
  const s = Math.sin(lat * rad);
  return [((lon > 0 ? lon - 360 : lon) / 360 + 0.5) * WORLD, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD];
}

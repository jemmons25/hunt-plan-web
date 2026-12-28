#!/usr/bin/env python3
"""Step 1 of the western unit maps: download each state agency's own boundary layers and write one plain file per state
for scripts/build-map-data.mjs (step 2). Run by hand when an agency changes its boundaries; see docs/YEARLY-UPDATE.md.

    pip install pyogrio shapely pyproj
    python3 scripts/fetch-map-layers.py <work folder> <app repo folder> [state ...]

Downloads are kept in <work folder>/raw, so delete that folder to read the agencies again. The app repo folder is only
used for Utah, whose hunt tables name each hunt's boundary number (extra.boundary_pieces).
Nothing is drawn or guessed here: every outline is the agency's, and a unit named twice is joined into one.
"""
import datetime, hashlib, json, os, re, sys, time, urllib.parse, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pyogrio
import shapely
from shapely.geometry import MultiPolygon, Polygon

ARC = 'arcgis/rest/services/'
NM = f'https://services2.arcgis.com/CjbW1bVhK4dB3WOa/{ARC}NMDGF_Game_Management_Units_I_E__v2_WFL1/FeatureServer/0'
AZ = f'https://services2.arcgis.com/os1CphwIyxBDDUGn/{ARC}Game_Management_Units/FeatureServer/0'
NV = f'https://services.arcgis.com/RyxlXSfFi87rAosq/{ARC}NDOW_Hunt_Units/FeatureServer/0'
UT = 'https://dwrmapserv.utah.gov/dwrarcgis/rest/services/hunt/HUNT_BOUNDARY_KML/MapServer/0'
WA = f'https://geodataservices.wdfw.wa.gov/{ARC}MapServices/LocatorsWM/MapServer/'
MT = f'https://fwp-gis.mt.gov/{ARC}admbnd/huntingDistricts/MapServer/'
WY = f'https://services6.arcgis.com/cWzdqIyxbijuhPLw/{ARC}'
ID = 'https://gisportal-idfg.idaho.gov/hosting/rest/services/Hunting/MapServer/3'
OR = f'https://nrimp.dfw.state.or.us/{ARC}'
ITEM = 'https://www.arcgis.com/sharing/rest/content/items/%s/data'
CA = 'https://filelib.wildlife.ca.gov/Public/BDB/GIS/BIOS/Public_Datasets/%s00_%s99/%s.zip'

WORK, APP = sys.argv[1], sys.argv[2]
RAW = os.path.join(WORK, 'raw')
os.makedirs(RAW, exist_ok=True)


def ask(url, data=None):
    body = urllib.parse.urlencode(data).encode() if data else None
    for i in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, body, {'User-Agent': 'Mozilla/5.0'}), timeout=170) as r:
                got = r.read()
            if data:
                got = json.loads(got)
                if 'error' in got:
                    raise RuntimeError(str(got['error'])[:300])
            return got
        except Exception as e:  # noqa: BLE001 - tried again, then raised
            err = e
            time.sleep(3 * (i + 1))
    raise err


def service(key, url, crs):
    """Every feature of one layer of an agency's map service."""
    path = os.path.join(RAW, f'{key}.json')
    if not os.path.exists(path):
        meta = ask(url, {'f': 'json'})
        ids = sorted(ask(url + '/query', {'where': '1=1', 'returnIdsOnly': 'true', 'f': 'json'})['objectIds'])
        feats = []
        for i in range(0, len(ids), 20):
            got = ask(url + '/query', {'objectIds': ','.join(map(str, ids[i:i + 20])), 'outFields': '*', 'outSR': crs, 'geometryPrecision': 1, 'f': 'json'})
            feats += got['features']
        if len(feats) != len(ids):
            raise RuntimeError(f'{key}: {len(feats)} of {len(ids)} features')
        edit = meta.get('editingInfo') or {}
        with open(path, 'w') as f:
            json.dump({'url': url, 'sr': crs, 'name': meta['name'], 'edited': edit.get('dataLastEditDate') or edit.get('lastEditDate'), 'features': feats}, f)
    d = json.load(open(path))
    if d['sr'] != crs or d['url'] != url:
        raise RuntimeError(f'{key}: the kept download is of another layer')
    # Rings in one feature are split into outer rings and holes by even-odd overlap, whatever their order.
    rows = [(f['attributes'], polygon(f['geometry']['rings'])) for f in d['features'] if f.get('geometry')]
    if len(rows) != len(d['features']):
        print(f'  {key}: {len(d["features"]) - len(rows)} features have no outline')
    edited = d['edited'] and datetime.datetime.fromtimestamp(d['edited'] / 1000, datetime.timezone.utc).strftime('%Y-%m-%d')
    return rows, {'url': url, 'edited': edited, 'crs': crs, **stamp(path)}


def polygon(rings):
    # Esri rings: outer ones run clockwise, holes the other way.
    outer = shapely.union_all([shapely.make_valid(Polygon(r)) for r in rings if len(r) > 3 and not shapely.LinearRing(r).is_ccw])
    holes = [shapely.make_valid(Polygon(r)) for r in rings if len(r) > 3 and shapely.LinearRing(r).is_ccw]
    return outer.difference(shapely.union_all(holes)) if holes else outer


def stamp(path):
    with open(path, 'rb') as f:
        digest = hashlib.sha256(f.read()).hexdigest()
    return {'retrieved': datetime.datetime.fromtimestamp(os.path.getmtime(path), datetime.timezone.utc).strftime('%Y-%m-%d'), 'sha256': digest}


def archive(name, url, inner):
    """One layer of a zip file (shapefile or file geodatabase)."""
    path = os.path.join(RAW, f'{name}.zip')
    if not os.path.exists(path):
        got = ask(url)
        with open(path, 'wb') as f:
            f.write(got)
    zipfile.ZipFile(path).testzip()
    names = zipfile.ZipFile(path).namelist()
    member = next(m for m in names if re.search(inner, m))
    member = member[:member.index('.gdb') + 4] if '.gdb' in member else member
    layer = name if member.endswith('.gdb') else None
    info = pyogrio.read_info(f'/vsizip/{path}/{member}', layer=layer)
    meta, _, geom, data = pyogrio.raw.read(f'/vsizip/{path}/{member}', layer=layer, force_2d=True)
    cols = dict(zip(meta['fields'], data))
    rows = [({k: (v[i].item() if hasattr(v[i], 'item') else v[i]) for k, v in cols.items()}, shapely.make_valid(g)) for i, g in enumerate(shapely.from_wkb(geom))]
    return rows, {'url': url, 'file': os.path.basename(member), 'crs': int(info['crs'].split(':')[1]), **stamp(path)}


def polygons(g):
    if g.geom_type == 'Polygon':
        return [g]
    return [p for x in getattr(g, 'geoms', []) for p in polygons(x)]


def rings(g):
    """[[x, y], ...] rings without the repeated last point: outer rings one way, holes the other."""
    out = []
    for p in polygons(g):
        p = shapely.geometry.polygon.orient(p, 1.0)
        for r in [p.exterior, *p.interiors]:
            out.append(np.round(np.asarray(r.coords)[:-1, :2], 1).tolist())
    return out


def layer(key, label, got, name, *, species=None, only=None, title, dated, acres=None, skip=lambda a: False, short=None, names=None, groups=None):
    """name: attributes -> unit name as the hunts print it. acres: attributes -> the agency's own acres, to check ours."""
    rows, src = got
    by, said = {}, {}
    for a, g in rows:
        if skip(a):
            continue
        for n in (lambda x: x if isinstance(x, list) else [x])(name(a)):
            by.setdefault(n, []).append(g)
            if acres:
                said[n] = said.get(n, 0) + acres(a)
    units = []
    for n, gs in by.items():
        g = gs[0] if len(gs) == 1 else shapely.union_all(gs)
        ours = g.area / 4046.8564224
        if acres and abs(ours / said[n] - 1) > 0.02:
            print(f'  {key} {n}: {ours:,.0f} acres here, {said[n]:,.0f} in the agency table')
        units.append({'id': n, **({'short': short(n)} if short else {}), 'acres': round(ours), 'rings': rings(g)})
    print(f'  {key}: {len(units)} units, {src.get("edited") or ""}')
    return {'key': key, 'label': label, 'species': species, 'only': only, 'title': title, 'dated': dated(src) if callable(dated) else dated, **src, 'groups': groups or {}, 'units': units}, [g for _, g in rows]


long = lambda d: datetime.date.fromisoformat(d).strftime('%B %-d, %Y')
changed = lambda src: f'last changed by the agency {long(src["edited"])}'
field = lambda k: lambda a: str(a[k]).strip()


def alaska():
    got = archive('ak-subunits', ITEM % 'f1019b8731aa4ec4921501d035c7ba5e', r'Subunits\.shp$')
    return [layer('units', 'Game management units', got, field('SubLabel'), title='AK Game Mgmt Units', dated='in effect since July 1, 2025', acres=lambda a: float(a['SqMi']) * 640, groups={'26BC': ['26B', '26C']})]


def arizona():
    return [layer('units', 'Game management units', service('az', AZ, 26912), field('GMUNAME'), title='Game Management Units', dated=changed, acres=lambda a: a['ACRES'], skip=lambda a: not a['GMUNAME'].strip())]


def california():
    # The zip files carry no date inside; these are the dates the agency's file server gives them (Last-Modified).
    c = lambda ds: archive(ds, CA % (ds[2], ds[2], ds), ds + r'\.gdb/')
    deer = lambda a: 'A' if a['Zone_Nam'].startswith('A') else a['Zone_Nam'].upper()
    label = lambda title, key: lambda a: ZONES[title][int(a[key])]
    return [
        layer('deer', 'Deer zones', c('ds342'), deer, species=['deer'], title='Deer Hunt Zones (ds342)', dated='posted by the agency October 31, 2025', groups={'D3-5': ['D3', 'D4', 'D5']}),
        layer('elk', 'Elk zones', c('ds786'), field('NAME'), species=['elk'], title='Elk Hunt Zones (ds786)', dated='posted by the agency March 6, 2026', acres=lambda a: a['GIS_ACRES']),
        layer('pronghorn', 'Pronghorn zones', c('ds787'), label('pronghorn', 'Zone'), species=['pronghorn'], title='Pronghorn Antelope Hunt Zones (ds787)', dated='posted by the agency December 1, 2023', short=lambda n: re.search(r'\d+', n)[0]),
        layer('bighorn-sheep', 'Bighorn sheep zones', c('ds784'), label('bighorn sheep', 'Zone_Num'), species=['bighorn sheep'], title='Bighorn Sheep Hunt Zones (ds784)', dated='posted by the agency April 20, 2026', short=lambda n: re.search(r'\d+', n)[0]),
    ]


ZONES = {}


def california_names():
    """California's booklet prints "Zone 1 (Mount Dome)"; the layers number the zones. Joined by that number."""
    for h in json.load(open(os.path.join(APP, 'state-data/ca/app/hunts.json')))['records']:
        for u in h.get('units') or []:
            m = re.match(r'Zone (\d+) \(', u)
            if m:
                sp = 'pronghorn' if 'pronghorn' in h['species'].lower() else 'bighorn sheep' if 'sheep' in h['species'].lower() else None
                if sp:
                    was = ZONES.setdefault(sp, {}).setdefault(int(m[1]), u)
                    if was != u:
                        raise RuntimeError(f'two names for {sp} zone {m[1]}: {was}, {u}')


def colorado():
    ed = 'the November 5, 2026 edition'
    acres = lambda a: a['AcresGISCa']
    return [
        layer('units', 'Big game units', archive('co-big-game', ITEM % '49a21e8ad77d4079a808aebae5d62196', r'BigGameGMU\w+\.shp$'), field('GMUID'), title='Big Game GMU Boundaries', dated=ed, acres=acres),
        layer('bighorn-sheep', 'Bighorn sheep units', archive('co-bighorn', ITEM % '1c4decfe6f714ac483cd4fe3717708bc', r'BighornGMU\w+\.shp$'), field('BSGMU'), species=['bighorn sheep'], title='Bighorn Sheep GMU Boundaries', dated=ed, acres=acres),
        layer('mountain-goat', 'Mountain goat units', archive('co-goat', ITEM % 'f0bd2380c61e4cc0b6dbc852b7bdbc64', r'MtnGoatGMU\w+\.shp$'), field('MGGMU'), species=['mountain goat'], title='Mountain Goat GMU Boundaries', dated=ed, acres=acres),
    ]


def idaho():
    # Only for the detailed map; the state map draws the app's own lines (data/app/idaho/map).
    return [layer('units', 'Game management units', service('id', ID, 8826), field('NAME'), title='Game Units', dated='the agency gives no date')]


def oregon():
    # Only for the detailed map, like Idaho.
    wmu, deer = service('or', OR + 'ODFW_Admin/WildlifeManagementUnits/FeatureServer/0', 2992), service('or-deer', OR + 'ORHAM/ODFW_Eastern_Oregon_Deer_Hunt_Areas/FeatureServer/0', 2992)
    return [
        layer('units', 'Wildlife management units', wmu, field('UNIT_NUM'), title='Wildlife Management Units', dated='the agency gives no date'),
        layer('deer-areas', 'Deer hunt areas', deer, field('HuntArea'), species=['deer'], title='2026 Eastern Oregon Deer Hunt Areas', dated='for 2026'),
    ]


def montana():
    out = []
    for n, key, label, sp, title in [
        (11, 'deer-elk', 'Deer and elk districts', ['deer', 'elk'], 'Deer Elk Lion Hunting Districts'),
        (3, 'pronghorn', 'Antelope districts', ['pronghorn'], 'Antelope Hunting Districts'),
        (10, 'bear', 'Black bear districts', ['bear'], 'Black Bear Hunting Districts'),
        (21, 'mountain-lion', 'Mountain lion units', ['mountain lion'], 'Mountain Lion Management Units'),
        (22, 'wolf', 'Wolf units', ['wolf'], 'Wolf Management Units'),
        (16, 'moose', 'Moose districts', ['moose'], 'Moose Hunting Districts'),
        (5, 'bighorn-sheep', 'Bighorn sheep districts', ['bighorn sheep'], 'Bighorn Sheep Hunting Districts'),
        (19, 'mountain-goat', 'Mountain goat districts', ['mountain goat'], 'Mountain Goat Hunting Districts'),
        (7, 'bison', 'Bison districts', ['bison'], 'Bison Hunting Districts'),
    ]:
        got = service(f'mt{n}', MT + str(n), 32100)
        years = {a['REGYEAR'] for a, _ in got[0]}
        if len(years) != 1:
            raise RuntimeError(f'Montana layer {n} mixes years: {years}')
        wolf = lambda a: f'Region {a["DISTRICT"]}' if len(a['DISTRICT']) == 1 else f'WMU {a["DISTRICT"]}'
        out.append(layer(key, label, got, wolf if n == 22 else field('NAME' if n == 21 else 'DISTRICT'), species=sp, title=title, dated=f'for the {years.pop()} regulation year', acres=lambda a: a['AREA_AC'], short=(lambda x: x.split()[1]) if n == 22 else None))
    return out


def nevada():
    return [layer('units', 'Hunt units', service('nv', NV, 26911), field('display_name'), title='NDOW Hunt Units', dated=changed)]


def new_mexico():
    return [layer('units', 'Game management units', service('nm', NM, 26913), field('GMU'), title='NMDGF Game Management Units', dated=changed, acres=lambda a: a['ACRES'])]


def utah():
    """Utah names a boundary number for every hunt, and the same name can be another boundary for another animal."""
    got = service('ut', UT, 26912)
    ids = {a['BoundaryID'] for a, _ in got[0]}
    recs = json.load(open(os.path.join(APP, 'state-data/ut/app/hunts.json')))['records']
    out = []
    for key, label, sp, words in [
        ('deer', 'Deer units', 'deer', r'^deer$'), ('elk', 'Elk units', 'elk', r'^elk$'), ('pronghorn', 'Pronghorn units', 'pronghorn', r'^pronghorn$'),
        ('moose', 'Moose units', 'moose', r'^moose$'), ('bear', 'Black bear units', 'bear', r'bear'), ('mountain-lion', 'Cougar units', 'mountain lion', r'^cougar$'),
        ('bighorn-sheep', 'Bighorn sheep units', 'bighorn sheep', r'bighorn'), ('mountain-goat', 'Mountain goat units', 'mountain goat', r'goat'),
        ('bison', 'Bison units', 'bison', r'^bison$'), ('turkey', 'Turkey areas', 'turkey', r'turkey'),
    ]:
        use = {}
        for h in recs:
            if not re.search(words, h['species'].lower()):
                continue
            pieces = (h.get('extra') or {}).get('boundary_pieces') or []
            units = h.get('units') or []
            if len(pieces) != len(units):
                continue
            for u, p in zip(units, pieces):
                if u and p['boundary_id'] in ids and u not in use.setdefault(p['boundary_id'], []):
                    use[p['boundary_id']].append(u)
        out.append(layer(key, label, got, lambda a, use=use: use.get(a['BoundaryID'], []), species=[sp], title='Hunt boundaries (Hunt Planner layer)', dated='the agency gives no date'))
    return out


def washington():
    def eff(got):
        said = {a['In_Effect_Desc'] for a, _ in got[0]}
        if said != {'April 1 2026 to March 31 2027'}:
            raise RuntimeError(f'Washington: in effect {said}')
        return 'in effect April 1, 2026 to March 31, 2027'
    gmu, deer, elk = service('wa', WA + '5', 2855), service('wa6', WA + '6', 2855), service('wa7', WA + '7', 2855)
    num = lambda n: re.search(r'\d+', n)[0]
    # Numbers under 100 are parks, reservations and open water, which have no state seasons.
    return [
        layer('units', 'Game management units', gmu, lambda a: f'GMU {a["GMU_Num"]}', title='Game Management Units', dated=eff(gmu), skip=lambda a: a['GMU_Num'] < 100, short=num),
        layer('deer-areas', 'Deer areas', deer, lambda a: f'Deer Area {a["DA_Id"]}', species=['deer'], only='^deer area', title='Deer Areas', dated=eff(deer), short=num),
        layer('elk-areas', 'Elk areas', elk, lambda a: f'Elk Area {a["EA_ID"]}', species=['elk'], only='^elk area', title='Elk Areas', dated=eff(elk), short=num),
    ]


def wyoming():
    out = []
    for key, label, sp, path in [
        ('deer', 'Deer hunt areas', 'deer', 'DeerHuntAreas/FeatureServer/3'), ('elk', 'Elk hunt areas', 'elk', 'ElkHuntAreas/FeatureServer/0'),
        ('pronghorn', 'Antelope hunt areas', 'pronghorn', 'AntelopeHuntAreas/FeatureServer/0'), ('bear', 'Black bear hunt areas', 'bear', 'BlackBearHuntAreas/FeatureServer/0'),
        ('mountain-lion', 'Mountain lion hunt areas', 'mountain lion', 'MountainLionHuntAreas/FeatureServer/0'), ('wolf', 'Wolf hunt areas', 'wolf', 'Wolf_Hunt_Areas/FeatureServer/0'),
        ('moose', 'Moose hunt areas', 'moose', 'MooseHuntAreas/FeatureServer/0'), ('bighorn-sheep', 'Bighorn sheep hunt areas', 'bighorn sheep', 'BighornSheepHuntAreas/FeatureServer/0'),
        ('mountain-goat', 'Mountain goat hunt areas', 'mountain goat', 'RockyMountainGoatHuntAreas/FeatureServer/0'), ('bison', 'Bison hunt areas', 'bison', 'BisonHuntAreas/FeatureServer/0'),
    ]:
        out.append(layer(key, label, service(f'wy-{key}', WY + path, 26913), field('HUNTAREA'), species=[sp], title=label[0] + label[1:], dated=changed,
                         acres=lambda a: next(v for k, v in a.items() if k.lower() == 'sqmiles') * 640))
    return out


STATES = {
    'alaska': (alaska, 'Alaska Department of Fish and Game', 3338, 'NAD83 / Alaska Albers'),
    'arizona': (arizona, 'Arizona Game and Fish Department', 26912, 'NAD83 / UTM zone 12N'),
    'california': (california, 'California Department of Fish and Wildlife', 3310, 'NAD83 / California Albers'),
    'colorado': (colorado, 'Colorado Parks and Wildlife', 26913, 'NAD83 / UTM zone 13N'),
    'idaho': (idaho, 'Idaho Department of Fish and Game', 8826, 'NAD83 / Idaho Transverse Mercator'),
    'montana': (montana, 'Montana Fish, Wildlife & Parks', 32100, 'NAD83 / Montana'),
    'nevada': (nevada, 'Nevada Department of Wildlife', 26911, 'NAD83 / UTM zone 11N'),
    'new-mexico': (new_mexico, 'New Mexico Department of Wildlife', 26913, 'NAD83 / UTM zone 13N'),
    'oregon': (oregon, 'Oregon Department of Fish and Wildlife', 2992, 'NAD83 / Oregon GIC Lambert, international feet'),
    'utah': (utah, 'Utah Division of Wildlife Resources', 26912, 'NAD83 / UTM zone 12N'),
    'washington': (washington, 'Washington Department of Fish and Wildlife', 2855, 'NAD83(HARN) / Washington North'),
    'wyoming': (wyoming, 'Wyoming Game and Fish Department', 26913, 'NAD83 / UTM zone 13N'),
}

for slug in sys.argv[3:] or STATES:
    make, agency, crs, crs_name = STATES[slug]
    print(slug)
    if slug == 'california':
        california_names()
    got = make()
    if any(l['crs'] != crs for l, _ in got):
        raise RuntimeError(f'{slug}: a layer is in another projection')
    # The state's shape behind maps whose units don't fill it: everything the agency drew, joined.
    every = shapely.union_all([g.buffer(60, join_style='mitre') for _, gs in got for g in gs]).buffer(-60, join_style='mitre')
    whole = MultiPolygon([Polygon(p.exterior, [h for h in p.interiors if Polygon(h).area > 2.5e7]) for p in polygons(every) if p.area > 2.5e7])
    with open(os.path.join(WORK, f'{slug}.json'), 'w') as f:
        json.dump({'slug': slug, 'agency': agency, 'crs': f'{crs_name} (EPSG:{crs})', 'ground': rings(whole.simplify(200)), 'layers': [l for l, _ in got]}, f)

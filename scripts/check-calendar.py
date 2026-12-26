#!/usr/bin/env python3
"""Reads the calendar back against the agencies' records, sharing no code with the build.

  python3 scripts/check-calendar.py dist/data/calendar.json .cache/western [calendar.ics]

Every draw event is looked up in the state's draws.json by draw id and field (date, time, zone, printed words). Every
season event's day must be the opening or closing day of a hunt of that species in hunts.pub.json (Idaho and Oregon: in
data/states/<state>/<newest year>.json, where Oregon prints "Nov. 1"). And, given an .ics file of all events, each start time is
worked out again with Python's own time zone tables. Exits 1 on any difference. Prints three draw events per state.
"""
import glob, json, re, sys
from datetime import datetime, date, timedelta, timezone
from zoneinfo import ZoneInfo

cal = json.load(open(sys.argv[1])); root = sys.argv[2]
ZONE = {'alaska': 'America/Anchorage', 'arizona': 'America/Phoenix', 'california': 'America/Los_Angeles', 'nevada': 'America/Los_Angeles', 'oregon': 'America/Los_Angeles', 'washington': 'America/Los_Angeles'}
bad = []; shown = {}; counts = {}

def value(rec, uid, base):
    """The record's value whose dashed path is the event id's tail."""
    tail = uid[len(base) + 1:]
    def walk(v, path):
        p = re.sub(r'[^a-z0-9]+', '-', '-'.join(path).lower())
        if p == tail and path: yield v
        if isinstance(v, dict):
            for k, x in v.items(): yield from walk(x, path + [k])
        elif isinstance(v, list):
            for i, x in enumerate(v): yield from walk(x, path + [str(i)])
    for v in walk(rec, []):
        d = v.get('date') if isinstance(v, dict) else v
        if d: return v if isinstance(v, dict) else {'date': v}

draws = {}
for e in cal['events']:
    s = e['s']
    if 'se' in e or e['t'] == 'harvest': continue
    if s not in draws: draws[s] = json.load(open(f'{root}/{s}/draws.json'))['records']
    recs = [r for r in draws[s] if r.get('draw_id') == e['dr']]
    v = next((x for x in (value(r, e['u'], f"{s}-{e['a'][2:]}") for r in recs) if x), None)
    ok = bool(v) and v['date'] == e['d'] and (v.get('as_printed') or v.get('text') or None) == e.get('q')
    ok = ok and ((v.get('time') or None) == e.get('tm') or (v.get('time_printed') or '').startswith(e.get('tm') or '?')) and (not v.get('time') or (v.get('time_zone') or None) == e.get('zn'))
    counts[s] = counts.get(s, 0) + 1
    if not ok: bad.append((e['u'], v))
    else: shown.setdefault(s, []).append(e)

# Season days: on a hunt line of the same species. The last word of a group finds its species ("bighorn sheep": sheep).
SAME = {'mountain lion': ('lion', 'cougar'), 'pronghorn': ('pronghorn', 'antelope'), 'bison': ('bison', 'buffalo'), 'wild pig': ('pig',), 'goose': ('goose', 'geese')}
MON = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()
groups = {}
for e in cal['events']:
    if 'se' in e: groups.setdefault(e['s'], []).append(e)
season = {}
for s, evs in groups.items():
    if s in ('oregon', 'idaho'):
        hunts = [{'species': h['species'], 'text': h['details'].get('seasonDatesText') or '', 'season_dates': h['details'].get('seasonDates') or []} for h in json.load(open(max(glob.glob(f'data/states/{s}/20[0-9][0-9].json'))))['hunts']]
    else:
        hunts = json.load(open(f'{root}/{s}/hunts.pub.json')); hunts = hunts.get('records') or hunts.get('hunts') or hunts
    for e in evs:
        season[s] = season.get(s, 0) + 1
        g = e['se']['g']; last = g.split()[-1]; words = SAME.get(g) or SAME.get(last) or (last,)
        mine = [h for h in hunts if any(w in (h.get('species') or '').lower() for w in words)]
        if s == 'oregon':
            y, m, d = map(int, e['d'].split('-'))
            ok = any(re.search(rf"\b{MON[m - 1]}[a-z]*\.? {d}(?!\d)", h['text']) for h in mine)
        else:
            end = 'open' if e['t'] == 'season-open' else 'close'
            ok = any(x.get(end) == e['d'] for h in mine for x in (h.get('season_dates') or []))
        if not ok: bad.append((e['u'], 'no hunt line of this species has this day'))

times = 0
if len(sys.argv) > 3:
    text = open(sys.argv[3], newline='').read()
    assert all(len(l.encode()) <= 75 for l in text.split('\r\n')), 'a line is over 75 octets'
    assert '\n' not in text.replace('\r\n', ''), 'a bare line feed'
    by = {e['u']: e for e in cal['events']}
    blocks = re.findall(r'BEGIN:VEVENT\r\n(.*?)END:VEVENT', text.replace('\r\n ', ''), re.S)
    assert len(blocks) == len(by), (len(blocks), len(by))
    for b in blocks:
        f = dict(l.split(':', 1) for l in b.split('\r\n') if ':' in l and not l.startswith(('BEGIN', 'END')))
        e = by[f['UID'].split('@')[0]]
        if 'h' in e:
            times += 1
            h, m = map(int, e['h'].split(':')); y, mo, d = map(int, e['d'].split('-'))
            want = datetime(y, mo, d, h, m, tzinfo=ZoneInfo(ZONE.get(e['s'], 'America/Denver'))).astimezone(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
            if f.get('DTSTART') != want: bad.append((e['u'], f.get('DTSTART'), want))
        else:
            y = date.fromisoformat(e['d'])
            if (f.get('DTSTART;VALUE=DATE'), f.get('DTEND;VALUE=DATE')) != (y.strftime('%Y%m%d'), (y + timedelta(1)).strftime('%Y%m%d')): bad.append((e['u'], f))

for s, evs in sorted(shown.items()):
    ahead = [e for e in evs if e['d'] >= cal['read']]
    evs = ahead if len(ahead) >= 3 else sorted(evs, key=lambda e: e['d'])[-3:]
    step = max(1, len(evs) // 3)
    for e in evs[::step][:3]: print(f"{s:11} {e['d']} {e.get('tm') or '-':14} {e['l']}: {e['n'][:60]}")
print('draw events checked:', sum(counts.values()), counts)
print('season events checked:', sum(season.values()), season, '| start times checked:', times, '| differences:', len(bad))
for b in bad[:20]: print('  ', b)
sys.exit(1 if bad else 0)

#!/usr/bin/env python3
"""First read of ODFW's Oregon Game Bird Hunting Regulations booklet (PDF), made with PyMuPDF.

  python3 -I scripts/oregon-rules/read_game_birds.py <booklet.pdf> <sections.json>

Same output and same rules as read_booklet.py, whose Reader it uses. The coordinates are the 2026-27 booklet's: go
through every page again when ODFW prints a new one. check_booklet.py is the second, independent read.
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
from read_booklet import RAISED, Reader, clean, fee_text, join, rows_text, within  # noqa: E402

RAISED.update({"c": "ᶜ", "d": "ᵈ"})

# Pages with no rule text (PDF page: reason).
SKIP = {
    1: "cover", 2: "Oregon Health Authority tick notice", 3: "advertisement", 4: "table of contents and director's message",
    7: "advertisement", 32: "article about forest grouse", 33: "advertisement", 35: "poaching tip line poster",
    49: "advertisement", 50: "game bird stamp art", 51: "advertisement", 52: "advertisement",
}
DAYS = ("SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT")


def read(pdf):
    R = Reader(pdf)
    for ls in R.pages.values():
        for l in ls:  # a heading with its county in a lighter type is still a heading
            if l.font in ("FuturaPT-Medium", "FuturaPT-Book", "FuturaPT-Heavy") and l.size in (9, 9.4, 18) and l.y0 < 712:
                l.font, l.size = "FuturaPT-Bold", 18 if l.size == 18 else 9
            if l.page in (31, 43) and l.font == "FuturaPT-Bold" and l.size in (16, 9.4):
                l.size = 18 if l.size == 16 else 9
    P = lambda n, y0=66, y1=712, x0=30, x1=560, cols=(203, 374): (n, (x0, y0, x1, y1), cols)
    title_of = lambda n: join([l for l in R.pages[n] if l.font.startswith("FuturaPTCond") and l.size >= 28 and l.cy < 95]).replace("\n", " ")

    def bands(page, cols, rows):
        """Rows of a table whose cells span rows: cols = [(x0, x1, [y edges])], rows = the y middle of each row."""
        text = {}
        out = []
        for y in rows:
            r = []
            for x0, x1, ys in cols:
                a, b = next(((a, b) for a, b in zip(ys, ys[1:]) if a <= y < b), (0, 0))
                k = (x0, a)
                if k not in text:
                    text[k] = R.cell(page, (x0, a, x1, b)) if b else ""
                r.append(text[k])
            out.append(r)
        return out

    def notes(page, rect):
        return "\n".join(re.sub(r"^([ᵃᵇᶜᵈ]) ?", r"\1 ", t) for t in re.sub(r" (?=[ᵃᵇᶜᵈ] )", "\n", join(R.take(page, rect)).replace("\n", " ")).split("\n"))

    def split_notes(rows):
        """A table's last row holds its footnotes in one cell."""
        last = [c for c in rows[-1] if c]
        assert len(last) == 1, last
        return rows_text(rows[:-1]) + "\n" + re.sub(r" (?=[ᵃᵇᶜᵈ] )", "\n", last[0])

    # 5 What's new, key to the booklet
    R.box(5, (378, 30, 545, 150))
    R.box(5, (36, 215, 372, 385), (143, 260), title="Abbreviations Key")
    s = R.sections[-1]
    s["text"] = re.sub(r"[ \n](?=[A-Z][A-Za-z ]{0,5} = )", "\n", re.sub(r"^Abbreviations Key ?\n?", "", s["text"]))

    # 6 Fees
    fees = title_of(6)
    for i in (0, 1, 2):
        rows = R.table(6, i)
        nm = rows.pop(0)[0]
        R.add(6, nm, fee_text(rows) + ("\n" + join(R.take(6, (292, 645, 545, 712))) if i == 1 else ""), [fees, nm])
    d, r, nr, both = (292, 450), (450, 494), (494, 540), (450, 540)
    one = lambda y0, y1: [R.cell(6, (*[d[0]], y0, d[1], y1)), R.cell(6, (both[0], y0, both[1], y1))]
    two = lambda y0, y1: [R.cell(6, (x[0], y0, x[1], y1)) for x in (d, r, nr)]
    mid = lambda y0, y1: [R.cell(6, (292, y0, 540, y1))]
    R.take(6, (380, 78, 460, 97))
    R.add(6, "YOUTH", fee_text([two(100, 115), mid(116, 129), one(129, 160), two(160, 237), one(237, 257), mid(257, 271), one(271, 291), one(291, 311), one(311, 331), one(331, 342), mid(342, 355), one(355, 368)]), [fees, "YOUTH"])
    nm = "DISABLED VETERAN AND UNIFORMED SERVICE MEMBER"
    R.take(6, (300, 378, 540, 417))
    R.add(6, nm, fee_text([two(419, 433), mid(433, 446), two(446, 456), two(456, 486), mid(486, 498), one(498, 511)]), [fees, nm])

    # 8-9 Licensing
    lic = title_of(8)
    R.box(8, (378, 70, 545, 250), path=[lic])
    R.flow([P(8)], chapter=lic)
    rows = R.spanned(9, 1)
    R.add(9, rows[0][0], split_notes(rows[1:]), [lic, rows[0][0]])
    R.box(9, (36, 550, 402, 712), path=[lic])

    # 10-11 Shooting hours, stamps, fire
    sh = title_of(10)
    note = R.take(10, (376, 215, 545, 250))
    ls = R.take(10, (30, 66, 372, 296), (203,))
    zones = [l for l in ls if l.x0 >= 203]
    R.add(10, sh, join([l for l in ls if l.x0 < 203]), [sh])
    R.add(10, "Shooting hours zones", join(zones) + "\n" + join(note), [sh, "Shooting hours zones"])
    rows = R.spanned(10, 0)
    head = ["", rows[2][1]] + [f"{rows[1][i - i % 2]} {rows[2][i]}" for i in range(2, 12)]
    R.add(10, rows[0][0], "\n".join([" | ".join(c for c in head if c), *(" | ".join(r) for r in rows[3:])]), [sh, rows[0][0]])
    R.box(11, (36, 380, 200, 700))
    R.box(11, (36, 30, 200, 290))

    # 12 Boats, new hunters, notice
    R.box(12, (36, 30, 545, 192), (206, 372))
    R.box(12, (36, 200, 200, 385))
    R.box(12, (210, 200, 400 + 145, 325), (365,))
    R.box(12, (210, 330, 545, 505), (373,))

    # 13-17 General regulations
    gen = title_of(13)
    R.flow([P(13, y1=378)], chapter=gen)
    R.flow([P(14, y1=375)], chapter=gen)
    R.flow([P(15, y1=375)], chapter=gen)
    R.flow([P(16)], chapter=gen)
    R.box(17, (36, 75, 200, 370), path=[gen])
    R.box(17, (208, 75, 545, 370), path=[gen])

    # 18-19 Migratory seasons
    mig = title_of(18)
    for n in (18, 19):
        rows = R.spanned(n, 0)
        if n == 19:  # a note inside a season is not one of its rows
            rows = [[r[1]] if r[1] and r[1].startswith("Note:") else r for r in rows]
        R.add(n, rows[0][0], split_notes(rows[1:]), [mig, rows[0][0]])
    for n, nm in ((18, "Duck, Snipe, and Mourning Dove Hunting Zones"), (19, "Goose Hunting Zones")):
        R.take(n, (30, 455, 400, 478))
        ls = R.take(n, (345, 478, 545, 712))
        R.add(n, nm, join(ls), [mig, nm])

    # 20-21 Northwest goose permit, veterans hunt
    nw = title_of(20)
    rows = R.spanned(20, 0)
    R.flow([P(20, y1=465)], chapter=nw)
    s = next(s for s in R.sections if s["page"] == 20 and s["section"] == "Shooting Hours")
    s["text"] += "\n" + rows_text(rows)
    R.flow([P(21, 290, x1=374, cols=(203,))], chapter=title_of(21))

    # 22-23 Upland seasons
    up = title_of(22)
    rows = R.spanned(22, 0)
    R.add(22, rows[0][0], split_notes(rows[1:]), [up, rows[0][0]])
    nm = join(R.take(22, (150, 312, 430, 332)))
    intro = join(R.take(22, (36, 340, 545, 410)))
    cols = [(38, 236, (416, 432, 444, 455, 476, 488)), (236, 322, (416, 432, 444, 455, 476, 488)), (322, 414, (416, 432, 488)), (414, 540, (416, 432, 444, 455, 476, 488))]
    R.add(22, nm, intro + "\n" + rows_text(bands(22, cols, (424, 438, 450, 466, 482))) + "\n" + notes(22, (36, 489, 400, 500)), [up, nm])
    R.box(22, (36, 530, 380, 700), path=[up])
    nm = join(R.take(23, (60, 76, 370, 98)))
    intro = join(R.take(23, (36, 100, 370, 136)))
    ys = (137, 151, 163, 176, 187, 197, 208, 218, 229, 239, 250, 260, 272)
    xs = (38, 100, 200, 272, 368)
    rows = [[R.cell(23, (x, a, x1, b)) for x, x1 in zip(xs, xs[1:])] for a, b in zip(ys, ys[1:])]
    R.add(23, nm, intro + "\n" + rows_text(rows) + "\n" + notes(23, (36, 272, 370, 325)), [up, nm])
    rows = R.spanned(23, 0)
    R.add(23, rows[0][0], rows_text(rows[1:]), [up, rows[0][0]])
    R.box(23, (378, 75, 545, 214), path=[up])

    # 24-26 Wild turkey
    wt = title_of(24)
    R.box(24, (378, 235, 545, 350), path=[wt])
    nm = join(R.take(24, (170, 396, 400, 416)))
    ys = (418, 434, 446, 458)
    cols = [(38, 105, ys), (105, 255, ys), (255, 410, (418, 434, 458)), (410, 482, (418, 434, 458)), (482, 530, (418, 434, 458))]
    R.flow([P(24, y1=392)], chapter=wt)
    R.add(24, nm, rows_text(bands(24, cols, (426, 440, 452))) + "\n" + notes(24, (36, 459, 520, 482)), [wt, nm])
    nm = join(R.take(25, (170, 76, 400, 98)))
    ys = (100, 115, 143, 207, 258)
    cols = [(95, 183, ys), (183, 253, (100, 115, 143, 258)), (253, 325, (100, 115, 143, 258)), (325, 388, (100, 115, 143, 258)), (388, 540, ys)]
    legend = R.take(25, (36, 660, 545, 712))
    R.add(25, nm, rows_text(bands(25, cols, (107, 130, 175, 230))) + "\n" + notes(25, (36, 259, 545, 292)), [wt, nm])
    R.add(25, "Closed areas on the fall turkey map", join([l for l in legend if l.x0 < 300]) + "\n" + join([l for l in legend if l.x0 >= 300]), [wt, nm, "Closed areas on the fall turkey map"])
    nm = join(R.take(26, (130, 170, 440, 188)))
    ys = (190, 207, 268, 330)
    cols = [(85, 182, (190, 207, 330)), (182, 248, (190, 207, 330)), (248, 322, (190, 207, 330)), (322, 385, (190, 207, 330)), (385, 540, ys)]
    tab = rows_text(bands(26, cols, (198, 240, 300))) + "\n" + notes(26, (36, 331, 545, 382))
    legend = R.take(26, (100, 680, 545, 712))
    R.flow([P(26, 76, 160, x1=395, cols=())], chapter=wt)
    R.add(26, nm, tab, [wt, nm])
    R.add(26, "Closed areas on the beardless turkey map", join([l for l in legend if l.x0 < 300]) + "\n" + join([l for l in legend if l.x0 >= 300]), [wt, nm, "Closed areas on the beardless turkey map"])

    # 27 Falconry, small game
    fal = title_of(27)
    nm = join(R.take(27, (180, 74, 400, 95)))
    intro = join(R.take(27, (36, 96, 545, 126)))
    a = (127, 152, 165, 179, 208, 230, 243, 264, 286, 298, 310, 331)
    m = (127, 152, 165, 179, 208, 230, 243, 331)
    cols = [(38, 148, a), (148, 273, a), (273, 418, a), (418, 477, m), (477, 540, m)]
    rows = bands(27, cols, (140, 158, 172, 193, 219, 236, 254, 275, 292, 304, 320))
    R.add(27, nm, intro + "\n" + rows_text(rows) + "\n" + notes(27, (36, 332, 545, 395)), [fal, nm])
    qr = R.take(27, (374, 515, 545, 580))
    sg = join([l for l in R.take(27, (250, 420, 545, 460))]).replace("\n", " ")
    R.flow([P(27, 460, 712)], chapter=sg)
    R.add(27, "Unprotected mammals: more information", join(qr), [sg, "Unprotected Mammals", "Unprotected mammals: more information"])

    # 28-30 Youth
    y = title_of(28)
    R.box(28, (36, 470, 372, 712), path=[y])
    R.box(29, (207, 480, 545, 580), path=[y])
    R.box(29, (36, 595, 545, 705), path=[y])
    R.flow([P(28), P(29)], chapter=y)
    R.take(30, (30, 30, 545, 118))
    R.flow([P(30, 122)], chapter="Mentored Youth Hunter Program")

    # 31 Access
    ac = title_of(31)
    R.box(31, (207, 75, 545, 588), (373,), path=[ac])
    R.flow([P(31, x1=374, cols=(203,))], chapter=ac)

    # 34 Dogs
    R.take(34, (30, 30, 545, 118))
    R.flow([P(34, 140, 712, x1=206, cols=()), P(34, 140, 425, x0=206, cols=(374,))], chapter="Protect Your Dog In The Outdoors")

    # 36-40 State wildlife areas
    wa = title_of(36)
    areas = [join(R.take(36, (x, 173, x1, 223))) for x, x1 in ((36, 120), (120, 200), (200, 280), (280, 372))]
    R.box(36, (36, 76, 372, 290), path=[wa])
    s = R.sections[-1]
    s["text"] = s["text"].replace("at the following wildlife areas:", "at the following wildlife areas:\n" + "\n".join(areas), 1)
    R.box(37, (374, 382, 545, 610), path=[wa])
    R.box(40, (36, 545, 200, 712), path=[wa])
    R.box(40, (207, 470, 545, 712), path=[wa])
    R.flow([P(36), P(37), P(38), P(39), P(40)], chapter=wa)

    # 42-44 Refuges
    rf = title_of(42)
    R.box(43, (374, 565, 545, 700), path=[rf])
    R.box(44, (374, 250, 545, 475), path=[rf])
    R.flow([P(42), P(43), P(44, y1=712, x1=374, cols=(203,)), P(44, y1=250, x0=374, cols=())], chapter=rf)

    # 45-46 Disabilities, drawing
    di = title_of(45)
    R.box(45, (374, 555, 545, 700), path=[di])
    R.flow([P(45, 95, 552)], chapter=di)
    R.flow([P(46, x1=374, y1=520, cols=(203,)), P(46, 385, 520, x0=374, cols=())], chapter=title_of(46))

    # 47-48 Reservation hunts
    rh = title_of(47)
    xs = (36, 83, 130.5, 178, 226, 273.5, 321.5, 370)

    def pieces(page, rect):
        """The printed pieces one by one (take() puts the pieces of a line together)."""
        ls = [l for l in R.pages[page] if not l.used and within(l, rect)]
        for l in ls:
            l.used = True
        return ls

    def calendar(page, y0, y1):
        ls = pieces(page, (30, y0, 371, y1))
        cond = [l for l in ls if l.font.startswith("FuturaPTCond")]
        head = " ".join(clean(l.text) for l in sorted(cond, key=lambda l: l.x0) if clean(l.text) not in DAYS)
        nm, due, res = re.fullmatch(r"(HUNT PERIOD [A-G]) (APPLICATION DEADLINE: \S+ \d+) (RESULTS AVAILABLE BY \S+ \d+)", re.sub(r" +", " ", head)).groups()
        col = lambda l: sum((l.x0 + l.x1) / 2 >= x for x in xs) - 1
        body = [l for l in ls if l not in cond]
        dates = [l for l in body if re.fullmatch(r"[A-Z][a-z]{2}\. \d+", clean(l.text))]
        days = [l for l in body if re.fullmatch(r"Day \d+\*?", clean(l.text))]
        rows = []
        for l in dates:
            d, = [x for x in days if col(x) == col(l) and 4 < x.cy - l.cy < 14]
            days.remove(d)
            rows.append((round(l.cy / 8), col(l), f"{DAYS[col(l)]} | {clean(l.text)} | {clean(d.text)}"))
        assert not days, [l.text for l in days]
        rest = [l for l in body if l not in dates and not re.fullmatch(r"Day \d+\*?", clean(l.text))]
        nums = [int(re.search(r"Day (\d+)", r[2]).group(1)) for r in sorted(rows)]
        assert nums == list(range(nums[0], nums[0] + len(nums))), nums
        R.add(page, nm, "\n".join([due, res, *(r[2] for r in sorted(rows)), *([join(rest)] if rest else [])]), [rh, sv, nm])

    def units(page, y0, y1):
        ls = pieces(page, (376, y0, 545, y1))
        rows = []
        for l in sorted(ls, key=lambda l: l.cy):
            if rows and l.cy - rows[-1][-1].cy < 4:
                rows[-1].append(l)
            else:
                rows.append([l])
        return "\n".join(" | ".join(clean(l.text) for l in sorted(r, key=lambda l: l.x0)) for r in rows)

    big = R.take(47, (30, 76, 545, 118))
    sv = join(big).replace("\n", " ")
    R.add(47, sv, join(R.take(47, (30, 120, 545, 175))), [rh, sv])
    for y0, y1 in ((186, 306), (320, 449), (463, 570), (584, 704)):
        calendar(47, y0, y1)
    a = units(47, 186, 449)
    R.add(47, "HUNT UNITS", a.replace("HUNT UNITS\n", ""), [rh, sv, "HUNT UNITS"])
    b = units(48, 74, 356)
    assert re.sub(r"\s", "", a) == re.sub(r"\s", "", b), (a, b)
    R.add(47, "Attention Sauvie Island Westside Unit hunters", re.sub(r"^Attention Sauvie Island Westside Unit hunters: ?", "", join(R.take(47, (376, 455, 545, 515))).replace("\n", " ")), [rh, sv, "Attention Sauvie Island Westside Unit hunters"])
    for y0, y1 in ((74, 191), (198, 305), (312, 430)):
        calendar(48, y0, y1)
    R.add(48, "Attention Reservation Holders", re.sub(r"^Attention Reservation Holders: ?", "", join(R.take(48, (376, 360, 545, 428))).replace("\n", " ")), [rh, "Attention Reservation Holders"])
    nm = join(R.take(48, (60, 436, 530, 460))).replace("\n", " ")
    intro = [clean(l.text) for l in R.take(48, (60, 460, 530, 513))]
    rows = R.table(48, 2)[1:]
    by_col = [r[k] for k in range(5) for r in rows if r[k] and r[k] != "—"]
    assert [int(re.search(r"H(\d+)$", c).group(1)) for c in by_col] == list(range(1, 32)), by_col
    R.add(48, nm, "\n".join([*intro, *by_col]), [rh, nm])
    rows = R.table(48, 0)
    R.add(48, rows[0][0], rows_text([rows[1], rows[2]]) + "\n" + " | ".join(rows[3][1:]) + "\n" + rows[3][0], [rh, rows[0][0]])

    for s in R.sections:  # a sentence or a web address that runs on in a box's next column
        s["text"] = re.sub(r"(?<![.!?:;])\n(?=[a-z])(?![a-z]\. )", " ", s["text"])
        for a, b in (("secure. sos.", "secure.sos."), ("huntfishoregon. com", "huntfishoregon.com"), ("do=v. page", "do=v.page"), ("turkeys/or", "turkeys/ or"), ("avail-able", "available"), ("496. 018", "496.018")):
            s["text"] = s["text"].replace(a, b)
        # small bold headings that stand on their own line
        for page, sec, heads in ((38, "Miller Island Unit", "Public Use|Check Station and Daily Hunt Permits|Mourning Dove|Pheasant and Quail|Waterfowl and Snipe"), (31, "ACCESS PROGRAM REGULATIONS", "Heppner RHA|Columbia Rvr RHA|Port of Morrow RHA|UCAP")):
            if s["page"] == page and s["section"] == sec:
                s["text"] = re.sub(rf"(?:^|[ \n])({heads}) (?=[A-Z•])", r"\n\1\n", s["text"]).strip()
        s["text"] = re.sub(r" (?=Application Period:|See Controlled Hunt Application Proc|Hunt Descriptions|Bag Limit: \d|Possession Limit: \d|Open Area: Units)", "\n", s["text"])

    left = []
    for n, ls in R.pages.items():
        if n in SKIP:
            continue
        left += [[n, round(l.x0), round(l.cy), l.font, l.size, clean(l.text)] for l in ls if not l.used and clean(l.text)]
    order = {id(s): i for i, s in enumerate(R.sections)}
    R.sections.sort(key=lambda s: (s["page"], order[id(s)]))
    return R.sections, left, len(R.doc)


if __name__ == "__main__":
    sections, left, n = read(sys.argv[1])
    json.dump({"pages": n, "skip": SKIP, "hunt_tables": [], "sections": sections, "left_out": left}, open(sys.argv[2], "w"), ensure_ascii=False, indent=1)
    print(f"{len(sections)} sections, {len(left)} lines left out")

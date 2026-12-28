#!/usr/bin/env python3
"""First read of ODFW's Oregon Big Game Hunting Regulations booklet (PDF), made with PyMuPDF.

  python3 -I scripts/oregon-rules/read_booklet.py <booklet.pdf> <sections.json>

Writes raw sections { page, page_end, chapter, path, section, text } in booklet order, and the lines that no section
holds (`left_out`), so nothing is dropped silently. The layout (which boxes and tables sit where) is the 2027
booklet's: recheck LAYOUT and every page number when ODFW prints a new one. check_booklet.py is the second,
independent read (poppler). Nothing is reworded: lines are joined where a paragraph wraps, soft hyphens are removed,
bullets start a line, and table cells are joined with " | ".
"""
import json
import re
import sys

import pymupdf

FLAGS = pymupdf.TEXTFLAGS_DICT & ~pymupdf.TEXT_PRESERVE_IMAGES
SHY = "\u00ad"
RAISED = {"1": "¹", "2": "²", "a": "ᵃ", "b": "ᵇ"}  # footnote marks, so "160" with note 2 doesn't read as 1602

# Pages with no rule text (PDF page: reason).
SKIP = {
    1: "cover", 2: "advertisement", 3: "advertisement", 4: "table of contents, office list and director's message",
    7: "advertisement", 15: "advertisement", 17: "advertisement", 23: "advertisement", 27: "advertisement",
    29: "advertisement", 31: "advertisement", 33: "advertisement", 61: "advertisement", 65: "advertisement",
    76: "map image", 79: "map image", 107: "Oregon Health Authority tick notice", 108: "advertisement",
}
# Page 6: the director, the commissioners and the "ask for this in your language" lines are not hunting rules.
NOT_RULES = {"Dr. Debbie Colbert, Director", "Oregon Fish and Wildlife Commission", "English", "Spanish", "Traditional Chinese", "Russian", "Ukrainian", "Vietnamese"}
# Pages that hold only controlled hunt tables (the hunts are on the hunt pages), and advertisements.
HUNT_TABLES = {37, 38, 39, 41, 42, 45, 52, 53, 54, 55, 56, 59, 60, 71}

BODY = ("MinionPro", "MyriadPro-Regular", "FuturaPT-Bold", "FuturaPT-Medium", "FuturaPT-Heavy", "ArialUnicodeMS")


class Line:
    __slots__ = ("page", "x0", "y0", "x1", "y1", "chars", "font", "size", "used", "text", "bold")

    def __init__(self, page, chars, font, size, bold):
        self.page, self.chars, self.font, self.size, self.bold = page, chars, font, size, bold
        self.text = "".join(c[0] for c in chars)
        ink = [c for c in chars if c[0].strip()]
        self.x0, self.x1 = min(c[1] for c in ink), max(c[3] for c in ink)
        self.y0, self.y1 = min(c[2] for c in ink), max(c[4] for c in ink)
        self.used = False

    @property
    def cy(self):
        return (self.y0 + self.y1) / 2


def page_lines(doc, n):
    out = []
    for b in doc[n - 1].get_text("rawdict", flags=FLAGS)["blocks"]:
        for l in b["lines"]:
            spans = [s for s in l["spans"] if any(c["c"].strip() for c in s["chars"])]
            if len(spans) == 1 and re.fullmatch(r"\s*\d{1,3}\s*", "".join(c["c"] for c in spans[0]["chars"])) and l["bbox"][1] > 712:
                continue  # the printed page number
            if not spans or abs(l["dir"][0]) < 0.99:
                continue
            top = max(s["size"] for s in spans)
            raised = lambda s: s["size"] < 0.72 * top and s["font"].startswith("Minion")
            chars = [(RAISED.get(c["c"], c["c"]) if raised(s) else c["c"], *c["bbox"]) for s in l["spans"] for c in s["chars"]]
            big = max(spans, key=lambda s: len(s["chars"]))
            out.append(Line(n, chars, big["font"], round(big["size"], 1), "Bold" in spans[0]["font"] and spans[0]["font"].startswith("Minion")))
    # The booklet draws some box titles twice (shadow): keep one.
    seen, uniq = set(), []
    for l in out:
        k = (l.text.strip(), round(l.x0 / 4), round(l.y0 / 4))
        if k in seen:
            continue
        seen.add(k)
        uniq.append(l)
    return uniq


def clean(t):
    t = re.sub(r"[\x00-\x08\x0b-\x1f\ufffd\u2002\u2003]+", " ", t)
    t = t.replace("\u2008", " ").replace("\t", " ").replace("\u00a0", " ").replace("\ufb01", "fi").replace("\ufb02", "fl")
    t = t.replace("offi cial", "official").replace("oﬃ", "offi")  # split and joined letters in the PDF's fonts
    return re.sub(r" +", " ", t).strip()


def join(lines):
    """Lines of one paragraph flow -> text with wraps undone."""
    out = ""
    prev = None
    for l in lines:
        t = clean(l.text)
        if not t:
            continue
        bullet = bool(re.match(r"^(•|»|\d{1,2}\. |\*+ )", t))
        if prev is None:
            out = t
        else:
            newcol = l.page != prev.page or l.y0 < prev.y0 - 3
            gap = not newcol and l.y0 - prev.y0 > 1.45 * max(prev.size, 7.5) * 1.12
            if bullet or gap or (newcol and re.search(r"[.!?:;]$", out)):
                out += "\n" + t
            elif out.endswith(SHY):
                out = out[:-1] + t
            elif re.search(r"[A-Za-z0-9]-$", out) or out.endswith("/") or re.search(r"myodfw\.$", out, re.I):
                out += t
            else:
                out += " " + t
        prev = l
    return out.replace(SHY, "")


def within(l, r):
    cx = (l.x0 + min(l.x1, l.x0 + 40)) / 2
    return r[0] <= cx <= r[2] and r[1] <= l.cy <= r[3]


class Reader:
    def __init__(self, pdf):
        self.doc = pymupdf.open(pdf)
        self.pages = {n: page_lines(self.doc, n) for n in range(1, len(self.doc) + 1)}
        self.sections = []
        self.notes = []

    # -- pieces -----------------------------------------------------------
    def take(self, page, rect, cols=(), body_only=False):
        """Lines in rect in reading order (columns split at cols), marked used."""
        ls = [l for l in self.pages[page] if not l.used and within(l, rect) and (not body_only or (l.font.startswith(BODY) or l.font.startswith("FuturaPTCond") and l.size >= 28))]
        col = lambda l: -1 if l.font.startswith("FuturaPTCond") and l.size >= 28 else sum(l.x0 >= c for c in cols)
        ls.sort(key=lambda l: (col(l), round(l.cy / 3.5), l.x0))
        for l in ls:
            l.used = True
        # One printed line can come as several pieces (a bullet mark and its words): put them together.
        out = []
        for l in ls:
            p = out[-1] if out else None
            if p is not None and col(p) == col(l) and abs(p.cy - l.cy) < 3.5 and l.x0 >= p.x1 - 2:
                m = Line(page, p.chars + [(" ", p.x1, p.y0, l.x0, p.y1)] + l.chars, max(p, l, key=lambda q: len(q.chars)).font, max(p.size, l.size), p.bold)
                out[-1] = m
            else:
                out.append(l)
        return out

    def add(self, page, section, text, path=(), page_end=None):
        text = text.strip()
        assert section and text, (page, section, text)
        self.sections.append({"page": page, "page_end": page_end or page, "path": [clean(p.replace(SHY, "")) for p in path], "section": clean(section.replace(SHY, "")), "text": text})

    def cell(self, page, rect):
        """Text whose characters lie in a table cell (a printed line can cross cells)."""
        got = []
        for l in self.pages[page]:
            if l.y1 < rect[1] or l.y0 > rect[3]:
                continue
            cs = [c for c in l.chars if rect[0] <= (c[1] + c[3]) / 2 <= rect[2] and rect[1] <= (c[2] + c[4]) / 2 <= rect[3]]
            if any(c[0].strip() for c in cs):
                l.used = True
                got.append(Line(page, cs, l.font, l.size, l.bold))
        got.sort(key=lambda l: (round(l.cy / 4), l.x0))
        return join(got).replace("\n", " ")

    def table(self, page, i):
        """Rows of the i-th ruled table on the page: [[cell text or None (merged)]]."""
        t = self.doc[page - 1].find_tables().tables[i]
        return [[None if c is None else self.cell(page, c) for c in row.cells] for row in t.rows]

    def spanned(self, page, i):
        """table(), with a cell that spans several rows repeated on each of them."""
        rows = self.table(page, i)
        cells = [row.cells for row in self.doc[page - 1].find_tables().tables[i].rows]
        for n, row in enumerate(cells):
            y = (min(c[1] for c in row if c) + min(c[3] for c in row if c)) / 2
            for k, c in enumerate(row):
                if c is None:
                    over = [j for j in range(n) if cells[j][k] and cells[j][k][3] > y]
                    if over:
                        rows[n][k] = rows[over[-1]][k]
        return rows

    def grid(self, page, xs, ys):
        return [[self.cell(page, (xs[i], ys[j], xs[i + 1], ys[j + 1])) for i in range(len(xs) - 1)] for j in range(len(ys) - 1)]

    # -- running text -----------------------------------------------------
    def flow(self, zones, starts=None, h3=True, chapter=None):
        """Headed text that runs on through zones [(page, rect, cols)]. starts(line, prev) -> title or None opens a
        section at a bold lead-in (definitions, hunt descriptions)."""
        h1, h2, h3t = chapter, None, None
        cur = None

        def close():
            nonlocal cur
            if cur and cur["lines"]:
                path = [p for p in (h1c, h2c, h3c) if p]
                t = join(cur["lines"])
                title = cur["title"] or (path[-1] if path else None)
                self.add(cur["lines"][0].page, title, t, [p for p in path if p != title] + [title], cur["lines"][-1].page)
            cur = None

        h1c = h2c = h3c = None
        prev = pending = None
        top_of = lambda l: l.cy < 95
        headings = lambda n: clean(" ".join(l.text for l in sorted((l for l in self.pages[n] if l.font.startswith("FuturaPTCond") and l.size >= 28 and l.cy < 95), key=lambda l: l.y0)))
        split = []
        for page, rect, cols in zones:  # a page-wide heading part-way down the page starts a new block of columns
            tops = sorted({round(l.y0) - 1 for l in self.pages[page] if l.font.startswith("FuturaPTCond") and l.size >= 28 and rect[1] <= l.cy <= rect[3]})
            tops = [y for i, y in enumerate(tops) if y > 100 and (i == 0 or y - tops[i - 1] > 40)]
            edges = [rect[1], *tops, rect[3]]
            split += [(page, (rect[0], a, rect[2], b), cols) for a, b in zip(edges, edges[1:])]
        for page, rect, cols in split:
            for l in self.take(page, rect, cols, body_only=True):
                t = clean(l.text)
                kind = None
                if l.font.startswith("FuturaPTCond") and l.size >= 28:
                    kind = 1
                elif l.font == "FuturaPT-Bold" and l.size == 18:
                    kind = 2
                elif l.font == "FuturaPT-Bold" and l.size == 9 and h3:
                    kind = 3
                if kind == 1 and l.page != (prev[1].page if prev else l.page) or kind == 1 and top_of(l):
                    # A page heading at the top of a page: the text above may run on under it.
                    title = headings(l.page)
                    if h1 and title != h1:
                        pending = title
                    elif not h1:
                        h1 = title
                    prev = (1, l)
                    continue
                if kind:
                    same = prev is not None and prev[0] == kind and prev[1].page == l.page and 0 < l.y0 - prev[1].y0 < 1.9 * l.size
                    if not same:
                        close()
                    if kind == 2 and pending:
                        h1, pending = pending, None
                    if kind == 1:
                        h1 = f"{h1} {t}" if same else t
                        h2 = h3t = None
                    elif kind == 2:
                        h2 = f"{h2} {t}" if same else t
                        h3t = None
                    else:
                        h3t = f"{h3t} {t}" if same else t
                    h1c, h2c, h3c = h1, h2, h3t
                    prev = (kind, l)
                    continue
                title = starts(l, prev[1] if prev else None) if starts else None
                if title:
                    close()
                    h1c, h2c, h3c = h1, h2, h3t
                    cur = {"title": title, "lines": []}
                if cur is None:
                    h1c, h2c, h3c = h1, h2, h3t
                    cur = {"title": h3t or h2 or h1, "lines": []}
                cur["lines"].append(l)
                prev = (0, l)
        close()

    def box(self, page, rect, cols=(), title=None, path=()):
        """A framed box: its title is the 20-point heading."""
        ls = self.take(page, rect, cols)
        heads = [l for l in ls if l.font.startswith("FuturaPTCond") and l.size > 15]
        name = title or join(heads).replace("\n", " ")
        part = lambda l: sum(l.x0 >= c for c in cols)
        body = [l for l in ls if l not in heads]
        self.add(page, name, "\n".join(t for t in (join([l for l in body if part(l) == i]) for i in range(len(cols) + 1)) if t), [*path, name])


def unmerge(rows):
    """Season tables print dates and tag once beside several bag limits: repeat them on each row."""
    out = []
    for r in rows:
        r = [c for c in r if c]
        out.append(out[-1][:2] + r if len(r) == 2 and out and len(out[-1]) == 4 else r)
    return out


rows_text = lambda rows: "\n".join(" | ".join(c for c in r if c) for r in rows if any(r))


def fee_text(rows):
    """rows_text() for the RESIDENT | NONRESIDENT fee tables. A price printed once, centred under both columns, is
    for both: it is written in each, so it can't be read as the resident price only."""
    return re.sub(r"^([^|\n]+) \| ([^|\n]+)$", r"\1 | \2 | \2", rows_text(rows), flags=re.M)


def read(pdf):
    R = Reader(pdf)
    P = lambda n, y0=66, y1=714, x0=30, x1=560, cols=(203, 374): (n, (x0, y0, x1, y1), cols)
    title_of = lambda n: join([l for l in R.pages[n] if l.font.startswith("FuturaPTCond") and l.size >= 28 and l.cy < 95]).replace("\n", " ")

    # 5 Chronic wasting disease
    big = title_of(5) or "Hunters Key to PROTECTING OREGON’S BIG GAME from Chronic Wasting Disease"
    R.take(5, (30, 0, 560, 290))
    for rect, name in (((30, 296, 275, 700), "WHAT IS CHRONIC WASTING DISEASE (CWD)?"), ((280, 296, 565, 700), "WAYS TO GET TESTED")):
        ls = [l for l in R.take(5, rect) if not (l.font.startswith("ProximaNova-Black") and l.size > 12)]
        if name.startswith("WAYS"):
            ls += R.take(5, (100, 701, 480, 730))
        text, part = [], []
        for i, l in enumerate(ls):  # the heavier type is a small heading on its own line
            heavy = l.font.startswith("ProximaNova-Ex") and "•" not in l.text
            if part and heavy != (part[-1].font.startswith("ProximaNova-Ex") and "•" not in part[-1].text):
                text.append(join(part))
                part = []
            part.append(l)
        text.append(join(part))
        # A stray colon is printed after "Oregon's hunters."
        R.add(5, name, "\n".join(text).replace("hunters. :", "hunters.").replace("CWD .", "CWD.").replace("CWD )", "CWD)"), [big, name])

    # 6 Agency page
    R.box(6, (36, 160, 372, 280))
    R.box(6, (36, 282, 372, 455), (205,))
    R.flow([P(6, 20, 540, cols=(203, 374))])

    # 8 License requirements, mandatory reporting box
    chap8 = title_of(8)
    box8 = [l for l in R.take(8, (45, 222, 545, 372)) if l.font.startswith(("AGaramond", "Helvetica"))]
    R.flow([P(8, 20, 220)])
    head = [l for l in box8 if l.size > 19]
    name = join(head).replace("\n", " ")
    R.add(8, name, join([l for l in box8 if l not in head]).replace(" For all hunts", "\nFor all hunts"), [chap8, name])
    # 9 Report poaching
    ls = R.take(9, (130, 280, 460, 640))
    name = join([l for l in ls if l.size > 20]).replace("\n", " ")
    why = [R.cell(9, r) for r in ((190, 468, 245, 508), (260, 468, 315, 508), (325, 468, 390, 508))]
    tips = join([l for l in ls if l.cy > 570])
    R.add(9, name, "\n".join(["Why report?", *why, tips]), [name])

    # 10-12 Fees, deadlines, tags
    fees = title_of(10)
    R.box(10, (36, 78, 540, 195), path=[fees])
    for i, nm in ((0, None), (1, None), (2, "OTHER PERMITS AND APPLICATIONS")):
        rows = R.table(10, i)
        nm = nm or rows.pop(0)[0]
        text = fee_text(rows)
        if i == 2:
            R.take(10, (310, 378, 520, 402))
            text += "\n" + join(R.take(10, (293, 552, 540, 640)))
        R.add(10, nm, text, [fees, nm])
    rows = R.grid(10, (36, 193, 226, 290), (528, 543, 574, 690))
    R.take(10, (36, 500, 283, 527))
    R.take(10, (36, 528, 290, 690))
    R.add(10, "YOUTH", fee_text(rows), [fees, "YOUTH"])
    nm = "ACTIVE DUTY UNIFORMED SERVICE MEMBERS AND DISABLED VETERAN"
    R.take(11, (60, 72, 345, 116))
    c = lambda x0, x1, y0, y1: R.cell(11, (x0, y0, x1, y1))
    rows = [[c(36, 262, y, y1), c(262, 312, y, y1), c(312, 370, y, y1)] for y, y1 in ((118, 134), (134, 146), (146, 158), (158, 179), (179, 190), (190, 202), (202, 214))]
    for y in (214, 236):  # one name beside two rows
        rows += [[c(36, 196, y, y + 22), c(196, 268, y, y + 11), c(268, 312, y, y + 11), c(312, 370, y, y + 11)], [c(36, 196, y, y + 22), c(196, 268, y + 11, y + 22), c(268, 312, y + 11, y + 22), c(312, 370, y + 11, y + 22)]]
    rows += [[c(36, 262, y, y1), c(262, 312, y, y1), c(312, 370, y, y1)] for y, y1 in ((258, 269), (269, 281))]
    R.add(11, nm, fee_text(rows), [fees, nm])
    nm = "CONTROLLED HUNT APPLICATION DEADLINE"
    R.take(11, (60, 300, 345, 327))
    R.add(11, nm, rows_text(R.grid(11, (36, 230, 370), (328, 343, 356, 368, 380, 393))), [fees, nm])
    nm = "TAG SALE DEADLINES AND SPORTS PAC TAG PICKUP DATES"
    R.take(11, (60, 408, 345, 455))
    lab = [l for l in R.pages[11] if 39 <= l.x0 < 60 and 470 < l.cy < 660]
    ys = sorted({round(l.cy) for l in lab})
    rows = [[R.cell(11, (36, 455, 230, 471)), R.cell(11, (230, 455, 370, 471))]]
    span = "Day before earliest hunt period opens"
    for y in ys:
        a, b = R.cell(11, (36, y - 5, 232, y + 5)), R.cell(11, (232, y - 5, 370, y + 5))
        rows.append([a, span if "(Controlled)" in a else b])
    R.take(11, (230, 495, 370, 515))
    R.add(11, nm, rows_text(rows) + "\n" + join(R.take(11, (36, 662, 370, 705))), [fees, nm])
    tags = title_of(12)
    rows = R.spanned(12, 0)
    R.add(12, rows[0][0], rows_text(rows[1:]).replace(" ² Any", "\n² Any"), [tags, rows[0][0]])
    # 13 What's new
    ls = R.take(13, (30, 60, 285, 420))
    nm = "WHAT’S NEW FOR 2027"
    R.add(13, nm, join([l for l in ls if l.size < 15]), [nm])

    # 14-22 Applications, regulations, weapons
    ls = R.take(16, (50, 476, 530, 700))
    head = [l for l in ls if l.size == 13]
    etag = (join(head), join([l for l in ls if l not in head]))
    R.flow([P(14, 20), P(16, 20, 474)])
    R.add(16, etag[0], etag[1], [title_of(16), etag[0]])
    rows = R.table(21, 0)
    cf = (rows[0][0], rows_text(rows[1:]))
    R.flow([P(18, 20, y1=714), P(19), P(20, 40, 392), P(21, 30, 440)], chapter=title_of(18))
    R.add(21, cf[0], cf[1], [title_of(18), cf[0]])
    nm = "SPECIES SPECIFIC WEAPON RESTRICTIONS"
    ys = (505, 519, 541, 573, 585, 594, 607, 629, 642, 662, 673)
    kinds = lambda a, b: [[R.cell(22, (36, y, 186, y1)), R.cell(22, (186, y, 372, y1))] for y, y1 in zip(ys[a:b], ys[a + 1:b + 1])]
    two = lambda rows: [[c.replace("legal bullet #1", "legal bullet | #1") for c in r] for r in rows]  # two lines in one cell
    band = lambda y, y1: [[R.cell(22, (36, y, 372, y1))]]
    R.take(22, (30, 480, 372, 504))
    wtab = (nm, rows_text(band(505, 519) + two(kinds(1, 5)) + band(594, 607) + kinds(6, 10) + band(673, 686) + band(686, 702)))
    ls = R.take(22, (380, 220, 545, 650))
    lead = join([l for l in ls if l.font == "CalistoMT" and l.size == 9]).replace("unters have", "Hunters have", 1)
    R.flow([P(22, 20, 480)])
    R.add(22, wtab[0], wtab[1], [title_of(22), wtab[0]])
    R.add(22, "Help Oregon Wildlife", lead + "\nDo your part to Help Oregon Wildlife. Get the lead Out.", [title_of(22), "Help Oregon Wildlife"])

    # 24-25 Youth
    yh = title_of(24)
    c = lambda x0, x1, y0, y1: R.cell(24, (x0, y0, x1, y1))
    rows = [[c(36, 262, 99, 114), c(262, 310, 99, 114), c(310, 362, 99, 114)], [c(36, 262, 114, 136), c(262, 362, 114, 136)], [c(36, 262, 136, 200), c(262, 310, 136, 200), c(310, 362, 136, 200)]]
    R.take(24, (30, 72, 365, 215))
    R.add(24, "YOUTH", fee_text(rows), [yh, "YOUTH"])
    ls = R.take(24, (375, 72, 548, 200))
    head = [l for l in ls if l.size == 20]
    R.add(24, join(head).replace("\n", " "), "\n".join(re.sub(r"\s*\.{3,}\s*", " ", clean(l.text)) for l in ls if l not in head), [yh, join(head).replace("\n", " ")])
    R.box(25, (40, 592, 366, 717), path=[yh])
    R.flow([P(24, 20), P(25, 66, 590)])
    # 26 Landowners
    lo = title_of(26)
    for i in (0, 1):
        rows = R.table(26, i)
        R.add(26, rows[0][0], rows_text(rows[1:]), [lo, rows[0][0]])
    R.sections[-2]["text"] = R.sections[-2]["text"].replace(" ² Must", "\n² Must")
    R.flow([P(26, 20, 438)])
    # 28 Uniformed services, 30 disabilities
    us = title_of(28)
    rows = R.spanned(28, 0)
    t28 = (rows[0][0], fee_text(rows[1:]))
    R.flow([P(28, 20)])
    R.add(28, t28[0], t28[1], [us, t28[0]])
    dp = title_of(30)
    rows = R.table(30, 0)
    t30 = (rows[0][0], rows_text(rows[1:]).replace(" ᵇ Hunt", "\nᵇ Hunt"))
    app = R.take(30, (382, 550, 545, 700))
    R.flow([P(30, 20, 710)])
    R.add(30, t30[0], t30[1], [dp, t30[0]])
    R.add(30, "PERMIT APPLICATION", join([l for l in app if l.size < 15]), [dp, "PERMIT APPLICATION"])

    # 32-75 Seasons
    PRIVATE = "Private lands will limit access for highlighted hunts."

    def regs_box(page, y0, y1, split=288):
        chapter = title_of(page) or es  # page 51 prints no page heading; it is the elk chapter
        # The framed "Additional Regulations / Hunt Area / Bag Limit / Tag Sale Deadline" box over a hunt table.
        R.flow([(page, (36, y0, 545, y1), (split,))], chapter=chapter)
        note = [l for l in R.pages[page] if l.text.strip().startswith(PRIVATE)]
        if note:
            note[0].used = True
            R.add(page, "Highlighted hunts", clean(note[0].text), [chapter, "Highlighted hunts"])

    bd = title_of(32)
    ls = R.take(32, (285, 78, 540, 138))
    R.add(32, "ATTENTION DEER HUNTERS", join(ls), [bd, "ATTENTION DEER HUNTERS"])
    dup = R.take(34, (285, 78, 540, 138))
    assert join(dup) == join(ls), join(dup)
    h = R.take(32, (30, 74, 270, 100))
    rows = R.table(32, 0)
    nt = R.take(32, (36, 546, 540, 570))
    R.add(32, clean(h[0].text), rows_text([r for r in rows if not (r[0] or "").startswith("White-tailed")][:3]) + "\n" + join(nt if nt else [l for l in R.pages[32] if 546 < l.cy < 570]), [bd, clean(h[0].text)])
    R.box(32, (45, 598, 535, 695), path=[bd])
    legend = R.take(32, (50, 165, 118, 225))
    R.add(32, "No hunting seasons", join(legend), [bd, "Any Legal Weapon Seasons", "No hunting seasons"])
    R.take(34, (50, 165, 118, 225))
    R.box(34, (45, 496, 285, 680), path=[bd])
    R.take(34, (30, 74, 270, 100))
    R.take(35, (36, 66, 541, 380))
    T = R.doc[34].find_tables().tables[0]
    body = []
    for row in T.rows[2:]:
        cells = [None if c is None else R.cell(35, c) for c in row.cells]
        t = [c for c in cells if c]
        if t and not t[0].startswith("NOTE"):
            body.append(t)
    note = join([l for l in R.pages[35] if 355 < l.cy < 377 and l.size < 8])
    R.add(35, "ARCHERY SEASONS", rows_text(unmerge(body)) + "\n" + note, [bd, "ARCHERY SEASONS"])
    R.box(35, (385, 408, 540, 690), path=[bd])
    ls = R.take(35, (42, 400, 368, 692), ())
    nm = "HELP PROTECT OREGON’S DEER & ELK HERDS"
    body = [l for l in ls if l.font.startswith("InformaPro") and l.size == 9]
    R.add(35, nm, "ODFW AND OHA AIM TO INCREASE CWD SAMPLES\n" + join([l for l in body if l.x0 < 60 and l.cy < 640]) + "\n" + join([l for l in body if l.cy >= 640]), [bd, nm])
    regs_box(36, 78, 160)
    regs_box(40, 78, 150)
    ls = [l for l in R.pages[43] if l.x0 < 60 and 78 < l.cy < 292]
    for l in ls:
        l.used = True
    nm = "DEER HUNT AREAS FOR EASTERN OREGON"
    R.add(43, nm, join(sorted((l for l in ls if l.size == 8.5), key=lambda l: l.y0)), [bd, nm])
    ls = sorted((l for l in R.pages[43] if l.x0 < 60 and 390 < l.cy < 648), key=lambda l: l.y0)
    for l in ls:
        l.used = True
    R.add(43, "COLUMBIAN WHITE-TAILED DEER", join([l for l in ls if l.size == 8.5 and l.font.startswith("Minion")]), [bd, "COLUMBIAN WHITE-TAILED DEER"])
    regs_box(44, 78, 155)

    es = title_of(46)
    R.box(46, (45, 550, 540, 694), (290,), path=[es])
    ls = R.take(46, (50, 508, 320, 528))
    R.add(46, "No hunting seasons", join(ls), [es, "Any Legal Weapon Seasons", "No hunting seasons"])
    R.take(48, (50, 518, 320, 538)), R.take(50, (50, 546, 320, 566))
    R.take(46, (30, 74, 270, 100)), R.take(48, (30, 74, 270, 100))

    def season(page, chapter):
        rows = R.table(page, 0)
        nm = [c for c in rows[0] if c][0]
        R.add(page, nm, rows_text(unmerge(rows[1:])), [chapter, nm])

    season(47, es)
    R.box(48, (45, 555, 435, 696), path=[es])
    season(49, es)
    R.box(49, (45, 540, 362, 692), path=[es])
    tab = R.grid(50, (68, 152, 250, 319, 542), (600, 616, 659, 700))
    R.take(50, (140, 572, 440, 600))
    R.flow([P(50, 74, 176)], chapter=es)
    R.add(50, "GENERAL SEASON ANTLERLESS ELK DAMAGE HUNTS", rows_text(tab), [es, "GENERAL SEASON ANTLERLESS ELK DAMAGE HUNTS"])
    regs_box(51, 78, 194)
    ls = R.take(57, (45, 80, 540, 145))
    # The coyote and wolf drawing's labels stay in left_out: they are parts of a picture.
    R.add(57, "REPORT WOLF SIGHTINGS", join([l for l in ls if l.size < 15]), [es, "REPORT WOLF SIGHTINGS"])
    regs_box(58, 78, 158, split=600)
    regs_box(62, 78, 190)
    R.box(63, (45, 640, 540, 696), path=[title_of(62)])
    regs_box(64, 78, 210)
    regs_box(66, 78, 190)
    cg = title_of(67) or "COUGAR SEASONS"
    rows = R.table(67, 0)
    zones = (rows[0][0], rows_text(rows[1:]))
    foot = R.take(67, (36, 474, 540, 500))
    R.box(67, (40, 502, 540, 690), path=[cg])
    repro = R.sections.pop()
    R.flow([P(67, 20, 300)])
    R.add(67, zones[0], zones[1] + ("\n" + join(foot) if foot else ""), [cg, zones[0]])
    R.sections.append(repro)
    bs = title_of(68)
    R.flow([P(68, 20, 314)])
    regs_box(68, 318, 360)
    ls = R.take(69, (45, 84, 270, 180)) + R.take(69, (290, 130, 530, 335))
    nm = join([l for l in ls if l.size > 25])
    R.add(69, nm, join([l for l in ls if l.size <= 25]), [nm])
    R.flow([P(70, 20, 200)])
    regs_box(70, 214, 215)
    au = title_of(72)
    for i in (0, 1):
        rows = R.table(72, i)
        R.add(72, rows[0][0], rows_text(rows[1:]), [au, rows[0][0]])
    ra = title_of(73)
    ls = R.take(73, (30, 74, 203, 312))
    R.add(73, "Raffle Hunts Available", join(ls), [ra, "Raffle Hunts Available"])
    R.flow([P(73, 335, cols=(203,), x1=374)], chapter=ra)
    R.flow([P(74, 20)])
    R.box(75, (45, 485, 350, 650), path=[title_of(75)])
    R.flow([P(75, 20, 480)])

    # 77-86 Boundaries
    def lead(rx):
        def f(l, prev):
            t = clean(l.text).replace(SHY, "")
            m = re.match(rx, t) if l.bold else None
            return m.group(1).strip() if m else None
        return f

    R.flow([P(77, 20), P(78, 20)])
    R.flow([P(80, 20), P(81), P(82, 20), P(83, 60, 276)])
    herd = lead(r"^([A-Z]{2}\d{2})\s*:")
    ls = R.take(83, (205, 315, 545, 575))
    R.flow([P(83, 277), P(84, 20, 718), P(85, 60, 722), P(86, 20, 722)], starts=herd)

    # 87-93 Areas
    tm = title_of(87)
    R.flow([P(87, 20, 208)])
    for pg in (87, 88, 89):
        rows = R.table(pg, 0)
        hd = rows[1]
        for r in rows[2:]:
            nm = f"{r[0]} {r[2]}"
            R.add(pg, nm, "\n".join(f"{h}: {c}" for h, c in zip(hd, r) if c), [tm, nm])
    R.box(89, (45, 590, 540, 694), (300,), path=[tm])
    for pg, chap in ((90, None), (91, title_of(90)), (92, None), (93, title_of(92))):
        rows = R.table(pg, 0)
        chap = chap or title_of(pg)
        hd = rows[1]
        for r in rows[2:]:
            R.add(pg, r[1], "\n".join(f"{h}: {c}" for h, c in zip(hd, r) if c), [chap, r[1]])
        if pg in (91, 93):
            R.box(pg, (45, 548, 540, 700), (290,) if pg == 93 else (), path=[chap])

    # 94-95 Definitions
    ab = R.take(94, (36, 478, 372, 705), (150, 255))
    R.take(95, (205, 395, 374, 500))
    R.flow([P(94, 20), P(95, x1=560)], starts=lead(r"^[“”](.+?)[”“]"))
    fix = [l for l in ab if l.size < 15]
    R.add(94, "ABBREVIATIONS KEY", re.sub(r" (?=(?:[A-Z][A-Za-z]{0,5}|Sq Mi) ?= )", "\n", join(fix).replace("\n", " ")), ["DEFINITIONS", "ABBREVIATIONS KEY"])

    # 96-106 Hunt descriptions
    def hunts(l, prev):
        if not l.bold:
            return None
        t = clean(l.text).replace(SHY, "")
        # Title: the bold words of this line and the next bold lines, up to " - " (filled in after the read).
        if re.match(r"^(HUNTS?|Hunts?) [A-Z0-9]", t):
            return "@"
        if prev is not None and prev.page == l.page and prev.y0 < l.y0 < prev.y0 + 14:
            return None
        return "@"

    form = R.take(106, (30, 418, 545, 700))
    R.flow([P(96, 20, 727), P(97, 20, 727), P(98, 20), P(99, 20), P(100, 20), P(101, 20), P(102, 20), P(103, 20), P(104, 20), P(105, 20), P(106, 20, 416)], starts=hunts)
    for s in R.sections:
        if s["section"] == "@":
            m = re.match(r"^(.{3,110}?)(?: ?[-–] ?(?=\d+(?:\.\d+)?% ?|All |That |Portion|Beginning|Begin|PRIVATE|Entire|Private|Units? |Within|See |The )|: (?=All |That ))", s["text"].replace("\n", " "))
            s["section"] = m.group(1).strip() if m else s["text"][:80].rsplit(" ", 1)[0]
            s["path"][-1] = s["section"]
    nm = "WILDLIFE TRANSFER RECORD"
    R.add(106, nm, "\n".join(clean(l.text) for l in form if clean(l.text) != nm), [nm])

    left = []
    for n, ls in R.pages.items():
        if n in SKIP:
            continue
        for l in ls:
            if not l.used and clean(l.text):
                left.append([n, round(l.x0), round(l.cy), l.font, l.size, clean(l.text)])
    kept = [s for s in R.sections if not (s["page"] == 6 and s["section"] in NOT_RULES)]
    for s in R.sections:
        if s not in kept:
            left.append([s["page"], 0, 0, "", 0, clean(s["section"] + " " + s["text"].replace("\n", " "))])
    R.sections = kept
    order = {id(s): i for i, s in enumerate(R.sections)}
    R.sections.sort(key=lambda s: (s["page"], order[id(s)]))
    return R.sections, left, len(R.doc)


if __name__ == "__main__":
    sections, left, n = read(sys.argv[1])
    json.dump({"pages": n, "skip": SKIP, "hunt_tables": sorted(HUNT_TABLES), "sections": sections, "left_out": left}, open(sys.argv[2], "w"), ensure_ascii=False, indent=1)
    print(f"{len(sections)} sections, {len(left)} lines left out")

#!/usr/bin/env python3
"""First read of ODFW's Oregon Furbearer Trapping & Hunting Regulations booklet (PDF), made with PyMuPDF.

  python3 -I scripts/oregon-rules/read_furbearers.py <booklet.pdf> <sections.json>

Same output and same rules as read_booklet.py, whose Reader it uses. The coordinates are those of the booklet for
July 1, 2026 through June 30, 2028: go through every page again when ODFW prints a new one. check_booklet.py is the
second, independent read.
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
from read_booklet import Reader, clean, join, rows_text  # noqa: E402

# Pages with no rule text (PDF page: reason).
SKIP = {
    1: "cover", 2: "commission, web links and poaching tip line", 3: "table of contents", 13: "filled-in example of the harvest report form",
    15: "Association of Fish and Wildlife Agencies page about trapping practices",
}


def lists(t):
    """Each numbered or lettered item on its own line, with one space after its number."""
    t = re.sub(r"(^|[ \n])((?:[a-e]|\d{1,2})\.)[^\S\n]+(?=[A-Z])", r"\1\2 ", t)
    t = re.sub(r" (?=(?:[a-e]|\d{1,2})\. [A-Z])", "\n", t)
    return re.sub(r"\b(page|put)\n(?=\d+\. )", r"\1 ", t)  # "is on page 11. Tagging ..." is a sentence, not item 11


def read(pdf):
    R = Reader(pdf)
    for ls in R.pages.values():
        for l in ls:
            mark = l.chars[0]
            if clean(l.text) == "▪":
                l.chars = [("•", *mark[1:])]
            elif m := re.match(r"\s*(\d{1,2}|[a-e])\.(?=[^\s\d])", l.text):  # "1.Each person": a space after the number
                at = m.end()
                c = l.chars[at - 1]
                l.chars = l.chars[:at] + [(" ", c[3], c[2], c[3], c[4])] + l.chars[at:]
            l.text = "".join(c[0] for c in l.chars)

    def text(page, rect, cols=()):
        """Text of a block, read column by column, with each list item on its own line."""
        ls = R.take(page, rect, cols)
        parts = [join([l for l in ls if sum(l.x0 >= c for c in cols) == i]) for i in range(len(cols) + 1)]
        t = ""
        for p in parts:
            t += ("" if not t or not p else "\n" if re.search(r"[.!?:;]$", t) or re.match(r"(•|\d{1,2}\.|[a-e]\.) ", p) else " ") + p
        return lists(t)

    def blocks(page, rect, cols, head, chapter, first=None):
        """Text under small headings: head(line) says which lines are headings."""
        ls = R.take(page, rect, cols)
        cur, name = [], first
        out = []
        prev = None
        for l in ls:
            if head(l):
                if prev is not None and head(prev) and not cur and 0 < l.y0 - prev.y0 < 20:
                    name += " " + clean(l.text)
                else:
                    if cur:
                        out.append((name, cur))
                    name, cur = clean(l.text), []
            else:
                cur.append(l)
            prev = l
        out.append((name, cur))
        for nm, b in out:
            t = lists(join(b))
            R.add(page, nm.rstrip(":"), t, [chapter] if nm == chapter else [chapter, nm.rstrip(":")])

    # 4 Licenses and fees
    lic = "LICENSE REQUIREMENTS"
    R.take(4, (190, 28, 420, 50))
    R.add(4, lic, text(4, (45, 60, 580, 395)), [lic])
    fee = "LICENSE AND TAG FEES"
    R.take(4, (55, 398, 230, 418))
    top = text(4, (55, 420, 580, 545))
    price = [re.sub(r"\s*\.{4,}\s*", " | ", clean(l.text)) for l in R.take(4, (55, 552, 580, 670))]
    R.add(4, fee, "\n".join([top, *price, text(4, (55, 678, 580, 712)), text(4, (55, 720, 580, 742))]), [lic, fee])

    # 5 Definitions
    R.take(5, (240, 28, 370, 52))
    ls = R.take(5, (30, 60, 600, 780), (311,))
    defs = []
    for l in ls:
        m = re.match(r"([A-Z][A-Z]+(?: (?:or|[A-Z]+))*):", clean(l.text))
        if m:
            defs.append((m.group(1), []))
        defs[-1][1].append(l)
    for nm, b in defs:
        t = re.sub(rf"^{re.escape(nm)}: ?\n?", "", join(b))
        R.add(5, nm, lists(t), ["DEFINITIONS", nm])

    # 6-7 General regulations
    gen = "GENERAL REGULATIONS"
    R.take(6, (200, 28, 420, 50))
    rem = text(6, (322, 640, 600, 710))
    bold = lambda l: (l.font == "FuturaPT-Bold" and l.size in (10, 11, 14) or l.font.startswith("FranklinGothicLTPro")) and "•" not in l.text
    blocks(6, (25, 55, 600, 780), (306,), bold, gen)
    R.add(6, "REMINDER", re.sub(r"^REMINDER: ", "", rem), [gen, "REMINDER"])
    blocks(7, (25, 55, 312, 780), (), bold, gen)
    for s in R.sections:
        if s["page"] == 7 and s["section"] == "Trap Check Requirements":
            s["text"] = re.sub(r"(?:^|[ \n])(Furbearers and Unprotected Mammals|Predatory Animals) ?\n?(?=•)", r"\n\1\n", s["text"]).strip()
    nm = "SIERRA NEVADA RED FOX MORATORIUM"
    R.take(7, (370, 20, 545, 52))
    R.add(7, nm, text(7, (320, 60, 600, 168)), [gen, nm])
    nm = "TRAP JAW SPREAD MEASUREMENT"
    R.take(7, (318, 545, 565, 563))
    R.add(7, nm, text(7, (465, 585, 600, 668)) + "\n" + text(7, (465, 670, 600, 750)), [gen, nm])

    # 8-9 Seasons
    nm = "FISHER CONSERVATION"
    R.take(8, (30, 34, 230, 54))
    R.add(8, nm, text(8, (262, 55, 600, 240)), [nm])
    hs = "HARVEST SEASONS"
    R.take(8, (220, 286, 395, 306))
    rows = R.table(8, 0)
    bob = rows[1]
    assert bob[0] == "Bobcat" and bob[1] == "Dec. 1 - Feb. 28 Dec. 1 - Feb. 28", bob
    west, east = bob[2].split(" EASTERN OREGON: ")
    rows[1:2] = [["Bobcat", "Dec. 1 - Feb. 28", west], ["Bobcat", "Dec. 1 - Feb. 28", "EASTERN OREGON: " + east]]
    R.add(8, hs, rows_text(rows), [hs])
    R.add(9, "Beaver", rows_text(R.table(9, 1)) + "\n" + text(9, (45, 158, 570, 198)), [hs, "Beaver"])
    nm = "AREAS CLOSED TO BEAVER HARVEST"
    R.take(9, (195, 204, 415, 222))
    t = text(9, (50, 228, 575, 452))
    R.add(9, nm, re.sub(r" (?=(?:[A-Z][a-z]+ County|Other Counties): )", "\n", t), [hs, nm])
    nm = "2025-2027 Oregon Beaver Harvest Closure Map"
    R.take(9, (50, 463, 340, 481))
    R.add(9, nm, text(9, (130, 488, 570, 541)), [hs, nm])
    nm = "PURSUIT SEASONS"
    R.take(9, (230, 567, 390, 586))
    rows = R.table(9, 0)
    R.add(9, nm, text(9, (30, 588, 185, 680)) + "\n" + rows_text(rows), [nm])
    nm = "OREGON IS WOLF COUNTRY"
    R.take(9, (40, 703, 220, 719))
    R.add(9, nm, text(9, (40, 721, 570, 760)), [nm])

    # 10-11 Bobcat and river otter
    bo = "SPECIAL BOBCAT AND RIVER OTTER REGULATIONS"
    R.take(10, (100, 28, 505, 50))
    for nm, head, rect, cols in (
        ("Bobcat-River Otter Record Card", (36, 54, 260, 73), (36, 60, 600, 402), (306,)),
        ("Additional Regulations", (36, 405, 200, 425), (36, 426, 306, 527), ()),
        ("To Qualify for Ownership Tag", (36, 529, 240, 547), (36, 548, 306, 650), ()),
        ("Ownership Tag", (310, 405, 420, 425), (306, 426, 600, 650), ()),
        ("Lynx Avoidance", (36, 652, 150, 670), (36, 671, 300, 712), ()),
    ):
        R.take(10, head)
        t = text(10, rect, cols)
        if nm.startswith("Lynx"):
            t += "\n" + text(10, (95, 718, 300, 760))
        R.add(10, nm, t, [bo, nm])
    nm = "LOCATIONS TO OBTAIN BOBCAT & RIVER OTTER OWNERSHIP TAGS"
    R.take(11, (36, 28, 560, 48))
    R.add(11, nm, text(11, (36, 50, 560, 90)) + "\n" + rows_text(R.table(11, 0)), [bo, nm])

    # 12 Closed areas, harvest report
    nm = "SPECIAL AREA TRAPPING AND HUNTING REGULATIONS"
    R.take(12, (80, 22, 530, 44))
    intro = text(12, (150, 50, 470, 78))
    cols = [join(R.take(12, (x, 82, x1, 232))) for x, x1 in ((40, 175), (175, 310), (310, 445), (445, 600))]
    R.add(12, nm, "\n".join([intro, *cols, text(12, (40, 242, 560, 270))]), [nm])
    hr = "FURTAKER HARVEST REPORT INFORMATION"
    R.take(12, (140, 288, 495, 320))
    R.add(12, hr, text(12, (40, 330, 600, 400)) + "\n" + text(12, (50, 757, 600, 775)), [hr])
    nm = "Harvest Report Instructions and Requirements"
    R.take(12, (40, 405, 300, 423))
    R.add(12, nm, text(12, (40, 424, 325, 755)), [hr, nm])
    R.take(12, (340, 405, 400, 423))
    R.add(12, "Example", text(12, (335, 424, 600, 755)), [hr, "Example"])

    # 14 Code of ethics
    nm = "TRAPPERS CODE OF ETHICS"
    R.take(14, (36, 40, 295, 60))
    R.add(14, nm, text(14, (36, 62, 300, 108)) + "\n" + text(14, (36, 122, 600, 490), (308,)), [nm])

    # 16 Wolves
    wo = "WOLVES IN OREGON: WHAT TRAPPERS NEED TO KNOW"
    R.take(16, (80, 22, 530, 42))
    R.add(16, wo, text(16, (100, 278, 500, 302)) + "\n" + text(16, (30, 308, 600, 378)), [wo])
    nm = "The following tips help minimize the risk of incidental capture"
    R.take(16, (30, 386, 420, 405))
    R.add(16, nm, text(16, (30, 406, 600, 590)), [wo, nm])
    nm = "REPORT WOLF ACTIVITY"
    R.take(16, (45, 600, 250, 620))
    R.add(16, nm, text(16, (45, 622, 236, 752)), [wo, nm])
    nm = "WOLF CAUGHT IN A TRAP?"
    R.take(16, (338, 592, 505, 607))
    call = text(16, (338, 608, 505, 620))
    R.add(16, nm, "\n".join([call, text(16, (338, 625, 405, 645)), text(16, (406, 625, 505, 645)), text(16, (338, 646, 505, 667))]), [wo, nm])

    left = []
    for n, ls in R.pages.items():
        if n not in SKIP:
            left += [[n, round(l.x0), round(l.cy), l.font, l.size, clean(l.text)] for l in ls if not l.used and clean(l.text)]
    order = {id(s): i for i, s in enumerate(R.sections)}
    R.sections.sort(key=lambda s: (s["page"], order[id(s)]))
    return R.sections, left, len(R.doc)


if __name__ == "__main__":
    sections, left, n = read(sys.argv[1])
    json.dump({"pages": n, "skip": SKIP, "hunt_tables": [], "sections": sections, "left_out": left}, open(sys.argv[2], "w"), ensure_ascii=False, indent=1)
    print(f"{len(sections)} sections, {len(left)} lines left out")

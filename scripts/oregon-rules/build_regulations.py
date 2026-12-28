#!/usr/bin/env python3
"""Sections read from ODFW's booklet -> data/regulations/oregon.json, in the shape of the other states' regulations.json.

  python3 -I scripts/oregon-rules/build_regulations.py <sections.json> <out.json>

`section` and `text` are ODFW's words as read_booklet.py found them. `topic`, `applies_to` and `residency` are
HuntPlan's search labels, given here by chapter and heading, never by rewording the text. A section is filed under its
first topic. Every section must match a rule below, or the run stops.
"""
import json
import re
import sys

YEAR = 2027
BOOKLET = "2027 Oregon Big Game Hunting Regulations"
FILE = "27_BG_regs.pdf"
URL = "https://myodfw.com/sites/default/files/2026-11/27_BG_regs.pdf"
PUBLISHED = "2026-11"  # the month in ODFW's own web address for the file
READ = "2026-12-28"
PRINTED = -2  # printed page = PDF page - 2

ALL_DEER_ELK = ["deer", "elk"]
SERIES = [("100 Series", ["deer"]), ("600 Series", ["deer"]), ("200 Series", ["elk"]), ("400 Series", ["pronghorn"]), ("500 Series", ["bighorn sheep"]), ("900 Series", ["mountain goat"]), ("700 Series", ["black bear"])]
CHAPTER_SPECIES = [
    (r"DEER", ["deer"]), (r"ELK", ["elk"]), (r"PRONGHORN", ["pronghorn"]), (r"BIGHORN", ["bighorn sheep"]), (r"MOUNTAIN GOAT", ["mountain goat"]),
    (r"COUGAR", ["cougar"]), (r"BLACK BEAR", ["black bear"]), (r"SMALL GAME", ["small game"]),
]

# (page range, pattern on "path > section", topics). First match wins; the first topic files the section.
TOPICS = [
    ((5, 5), r"", ["chronic wasting disease", "transport and possession"]),
    ((6, 6), r"NOTICE", ["general information"]),
    ((6, 6), r"RESTORATION", ["general information"]),
    ((8, 8), r"Residency", ["residency", "licenses and permits"]),
    ((8, 8), r"Report on", ["harvest reporting", "tagging", "fees"]),
    ((8, 8), r"", ["licenses and permits", "hunter education"]),
    ((9, 9), r"", ["unlawful acts and penalties"]),
    ((10, 10), r"HOW TO BUY", ["licenses and permits"]),
    ((10, 10), r"YOUTH", ["fees", "youth", "licenses and permits"]),
    ((11, 11), r"UNIFORMED", ["fees", "veterans and military", "licenses and permits"]),
    ((11, 11), r"DEADLINE", ["application deadlines and tag sales", "licenses and permits"]),
    ((10, 11), r"", ["fees", "licenses and permits"]),
    ((12, 12), r"", ["licenses and permits", "tag limits"]),
    ((13, 13), r"", ["general information", "season dates"]),
    ((14, 16), r"Preference Points", ["preference points", "application and draw"]),
    ((14, 16), r"party", ["application and draw", "party applications"]),
    ((14, 16), r"license", ["application and draw", "licenses and permits"]),
    ((14, 16), r"Leftover", ["leftover tags", "application and draw"]),
    ((14, 16), r"Nonresident", ["nonresident", "application and draw"]),
    ((14, 16), r"Guides", ["guides and outfitters", "nonresident", "application and draw"]),
    ((14, 16), r"Report your", ["harvest reporting", "application and draw"]),
    ((14, 16), r"E-TAGGING", ["tagging"]),
    ((14, 16), r"", ["application and draw"]),
    ((18, 21), r"Shooting Hours", ["hunting hours"]),
    ((18, 21), r"Aircraft", ["motor vehicles, aircraft and drones", "drones and electronics", "unlawful acts and penalties"]),
    ((18, 21), r"Parts Ban", ["chronic wasting disease", "transport and possession"]),
    ((18, 21), r"Chronic", ["chronic wasting disease"]),
    ((18, 21), r"Other Restrictions", ["unlawful acts and penalties"]),
    ((18, 24), r"Hunter Orange", ["hunter orange", "youth"]),
    ((18, 21), r"Disguising", ["evidence of sex", "meat care and waste", "unlawful acts and penalties"]),
    ((18, 21), r"Tagging", ["tagging"]),
    ((18, 21), r"Mandatory Reporting", ["harvest reporting"]),
    ((18, 21), r"Possession and", ["transport and possession", "tagging"]),
    ((18, 21), r"Prohibited Methods", ["unlawful acts and penalties", "drones and electronics", "dogs", "weapons and ammunition"]),
    ((18, 21), r"Trespass", ["trespass and private land"]),
    ((18, 21), r"Hunting Prohibited", ["closed areas and refuges", "unlawful acts and penalties", "weapons and ammunition"]),
    ((18, 21), r"CENTERFIRE", ["weapons and ammunition", "season dates"]),
    ((22, 22), r"Bow$", ["archery equipment", "weapons and ammunition"]),
    ((22, 22), r"Muzzleloader", ["muzzleloaders", "weapons and ammunition"]),
    ((22, 22), r"", ["weapons and ammunition"]),
    ((24, 24), r"Safety Education", ["hunter education", "youth"]),
    ((25, 25), r"CULTURAL", ["unlawful acts and penalties", "general information"]),
    ((24, 25), r"Mentored", ["mentored hunting", "youth"]),
    ((24, 25), r"YOUTH$", ["fees", "youth", "licenses and permits"]),
    ((24, 25), r"", ["youth"]),
    ((26, 26), r"LOP|Preference", ["landowner permits", "application and draw"]),
    ((26, 26), r"", ["landowner permits", "licenses and permits"]),
    ((28, 28), r"LICENSES AND TAGS", ["fees", "veterans and military", "licenses and permits"]),
    ((28, 28), r"Resident$", ["veterans and military", "residency"]),
    ((28, 28), r"", ["veterans and military", "licenses and permits"]),
    ((30, 30), r"", ["hunters with disabilities", "licenses and permits"]),
    ((32, 75), r"Highlighted hunts", ["trespass and private land", "application and draw"]),
    ((32, 75), r"No hunting seasons", ["closed areas and refuges"]),
    ((32, 75), r"DROUGHT", ["closed areas and refuges", "refunds"]),
    ((32, 75), r"CHRONIC|HERDS|CWD", ["chronic wasting disease"]),
    ((32, 75), r"Tag Sale Deadline", ["application deadlines and tag sales"]),
    ((32, 75), r"YOUTH", ["season dates", "youth"]),
    ((32, 75), r"Mandatory Check|REPRODUCTIVE", ["check-in and inspection", "harvest reporting"]),
    ((32, 75), r"QUOTAS", ["quotas", "season dates"]),
    ((32, 75), r"HOOF", ["elk hoof health"]),
    ((32, 75), r"WOLF", ["wolves and coyotes"]),
    ((32, 75), r"VIOLATORS", ["unlawful acts and penalties"]),
    ((32, 75), r"SAFELY", ["hunter safety"]),
    ((32, 75), r"AUCTION|RAFFLE", ["raffle and auction tags", "season dates"]),
    ((32, 75), r"PREMIUM", ["application and draw", "season dates", "bag limits"]),
    ((32, 75), r"MAP AVAILABILITY|Hunt Area|DEER HUNT AREAS", ["unit boundaries and maps"]),
    ((32, 75), r"BAG LIMIT|Bag Limit", ["bag limits"]),
    ((32, 75), r"Furbearers", ["furbearers and trapping"]),
    ((32, 75), r"Additional Regulations", ["species rules by season", "weapons and ammunition"]),
    ((32, 75), r"", ["season dates", "bag limits"]),
    ((77, 86), r"", ["unit boundaries"]),
    ((87, 89), r"DOGS", ["dogs", "wildlife areas and refuges"]),
    ((87, 89), r"", ["motor vehicles and travel management areas", "wildlife areas and refuges"]),
    ((90, 93), r"PARKING", ["wildlife areas and refuges", "licenses and permits"]),
    ((90, 93), r"", ["wildlife areas and refuges"]),
    ((94, 95), r"", ["definitions"]),
    ((106, 106), r"TRANSFER", ["transport and possession", "tagging"]),
    ((96, 106), r"", ["hunt area boundaries"]),
]
# Two seasons' extra rules carry more than weapons.
FIX = {
    (62, "Additional Regulations"): ["motor vehicles and hunting", "hunters with disabilities"],
    (64, "Additional Regulations"): ["once in a lifetime", "check-in and inspection", "party applications"],
    (66, "Additional Regulations"): ["once in a lifetime", "check-in and inspection", "party applications"],
    (40, "Additional Regulations"): ["season dates", "archery equipment", "application deadlines and tag sales"],
    (58, "Additional Regulations"): ["season dates", "archery equipment", "application deadlines and tag sales"],
    (36, "Additional Regulations"): ["weapons and ammunition", "bag limits"],
    (44, "Additional Regulations"): ["weapons and ammunition", "bag limits"],
    (51, "Additional Regulations"): ["weapons and ammunition"],
}
RESIDENCY = {
    (16, "Nonresident Applicants"): "NR",
    (24, "Youth First Time Hunt Program"): "R",
    (24, "Who May Apply:"): "R",
    (28, "Nonresident Members of the Uniformed Services"): "NR",
    (28, "Resident Disabled Veteran License"): "R",
    (10, "RESIDENT SENIOR AND PIONEER"): "R",
    (28, "Tag Sales Deadlines"): "R",
    (28, "Uniformed Services Active Duty Controlled Hunt Tags"): "R",
}


def topics(s):
    if (s["page"], s["section"]) in FIX:
        return FIX[(s["page"], s["section"])]
    where = " > ".join(dict.fromkeys([*s["path"], s["section"]]))
    for (a, b), rx, t in TOPICS:
        if a <= s["page"] <= b and re.search(rx, where):
            return t
    raise SystemExit(f"no topic for page {s['page']}: {where}")


def species(s):
    where = " > ".join(s["path"])
    for k, v in SERIES:
        if k in where:
            return v
    if s["path"][0] == "PREMIUM HUNTS" and len(s["path"]) > 2:
        return {"L": ["deer"], "N": ["pronghorn"], "M": ["elk"]}[re.match(r"HUNT ([LMN])", s["section"]).group(1)]
    if re.search(r"DEER HUNT AREA", where):
        return ["deer"]
    if re.search(r"WOLF|VIOLATORS", s["section"]):
        return ["all"]
    if s["page"] in (5, 48):
        return ALL_DEER_ELK
    if 32 <= s["page"] <= 74 or 96 <= s["page"] <= 106:
        for rx, v in CHAPTER_SPECIES:
            if re.search(rx, s["path"][0]) and s["path"][0] != "BIG GAME AUCTION HUNTS":
                return v
    return ["all"]


def main(src, out):
    d = json.load(open(src))
    used = set()
    records = []
    for n, s in enumerate(d["sections"], 1):
        key = (s["page"], s["section"])
        used.add(key)
        path = s["path"]
        pr = [s["page"] + PRINTED, s["page_end"] + PRINTED]
        records.append({
            "state": "OR", "year": YEAR, "id": f"OR-REG-{n:04d}", "section": s["section"], "topic": topics(s), "text": s["text"], "applies_to": species(s),
            "residency": RESIDENCY.get(key, "all"),
            "source": {"file": FILE, "page": s["page"], "page_end": s["page_end"], "printed_page": pr[0] if pr[0] == pr[1] else f"{pr[0]}–{pr[1]}", "booklet": BOOKLET, "url": f"{URL}#page={s['page']}", "published": PUBLISHED, "line": s["text"][:200]},
            "extra": {"booklet": BOOKLET, "chapter": path[0], "section_path": path},
        })
    stale = [k for k in [*FIX, *RESIDENCY] if k not in used]
    assert not stale, f"labels for sections that are gone: {stale}"
    json.dump({
        "state": "OR", "file": "regulations", "agency": "Oregon Department of Fish and Wildlife",
        "sources": [{"booklet": BOOKLET, "file": FILE, "url": URL, "published": PUBLISHED, "read": READ, "pages": d["pages"], "pages_without_rules": d["skip"], "pages_of_hunt_tables_only": d["hunt_tables"]}],
        "not_loaded": ["Oregon Game Bird Regulations", "Oregon Furbearer Trapping and Hunting Regulations"],
        "made_by": "scripts/oregon-rules/ (read_booklet.py, check_booklet.py, build_regulations.py)",
        "record_count": len(records), "records": records,
    }, open(out, "w"), ensure_ascii=False, indent=1)
    open(out, "a").write("\n")
    by = {}
    for r in records:
        by[r["topic"][0]] = by.get(r["topic"][0], 0) + 1
    print(len(records), "records;", ", ".join(f"{k} {v}" for k, v in sorted(by.items(), key=lambda x: -x[1])))


if __name__ == "__main__":
    main(*sys.argv[1:])

#!/usr/bin/env python3
"""Sections read from ODFW's three booklets -> data/regulations/oregon.json, in the shape of the other states' files.

  python3 -I scripts/oregon-rules/build_regulations.py <big_game.json> <game_birds.json> <furbearers.json> <out.json>

`section` and `text` are ODFW's words as the read_*.py scripts found them. `topic`, `applies_to` and `residency` are
HuntPlan's search labels, given here by chapter and heading, never by rewording the text. A section is filed under its
first topic. Every section must match a rule below, or the run stops.
"""
import json
import re
import sys

READ = "2026-12-28"  # the day the three files were downloaded and read
# One entry per booklet, in the order of the arguments. `printed` is what to add to a PDF page for the printed page.
# `published` is the date ODFW's own file or web address gives.
BOOKLETS = {
    "big game": {
        "year": 2027, "booklet": "2027 Oregon Big Game Hunting Regulations", "file": "27_BG_regs.pdf",
        "url": "https://myodfw.com/sites/default/files/2026-11/27_BG_regs.pdf", "published": "2026-11", "printed": -2,
    },
    "game birds": {
        "year": "2026-27", "booklet": "2026-27 Oregon Game Bird Regulations", "file": "26ORGB_LR_2026-07-08-181026_easr.pdf",
        "url": "https://www.eregulations.com/assets/docs/guides/26ORGB_LR_2026-07-08-181026_easr.pdf", "published": "2026-07-08", "printed": -2,
    },
    "furbearers": {
        "year": "2026-28", "booklet": "Oregon Furbearer Trapping & Hunting Regulations, July 1, 2026 through June 30, 2028", "file": "2026_Furbearer-Regs_Final_web.pdf",
        "url": "https://myodfw.com/sites/default/files/2026-09/2026_Furbearer-Regs_Final_web.pdf", "published": "2026-09", "printed": 0,
    },
}

# ---- big game ----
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


# ---- game birds: (pattern on "path > section", topics), first match wins ----
BIRD_TOPICS = [
    (r"^WHAT.S NEW", ["what is new", "migratory game birds", "upland birds and wild turkey"]),
    (r"^Abbreviations", ["definitions"]),
    (r"^LICENSE, TAG, AND PERMIT FEES > YOUTH", ["fees", "youth", "licenses and permits"]),
    (r"^LICENSE, TAG, AND PERMIT FEES > DISABLED", ["fees", "veterans and military", "licenses and permits"]),
    (r"^LICENSE, TAG, AND PERMIT FEES", ["fees", "licenses and permits"]),
    (r"Residency Requirements", ["residency", "licenses and permits"]),
    (r"^LICENSING REQUIREMENTS > Youth", ["youth", "licenses and permits"]),
    (r"GROUSE WINGS", ["harvest reporting", "upland birds and wild turkey"]),
    (r"^LICENSING REQUIREMENTS", ["licenses and permits"]),
    (r"^SHOOTING HOURS|> Shooting Hours$", ["hunting hours"]),
    (r"^(KNOW BEFORE|YOUR OREGON|PROTECT OREGON|SUPPORT WILDLIFE|NEW TO|NOTICE)", ["general information"]),
    (r"> Definitions$", ["definitions"]),
    (r"Hunter Orange", ["hunter orange", "youth"]),
    (r"Decoys and Calls", ["decoys and calls"]),
    (r"Legal Weapons", ["weapons and ammunition"]),
    (r"^GENERAL HUNTING REGULATIONS > Trespass", ["trespass and private land"]),
    (r"Aircraft, Boats", ["motor vehicles, aircraft and drones", "drones and electronics"]),
    (r"Protected Birds", ["protected birds"]),
    (r"> Baiting", ["baiting"]),
    (r"Disguising Sex", ["evidence of sex"]),
    (r"Retrieval/Waste", ["meat care and waste"]),
    (r"> Tags and Permits", ["tagging", "licenses and permits"]),
    (r"Possession and Transport", ["transport and possession"]),
    (r"Hunting Prohibited|Other Restrictions", ["unlawful acts and penalties"]),
    (r"EMERGENCY CLOSURES", ["closed areas and refuges", "upland birds and wild turkey"]),
    (r"FIELD DRESSING", ["evidence of sex", "meat care and waste"]),
    (r"^GENERAL HUNTING REGULATIONS$", ["general information"]),
    (r"^MIGRATORY", ["migratory game birds", "season dates", "bag limits"]),
    (r"^NORTHWEST PERMIT", ["migratory game birds", "season dates", "licenses and permits"]),
    (r"^VETERANS", ["veterans and military", "migratory game birds", "season dates"]),
    (r"^UPLAND|^WILD TURKEY SEASONS > 20|Beardless", ["upland birds and wild turkey", "season dates", "bag limits"]),
    (r"^WILD TURKEY SEASONS > (Tagging|REPORTING TURKEY)", ["tagging", "upland birds and wild turkey"]),
    (r"^WILD TURKEY SEASONS > Reporting", ["harvest reporting", "upland birds and wild turkey"]),
    (r"^WILD TURKEY", ["upland birds and wild turkey"]),
    (r"^FALCONRY", ["falconry", "season dates"]),
    (r"^SMALL GAME", ["small game", "season dates", "bag limits"]),
    (r"SAFETY EDUCATION", ["hunter education", "youth"]),
    (r"^YOUTH", ["youth", "season dates"]),
    (r"^Mentored", ["mentored hunting", "youth"]),
    (r"Travel Management", ["motor vehicles and travel management areas", "access to private land"]),
    (r"^ACCESS", ["access to private land"]),
    (r"DOGS ON DEPT", ["dogs", "wildlife areas and refuges"]),
    (r"^Protect Your Dog", ["dogs"]),
    (r"PARKING PERMIT", ["wildlife areas and refuges", "licenses and permits"]),
    (r"AVIAN INFLUENZA", ["avian influenza in wild birds"]),
    (r"^STATE (WILDLIFE|AND FEDERAL)", ["wildlife areas and refuges"]),
    (r"^DISABILITIES", ["hunters with disabilities", "licenses and permits"]),
    (r"^RESERVATION", ["application and draw"]),
    (r"^WILDLIFE AREA RESERVATION", ["reservation hunts and the draw", "wildlife areas and refuges"]),
]
BIRD_SPECIES = [
    (r"Game Birds, including Wild Turkey, and Crows", ["game birds", "turkey", "crow"]), (r"^SMALL GAME HUNTING$", ["small game"]),
    (r"TURKEY|Turkey", ["turkey"]), (r"^SMALL GAME HUNTING > Unprotected", ["unprotected mammals"]), (r"^SMALL GAME|> Western Gray Squirrel may", ["western gray squirrel"]),
    (r"^NORTHWEST PERMIT|Goose Hunting Zones", ["goose"]), (r"Duck, Snipe", ["duck", "snipe", "mourning dove"]), (r"^VETERANS|Youth Waterfowl", ["waterfowl"]),
    (r"^MIGRATORY", ["migratory game birds"]), (r"SAGE-GROUSE", ["sage-grouse"]), (r"MOUNTAIN QUAIL", ["mountain quail"]), (r"FEE PHEASANT|Fee Pheasant", ["pheasant"]),
    (r"Grouse may only|GROUSE", ["grouse"]), (r"Chukar Hunt", ["chukar"]), (r"^UPLAND|Upland|UPLAND", ["upland game birds"]),
]

# ---- furbearers ----
FUR_TOPICS = [
    (r"FEES$", ["fees", "licenses and permits", "furbearers and trapping"]),
    (r"^LICENSE", ["licenses and permits", "furbearers and trapping"]),
    (r"^DEFINITIONS > RESIDENT$", ["residency", "definitions"]),
    (r"^DEFINITIONS", ["definitions"]),
    (r"Mandatory Reporting|^FURTAKER HARVEST", ["harvest reporting", "furbearers and trapping"]),
    (r"Trapper Education", ["trapper and hunter education", "furbearers and trapping"]),
    (r"Possession and Sale", ["transport and possession", "furbearers and trapping"]),
    (r"^SPECIAL AREA|AREAS CLOSED|Closure Map", ["closed areas and refuges", "furbearers and trapping"]),
    (r"SEASONS", ["furbearers and trapping", "season dates", "bag limits"]),
    (r"^SPECIAL BOBCAT.*(Ownership Tag|OWNERSHIP TAGS|Record Card)", ["tagging", "furbearers and trapping"]),
    (r"WOL(F|VES)", ["wolves and coyotes", "furbearers and trapping"]),
    (r"", ["furbearers and trapping"]),
]
FUR_SPECIES = [
    (r"BOBCAT|Bobcat", ["bobcat", "river otter"]), (r"BEAVER|Beaver", ["beaver"]), (r"RED FOX", ["red fox"]), (r"^FISHER", ["fisher"]),
]
BIRD_RESIDENCY = {(8, "Nonresidents"): "NR", (6, "RESIDENT SENIOR AND PIONEER"): "R"}


def where(s):
    return " > ".join(dict.fromkeys([*s["path"], s["section"]]))


def first(rules, s):
    for rx, v in rules:
        if re.search(rx, where(s)):
            return v
    return None


def big_game_topics(s):
    if (s["page"], s["section"]) in FIX:
        return FIX[(s["page"], s["section"])]
    for (a, b), rx, t in TOPICS:
        if a <= s["page"] <= b and re.search(rx, where(s)):
            return t
    return None


def big_game_species(s):
    path = " > ".join(s["path"])
    for k, v in SERIES:
        if k in path:
            return v
    if s["path"][0] == "PREMIUM HUNTS" and len(s["path"]) > 2:
        return {"L": ["deer"], "N": ["pronghorn"], "M": ["elk"]}[re.match(r"HUNT ([LMN])", s["section"]).group(1)]
    if re.search(r"DEER HUNT AREA", path):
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


LABELS = {
    "big game": (big_game_topics, big_game_species, RESIDENCY),
    "game birds": (lambda s: first(BIRD_TOPICS, s), lambda s: first(BIRD_SPECIES, s) or ["game birds"], BIRD_RESIDENCY),
    "furbearers": (lambda s: first(FUR_TOPICS, s), lambda s: first(FUR_SPECIES, s) or ["furbearers"], {}),
}


def main(*args):
    *inputs, out = args
    assert len(inputs) == len(BOOKLETS), f"give one sections file for each of: {', '.join(BOOKLETS)}"
    records, sources = [], []
    for src, (name, b) in zip(inputs, BOOKLETS.items()):
        d = json.load(open(src))
        topics, species, residency = LABELS[name]
        used = set()
        for s in d["sections"]:
            key = (s["page"], s["section"])
            used.add(key)
            topic = topics(s)
            if not topic:
                raise SystemExit(f"no topic for {name} page {s['page']}: {where(s)}")
            path = s["path"]
            pr = [s["page"] + b["printed"], s["page_end"] + b["printed"]]
            records.append({
                "state": "OR", "year": b["year"], "id": f"OR-REG-{len(records) + 1:04d}", "section": s["section"], "topic": topic, "text": s["text"], "applies_to": species(s),
                "residency": residency.get(key, "all"),
                "source": {"file": b["file"], "page": s["page"], "page_end": s["page_end"], "printed_page": pr[0] if pr[0] == pr[1] else f"{pr[0]}–{pr[1]}", "booklet": b["booklet"], "url": f"{b['url']}#page={s['page']}", "published": b["published"], "line": s["text"][:200]},
                "extra": {"booklet": b["booklet"], "chapter": path[0], "section_path": path},
            })
        stale = [k for k in [*residency, *(FIX if name == "big game" else [])] if k not in used]
        assert not stale, f"labels for {name} sections that are gone: {stale}"
        sources.append({"booklet": b["booklet"], "file": b["file"], "url": b["url"], "published": b["published"], "read": READ, "pages": d["pages"], "sections": len(d["sections"]), "pages_without_rules": d["skip"], "pages_of_hunt_tables_only": d["hunt_tables"]})
    json.dump({
        "state": "OR", "file": "regulations", "agency": "Oregon Department of Fish and Wildlife",
        "sources": sources,
        "made_by": "scripts/oregon-rules/ (read_booklet.py, read_game_birds.py, read_furbearers.py, check_booklet.py, build_regulations.py)",
        "record_count": len(records), "records": records,
    }, open(out, "w"), ensure_ascii=False, indent=1)
    open(out, "a").write("\n")
    by = {}
    for r in records:
        by[r["topic"][0]] = by.get(r["topic"][0], 0) + 1
    print(len(records), "records;", ", ".join(f"{k} {v}" for k, v in sorted(by.items(), key=lambda x: -x[1])))


if __name__ == "__main__":
    main(*sys.argv[1:])

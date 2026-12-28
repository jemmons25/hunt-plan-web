#!/usr/bin/env python3
"""Second, independent read of the booklet (poppler's pdftotext) set against read_booklet.py's sections (PyMuPDF).

  python3 -I scripts/oregon-rules/check_booklet.py <booklet.pdf> <sections.json> [report.json]

1. Every word of every section is on the page(s) the section cites, as often as the sections of that page use it.
2. Every run of text (sentence, list line, table cell) is printed on that page in the same order of letters.
3. The other way round: the words poppler reads on a page that are in no section and not in `left_out` are listed, to
   be looked at by a person (map labels, sideways print and advertisements read differently by the two programs).
Exits 1 when a section fails 1 or 2.
"""
import collections
import json
import re
import subprocess
import sys
import unicodedata

PLAIN = str.maketrans("¹²ᵃᵇᶜᵈ", "12abcd")


def norm(t):
    t = unicodedata.normalize("NFKC", t.translate(PLAIN)).lower()
    return re.sub(r"[^a-z0-9$%#&@+=]+", "", t)


def words(t):
    # Hyphens and slashes at a line end can fall either way, so words are compared without punctuation.
    t = unicodedata.normalize("NFKC", t.translate(PLAIN)).lower().replace("\u00ad", "")
    return re.findall(r"[a-z0-9$%#&@+=]+", t)


def poppler(pdf, *opts):
    out = subprocess.run(["pdftotext", *opts, "-enc", "UTF-8", pdf, "-"], capture_output=True, check=True).stdout.decode()
    return out.split("\f")


def main(pdf, path, report=None):
    d = json.load(open(path))
    raw, flow = poppler(pdf, "-raw"), poppler(pdf)
    skip = {int(k) for k in d["skip"]}
    letters = {n: (norm(raw[n - 1]), norm(flow[n - 1])) for n in range(1, d["pages"] + 1)}
    bad = []
    for s in d["sections"]:
        pages = range(s["page"], s["page_end"] + 1)
        for run in re.split(r"\n| \| |(?<=[.;:!?]) (?=[A-Z•»(“])", s["text"]):
            run = re.sub(r"^(AREA #|UNIT\(S\)|CLOSURE NAME|EFFECTIVE PERIOD|LOCATION|AREA NAME|REGULATION): ", "", run)  # column headings
            k = norm(run)
            if not k or any(k in t for n in pages for t in letters[n]):
                continue
            # A run that crosses a column, a page or a picture: every stretch of 5 words must be printed together,
            # except the few across the break.
            # A web address can break there too: then its two ends are printed whole.
            ends = lambda t: (max(i for i in range(len(k) + 1) if k[:i] in t), max(i for i in range(len(k) + 1) if k[len(k) - i:] in t))
            if "/" in run and any(a + b >= len(k) and min(a, b) > 5 for n in pages for t in letters[n] for a, b in [ends(t)]):
                continue
            ws = run.split()
            miss = [i for i in range(max(1, len(ws) - 4)) if not any(norm(" ".join(ws[i:i + 5])) in t for n in pages for t in letters[n])]
            groups = sum(1 for i, m in enumerate(miss) if i == 0 or m != miss[i - 1] + 1)
            have = collections.Counter(c for n in pages for c in letters[n][0])
            if len(ws) <= 5 or groups > 2 or len(miss) > 5 * groups or collections.Counter(k) - have:
                bad.append([s["page"], s["section"], run])
    lost = []
    for n in range(1, d["pages"] + 1):
        if n in skip:
            continue
        held = norm("".join(s["text"] + s["section"] + "".join(s["path"]) for s in d["sections"] if s["page"] <= n <= s["page_end"]) + "".join(x[5] for x in d["left_out"] if x[0] == n))
        gone = [w for w in words(flow[n - 1]) if w not in held and w != str(n - 2)]  # n - 2: the printed page number
        if gone:
            lost.append([n, " ".join(gone)])
    if report:
        json.dump({"not_printed": bad, "lost": lost}, open(report, "w"), ensure_ascii=False, indent=1)
    for b in bad:
        print("NOT AS PRINTED", *b)
    for n, gone in lost:
        print("LOOK AT", n, gone[:300])
    print(f"{len(d['sections'])} sections; {len(bad)} runs not as printed; {len(lost)} pages where poppler reads words no list holds")
    return bool(bad)


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:]))

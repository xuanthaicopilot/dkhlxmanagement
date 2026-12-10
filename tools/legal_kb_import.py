"""Normalize a private legal seed pack offline. Never connects to or publishes to a service."""
import argparse
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
import unicodedata

SCHEMA = "dkhlx-legal-import-v1"
EXPECTED = dict(DUNG=53, GO_QUARANTINE=22, HA_QUARANTINE=23,
                KHONG_KIEM_CHUNG_DUOC=55, NGUON_YEU=16, THIEU_DIEU_KIEN=3, SAI=1)
PRIOR = {"review": 97, "quarantine": 76}


def norm(value):
    return re.sub(r"[^a-z0-9]+", "_", "".join(c for c in unicodedata.normalize(
        "NFD", str(value).lower().replace("đ", "d")) if not unicodedata.combining(c))).strip("_")


def save_private(path, data):
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as stream:
        tmp = Path(stream.name)
        try:
            json.dump(data, stream, ensure_ascii=False, indent=2)
            stream.write("\n")
            stream.flush()
            os.fsync(stream.fileno())
        except BaseException:
            tmp.unlink(missing_ok=True)
            raise
    os.replace(tmp, path)


def index(rows, key, label):
    result = {}
    for record in rows:
        val = record.get(key)
        if not isinstance(val, str) or not val.strip() or val in result:
            raise ValueError(f"{label}: missing or duplicate {key}: {val!r}")
        result[val] = record
    return result


def reconcile(seeds, reviews, expected=EXPECTED, prior=PRIOR):
    a, b = index(seeds, "slug", "seed"), index(reviews, "slug", "review")
    if a.keys() != b.keys():
        raise ValueError(f"unmatched exact slugs: missingReview={sorted(a.keys()-b.keys())}; extraReview={sorted(b.keys()-a.keys())}")
    histogram = Counter(r["verdict"] for r in reviews)
    statuses = Counter(r["priorStatus"] for r in seeds)
    if histogram != expected or statuses != prior:
        raise ValueError(f"count drift: actualVerdicts={dict(histogram)}; actualPrior={dict(statuses)}; expectedVerdicts={expected}; expectedPrior={prior}")
    return [dict(a[k], verdict=b[k]["verdict"], review=b[k]) for k in sorted(a)]

SLUG = r"([a-z0-9]+(?:-[a-z0-9]+)*)"
FORMATS = [
    ("pipe", re.compile(r"^\d+\. \*\*slug:\*\* `"+SLUG+r"`")),
    ("bold", re.compile(r"^\*\*slug:\*\* `"+SLUG+r"`")),
    ("h4", re.compile(r"^#### \d+\. "+SLUG+r"\s*$")),
    ("h3slug", re.compile(r"^### \d+\. slug: "+SLUG+r"\s*$")),
    ("quoted", re.compile(r"^\d+\. `"+SLUG+r"`")),
]
CORRECTION = re.compile(r"^### (b\.\d+)\b")
NAMES = {"seed":"kb-hat-giong-kien-thuc-phap-ly.md", "sources":"kb-nguon-phap-ly-chinh-thong.md",
         "watchlist":"kb-du-thao-va-lo-trinh-sua-doi-luat.md","prior":"kb-import-report.md",
         "verdicts":"DKHLX-review-verdicts-*.json"}


def seed_records(lines, name, quarantined):
    rows, notes = [], []
    current = None
    for line_no, line in enumerate(lines, 1):
        match = next(((fmt,m) for fmt,p in FORMATS if (m:=p.match(line))), None)
        correction = CORRECTION.match(line)
        if match:
            fmt,m = match
            slug = m[1]
            current = {"slug":slug,"title":slug.replace("-", " "), "priorStatus":"quarantine" if slug in quarantined else "review",
                       "sourceLocation":f"{name}:{line_no}", "line":line_no,"format":fmt,"body":line}
            rows.append(current)
        elif correction:
            current = {"id":correction[1],"sourceLocation":f"{name}:{line_no}","body":line}
            notes.append(current)
        elif line.startswith("#"):
            current = None
        elif current is not None:
            current["body"] += "\n" + line
    for r in rows + notes:
        r["body"] = r["body"].rstrip()
    return rows, notes


def tables(lines):
    headings, headers = {}, None
    for n,l in enumerate(lines,1):
        if (h:=re.match(r"^(#+) (.+)",l)):
            level = len(h[1])
            headings = {k:v for k,v in headings.items() if k<level}
            headings[level]=h[2]
        if not l.startswith("|"):
            headers=None
            continue
        cells=[x.strip() for x in re.split(r"(?<!\\)\|",l.strip().strip("|"))]
        if headers is None:
            headers=cells
            continue
        if all(re.fullmatch(r":?-+:?",x) for x in cells):
            continue
        if headers[:3]==["Nguồn","Nội dung / ngày","Tình trạng dùng"] and len(cells)==len(headers)-1:
            # First column combines identity and description in this registry layout.
            cells.insert(1,"")
        if len(headers)!=len(cells):
            raise ValueError(f"malformed table at line {n}")
        yield n,l,headers,cells,list(headings.values())


def registry_id(prefix, key):
    return prefix+"-"+hashlib.sha256(key.encode("utf-8")).hexdigest()[:24]


def registry(lines,name,watch=False):
    rows,updates=[],[]
    seen={}
    for n,l,h,c,sections in tables(lines):
        number=c[1] if h[0]=="#" else c[0]
        title=c[2] if h[0]=="#" else c[1] if h[0]=="Số hiệu" else c[0]
        key=number.split(" (")[0].split(",")[0].strip().casefold()
        urls=re.findall(r'https?://[^\s<>|]+',l)
        r=dict(id=registry_id("watch" if watch else "source", l if watch else key),documentNumber="" if watch else number,title=title,
               url=urls[0] if urls else "",body=l,sourceLocation=f"{name}:{n}",section=sections,columns=dict(zip(h,c)))
        if watch:
            rows.append(r)
        elif h[0]=="Văn bản":
            updates.append(r)
        elif h[0] in ("#","Số hiệu","Nguồn"):
            if key in seen:
                seen[key].setdefault("additionalEvidence",[]).append(r)
            else:
                seen[key]=r
                rows.append(r)
            # One combined row may explicitly enumerate multiple distinct technical standards.
            standards=re.findall(r"\bQCVN\s+\d+:\d+/[A-ZĐ]+",number)
            for j,standard in enumerate(standards[1:],2):
                rows.append(dict(r,id=registry_id("standard",standard),documentNumber=standard,title=standard))
        else:
            raise ValueError(f"unknown registry header at line {n}: {h[0]}")
    return rows,updates


def extract(pathmap):
    raw={k:p.read_bytes() for k,p in pathmap.items()}
    strings={k:v.decode("utf-8-sig") for k,v in raw.items()}
    prior=strings["prior"].splitlines()
    section=next(i for i,l in enumerate(prior) if l.strip()=="## Mục quarantine (slug)")
    qlist=[s.strip() for s in next(x for x in prior[section+1:] if x.strip()).split(",")]
    if len(qlist)!=len(set(qlist)) or len(qlist)!=PRIOR["quarantine"]:
        raise ValueError("prior quarantine list count/uniqueness mismatch")
    seed,notes=seed_records(strings["seed"].splitlines(),pathmap["seed"].name,set(qlist))
    if set(qlist)-{r["slug"] for r in seed}: raise ValueError("prior report references missing slug")
    if set(index(notes,"id","corrections"))!={f"b.{i}" for i in range(1,15)}: raise ValueError("correction IDs differ from b.1–b.14")
    verdicts=json.loads(strings["verdicts"])
    if verdicts["counts"]!=EXPECTED: raise ValueError("verdicts file declares unexpected counts")
    items=reconcile(seed,verdicts["items"])
    for r in items:
        v=r["review"]
        if v["original_status"]!=r["priorStatus"] or v["line"]!=r["line"]:
            raise ValueError(f"review line/prior status drift: {r['slug']}")
    sources,updates=registry(strings["sources"].splitlines(),pathmap["sources"].name)
    if len(sources)!=60: raise ValueError(f"source registry drift: {len(sources)} unique records, expected 60")
    watch,_=registry(strings["watchlist"].splitlines(),pathmap["watchlist"].name,True)
    if not watch: raise ValueError("empty watchlist")
    manifest=dict(inputs=[dict(role=k,name=p.name,sha256=hashlib.sha256(raw[k]).hexdigest()) for k,p in sorted(pathmap.items())],
                  expectedCount=173,itemCount=len(items),sourceCount=len(sources),watchCount=len(watch),correctionCount=len(notes),
                  priorCounts=PRIOR,verdictCounts=EXPECTED,autoPublish=False)
    return dict(schema=SCHEMA,manifest=manifest,items=items,sources=sources,watchlist=watch,corrections=notes,
                sourceUpdates=updates,registryText=strings["sources"],watchlistText=strings["watchlist"])


def main():
    p=argparse.ArgumentParser(description=__doc__)
    for flag in ("source-dir","out","report"): p.add_argument("--"+flag,type=Path,required=True)
    a=p.parse_args()
    source=a.source_dir.resolve()
    destinations=[a.out.resolve(),a.report.resolve()]
    repo=Path(__file__).resolve().parents[1]
    if source.is_relative_to(repo) or any(path.is_relative_to(repo) for path in destinations):
        p.error("use private input/output paths outside the checkout")
    if destinations[0]==destinations[1] or any(path.exists() for path in destinations):
        p.error("output and report must be different, unused private paths")
    try:
        paths={}
        for k,pattern in NAMES.items():
            found=list(source.glob(pattern))
            if len(found)!=1: raise ValueError(f"{k}: expected one {pattern}, found {len(found)}")
            paths[k]=found[0]
        for role,pattern in (("reviewNotes","DKHLX-review-cheo-*.md"),("reviewHandoff","kb-goi-review-cheo-*.md")):
            found=list(source.glob(pattern))
            if len(found)>1: raise ValueError(f"ambiguous optional input {role}")
            if found: paths[role]=found[0]
        bundle=extract(paths)
    except (ValueError,KeyError,StopIteration,IndexError,TypeError,OSError) as e:
        save_private(destinations[1],dict(ok=False,error=f"{type(e).__name__}: {e}"))
        print("Reconciliation failed; inspect private report. No bundle emitted.")
        return 1
    save_private(destinations[0],bundle)
    save_private(destinations[1],dict(ok=True,manifest=bundle["manifest"]))
    print(f"Private bundle written: {len(bundle['items'])} unpublished items; no network or database access.")
    return 0


if __name__=="__main__": raise SystemExit(main())

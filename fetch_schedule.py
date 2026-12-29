import os
import sys
import argparse
import datetime
import urllib.request
import re
import json
import html as H
import unicodedata
from difflib import SequenceMatcher
from pathlib import Path

USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"

def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "ignore")

def norm(s):
    s = H.unescape(s)
    s = s.replace("’", "'").replace("‘", "'").replace("–", "-").replace("—", "-")
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    s = s.lower()
    s = re.sub(r"[^a-z0-9 ]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s

def parse_images(url):
    page = fetch(url)
    items = re.findall(
        r'data-name="(.*?)".*?data-type="(.*?)".*?<img src="(.*?)"',
        page,
        re.DOTALL,
    )
    return [(H.unescape(n).strip(), img, t == "free") for n, t, img in items]

def build_lookup(items):
    lookup = {}
    for name, img, is_free in items:
        lookup[norm(name)] = (name, img, is_free)
    return lookup

# Manual aliases where the schedule names differ from iracing.com catalogue
CAR_ALIASES = {
    "dirt 358 modified": "DIRTcar 358 Small Block Modified",
    "nascar cup series next gen chevrolet camaro zl1": "Next Gen NASCAR Cup Series Chevrolet Camaro ZL1",
    "nascar truck toyota tundra trd pro": "NASCAR Truck Series Toyota Tundra TRD",
    "nascar cup series next gen ford mustang": "Next Gen NASCAR Cup Series Ford Mustang",
    "modified nascar whelen tour": "NASCAR Whelen Tour Modified",
    "legacy nascar cup chevrolet impala cot 2009": "NASCAR Chevrolet Impala SS COT circa 2013",
    "dirt late model limited": "DIRTcar Limited Late Model",
    "nascar cup series next gen toyota camry": "Next Gen NASCAR Cup Series Toyota Camry",
    "modified sk": "SK Modified Car",
    "dirt legends ford 34 coupe": "Dirt Legends Ford ’34 Coupe",
    "dirt late model pro": "DIRTcar Pro Late Model",
    "nascar truck ford f150": "NASCAR Truck Series Ford F-150",
    "usf 2000": "USF2000",
    "legends ford 34 coupe": "Legends Ford ’34 Coupe",
    "ford gte": "Ford GT GTE",
    "nascar o reilly toyota supra": "NASCAR O’Reilly Toyota Supra",
    "ford gt gt2": "Ford GT GTE",
    "nascar o reilly ford mustang": "NASCAR O’Reilly Ford Mustang",
    "stock car brasil chevrolet cruze": "Stockcar Brasil Chevrolet Cruze",
    "dirt late model super": "World of Outlaws Super Late Model",
    "stock car brasil toyota corolla": "Stockcar Brasil Toyota Corolla",
    "dirt big block modified": "Super DIRTcar Big Block Modified",
    "mercedes amg w13 e performance": "Mercedes-AMG F1 W13 E Performance",
    "nascar o reilly chevrolet camaro": "NASCAR O’Reilly Chevrolet Camaro",
}

def match_car(name, lookup, aliases):
    n = norm(name)
    if n in aliases:
        target = norm(aliases[n])
        if target in lookup:
            _, img, is_free = lookup[target]
            return img, is_free
    if n in lookup:
        _, img, is_free = lookup[n]
        return img, is_free
    n2 = re.sub(r"\(.*?\)", "", n).strip()
    if n2 in lookup:
        _, img, is_free = lookup[n2]
        return img, is_free
    for k, (_, img, is_free) in lookup.items():
        if n2 and len(n2) > 4 and (n2 in k or k in n2):
            return img, is_free
    return None, False

def match_track(name, lookup):
    base = name.split(" - ")[0]
    n = norm(base)
    if n in lookup:
        _, img, is_free = lookup[n]
        return img, is_free
    nf = norm(name)
    if nf in lookup:
        _, img, is_free = lookup[nf]
        return img, is_free
    for k, (_, img, is_free) in lookup.items():
        if n and len(n) > 3 and (n in k or k in n):
            return img, is_free
    toks = set(n.split())
    best = None
    best_free = False
    best_score = 0.0
    for k, (_, img, is_free) in lookup.items():
        kt = set(k.split())
        if not kt:
            continue
        score = len(toks & kt) / max(len(kt), 1)
        if score > best_score:
            best_score = score
            best = img
            best_free = is_free
    if best_score >= 0.5:
        return best, best_free
    return None, False

# ---------------------------------------------------------------------------
# Series artwork from the official iRacing series catalogue
# ---------------------------------------------------------------------------
SERIES_FILLER = {
    "series", "challenge", "cup", "tour", "championship", "by", "iracing",
    "presented", "the", "of", "and", "a", "fixed",
}

OFFICIAL_CAT_HINT = {
    "OVAL": {"NASCAR"},
    "SPORTS CAR": {"Sports Car"},
    "FORMULA CAR": {"Formula Car"},
    "DIRT OVAL": {"Dirt Oval"},
    "DIRT ROAD": {"Rallycross", "Off Road"},
    "UNRANKED": None,
}

def parse_series_images():
    """Parse https://www.iracing.com/series/ -> [{cat, label, image, url}]."""
    page = fetch("https://www.iracing.com/series/")
    parts = re.split(r"<h2[^>]*>(.*?)</h2>", page, flags=re.DOTALL)
    items = []
    seen = set()
    for i in range(1, len(parts), 2):
        cat = H.unescape(re.sub(r"<.*?>", "", parts[i])).strip()
        body = parts[i + 1]
        for comment, blk in re.findall(
            r"<!-- Grid Item: (.*?) -->(.*?)<!-- // Grid Item", body, re.DOTALL
        ):
            m = re.search(r'<img src="(.*?)"', blk)
            h = re.search(
                r'<h6>.*?<a href="(.*?)" class="item-desc">(.*?)</a>', blk, re.DOTALL
            )
            label = (
                H.unescape(re.sub(r"<.*?>", "", h.group(2))).strip()
                if h else H.unescape(comment).strip()
            )
            if not m or not label:
                continue
            img = H.unescape(m.group(1))
            url = H.unescape(h.group(1)).strip() if h else None
            key = (label, img)
            if key in seen:
                continue
            seen.add(key)
            items.append({"cat": cat, "label": label, "image": img, "url": url})
    return items

def series_base(name):
    base = re.sub(
        r"\s*[-–]?\s*20\d\d\s*[-–]?\s*Season(?:\s*\d+)?.*$", "", name, flags=re.I
    )
    return base.strip(" -–")

def series_is_fixed(name):
    return "fixed" in norm(name).split()

def series_key(name):
    s = norm(name)
    return " ".join(t for t in s.split() if t not in SERIES_FILLER)

# Manual aliases where the schedule name differs from iracing.com/series
# key: (series_base, fixed_flag or None) -> official series label
SERIES_ALIASES = {
    # OVAL
    ("Rookie Street Stock Series by Fanatec", None): "Street Stock FANATEC Series – Rookie",
    ("SK Modified Weekly Series", None): "SK Modified Series",
    ("CARS Tour Late Model Stocks - Fixed", None): "CARS Late Model Stock Tour – Fixed",
    ("CARS Tour Late Model Stocks", None): "CARS Late Model Stock Tour",
    ("NASCAR Gen 4 Cup Series", None): "Gen 4 Cup – Fixed",
    ("Street Stock Series by Next Level Racing", None): "Street Stock Next Level Racing Series – C",
    ("Winter iRacing NASCAR 87 Series", None): "Winter iRacing NASCAR 87 Series",
    ("Winter iRacing NASCAR Gen 4 Cup Series", None): "Winter iRacing NASCAR Gen 4 Cup",
    ("NASCAR 1987 Legends Cup", None): "NASCAR Legends Series",
    ("NASCAR O'Reilly Auto Parts Series - Fixed", None): "NASCAR iRacing Series",
    ("Jr Open Wheel Oval Challenge", None): "Jr Open Wheel Oval Challenge",
    ("Indy NXT Oval Series - Fixed", None): "Indy NXT Oval Series – Fixed",
    ("INDYCAR Series - Oval - Fixed", None): "INDYCAR Series – Oval – Fixed",
    ("NASCAR Tour Modified Series", None): "NASCAR Tour Modified Series",
    ("Super Late Model Series", None): "iRacing Super Late Model Series",
    ("NASCAR Class A Series", None): "NASCAR iRacing Class A Series",
    ("NASCAR Class A Series - Fixed", None): "NASCAR iRacing Class A Series",
    ("Silver Crown Cup", None): "iRacing Silver Crown Cup",
    ("Sprint Car Cup", None): "iRacing Sprint Car Cup",
    # SPORTS CAR
    ("Ford Mustang Challenge by Skip Barber", None): "Mustang Skip Barber Challenge – Fixed",
    ("Global Sports Car Challenge by Fanatec", None): "Fanatec Global Challenge",
    ("Spec Racer Ford Challenge", None): "S.C.C.A. Spec Racer Ford Challenge",
    ("Supercars Series - Australian Servers", None): "Supercars Series",
    ("GT3 Regional Tour by SensitHaptics - Americas", None): "iRacing GT3 Regional Tour by Sensit! – Americas",
    ("GT3 Regional Tour by SensitHaptics - Europe", None): "iRacing GT3 Regional Tour by Sensit! – Europe",
    ("GT3 Regional Tour by SensitHaptics-Asia Pacific", None): "iRacing GT3 Regional Tour by Sensit! – Asia Pacific",
    # FORMULA CAR
    ("FIA F4 Esports Regional Tour - America", None): "FIA F4 Esports Regional Tour – Americas",
    ("US Open Wheel D - USF 2000 Series", None): "US Open Wheel D – USF2000",
    ("iRacing Lotus 79 Grand Prix Series", None): "Classic Lotus Grand Prix",
    ("Lotus 49 Grand Prix Legends", None): "Grand Prix Legends",
    ("INDYCAR Series", None): "INDYCAR Series",
    ("INDYCAR Series - Fixed", None): "INDYCAR Series – Fixed",
    # DIRT OVAL
    ("Micro Non Wing Sprint Car Rookie Series", None): "Micro Winged Sprint Car Rookie",
    ("Big Block Modified Series", None): "Super DIRTcar Series – Big Block Modified",
    ("Big Block Modified Series", True): "Super DIRTcar Series – Big Block Modified – Fixed",
    ("Big Block Modified Series - Fixed", True): "Super DIRTcar Series – Big Block Modified – Fixed",
    ("DIRTcar Class C Dirt Street Stock Series", None): "DIRTcar Class C Street Stock Series",
    ("Outlaw Micro Showdown", None): "Millbridge Micro Showdown",
    ("World of Outlaws Sprint Car Series", None): "World of Outlaws NOS Energy Sprint Car Series",
    ("World of Outlaws Sprint Car Series", True): "World of Outlaws NOS Energy Sprint Car Series – Fixed",
    # DIRT ROAD
    ("FIA Cross Car Championship", None): "FIA Cross Car Series",
    ("Advanced Pro2 Lite Off Road Series", None): "Advanced Pro 2 Lite Off Road Series",
    # UNRANKED
    ("Dallara DW12 Dash", None): "Dallara Dash",
    ("NASCAR Carburetor Cup", None): "Carburetor Cup",
    ("NASCAR Pickup Cup", None): "PickUp Cup",
}

def build_series_matcher(items):
    by_label = {it["label"]: it for it in items}
    by_key = {}
    for it in items:
        by_key.setdefault(series_key(it["label"]), []).append(it)

    def fuzzy(pool, key):
        best, best_score = None, 0.0
        for it in pool:
            other = series_key(it["label"])
            if not other:
                continue
            ta, tb = set(key.split()), set(other.split())
            jac = len(ta & tb) / max(1, len(ta | tb))
            ratio = SequenceMatcher(None, " ".join(sorted(ta)), " ".join(sorted(tb))).ratio()
            score = max(jac, ratio * 0.9)
            if score > best_score:
                best, best_score = it, score
        return best, best_score

    def match(series_name, category):
        base = series_base(series_name)
        fixed = series_is_fixed(series_name)
        # 1. Manual aliases
        for alias_key in ((base, fixed), (base, None)):
            label = SERIES_ALIASES.get(alias_key)
            if label and label in by_label:
                return by_label[label]
        # 2. Exact normalized key (prefer same fixedness)
        key = series_key(base)
        cands = by_key.get(key, [])
        if cands:
            same = [it for it in cands if series_is_fixed(it["label"]) == fixed]
            hint = OFFICIAL_CAT_HINT.get(category)
            pool = same or cands
            if hint:
                hinted = [it for it in pool if it["cat"] in hint]
                pool = hinted or pool
            return pool[0]
        # 3. Fuzzy fallback within category hint
        hint = OFFICIAL_CAT_HINT.get(category)
        pool = [it for it in items if not hint or it["cat"] in hint] or items
        best, score = fuzzy(pool, key)
        if best and score >= 0.80:
            return best
        # 4. Global fuzzy fallback
        best, score = fuzzy(items, key)
        if best and score >= 0.84:
            return best
        return None

    return match

# ---------------------------------------------------------------------------
# Race frequency (timeslots) parsing
# ---------------------------------------------------------------------------
DAY_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
DAY_RE = re.compile(
    r"\b(mon(?:day|days)?|tue(?:s|sday|sdays)?|wed(?:nesday|nesdays)?|"
    r"thu(?:rs|rsday|rsdays)?|fri(?:day|days)?|sat(?:urday|urdays)?|sun(?:day|days)?)\b",
    re.I,
)


def _day_abbr(token):
    key = token[:3].lower()
    return {"mon": "Mon", "tue": "Tue", "wed": "Wed", "thu": "Thu", "fri": "Fri", "sat": "Sat", "sun": "Sun"}[key]


def _parse_weekly_gmt(text):
    low = text.lower()
    biweekly = "every other" in low
    work = re.sub(r"\band\s+(?=(?:mon|tue|wed|thu|fri|sat|sun))", ", ", low)
    chunks = [c.strip() for c in work.split(",")]
    found = {}
    cur_day = None
    for chunk in chunks:
        m = DAY_RE.search(chunk)
        if m:
            cur_day = _day_abbr(m.group(1))
        if not cur_day:
            continue
        nums = [int(x) for x in re.findall(r"\b(\d{1,2})\b", chunk)]
        for h in nums:
            if 0 <= h <= 23:
                found.setdefault(cur_day, set()).add(h)
    slots = []
    for day in DAY_ORDER:
        if day in found:
            slots.append({"day": day, "times": [f"{h:02d}:00" for h in sorted(found[day])]})
    return {"kind": "weekly", "raw": text, "biweekly": biweekly, "slots": slots}


def parse_timeslots(raw):
    """Parse iRacingHub 'Race frequency' text into a structured timeslot rule.

    interval: {period_min: 30|60|120, minutes: [..], hour_parity: 'even'|'odd'|None}
    weekly:   {biweekly: bool, slots: [{day: 'Sat', times: ['02:00', ...]}]}
    special:  one-off schedule (raw text only)
    """
    text = re.sub(r"\s+", " ", raw or "").strip()
    if not text:
        return {"kind": "unknown", "raw": ""}

    low = text.lower()
    note = None
    main = text
    if "open qualifier" in low and " - " in text:
        left, right = text.split(" - ", 1)
        note = left.strip()
        main = right.strip()
    elif "|" in text:
        parts = [p.strip() for p in text.split("|")]
        main = parts[0]
        note = " · ".join(p for p in parts[1:] if p)
    low = main.lower()

    # One-off dated schedule, e.g. Chili Bowl: "Race at 2 and 15 GMT Dec 15th - 19th ..."
    if re.search(r"\b(dec|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov)\b", low) or re.search(r"\b\d{1,2}(?:st|nd|rd|th)\b", low):
        return {"kind": "special", "raw": text, "note": note}

    # Fixed GMT times on specific weekdays
    if DAY_RE.search(low) and "gmt" in low:
        res = _parse_weekly_gmt(main)
        res["raw"] = text
        if note:
            res["note"] = note
        return res

    # Repeating interval schedule
    if re.search(r"(30 minutes|thirty minutes)", low):
        period = 30
    elif re.search(r"(2 hours|two hours)", low):
        period = 120
    elif re.search(r"(every hour|hourly|an hour|top of the hour|half past|on the hour|at the top|on the 00)", low):
        period = 60
    elif ":15" in low and ":45" in low:
        period = 30
    else:
        period = 60

    mins = set()
    for m in re.finditer(r":(\d{2})\b", low):
        v = int(m.group(1))
        if 0 <= v < 60:
            mins.add(v)
    for m in re.finditer(r"\b(\d{1,2})\s*past\b", low):
        v = int(m.group(1))
        if 0 <= v < 60:
            mins.add(v)
    # "at :00 & 30" / "at :15 and 45" — минуты без двоеточия после & / and
    for m in re.finditer(r"(?:&|\band\b)\s*:?(\d{2})\b", low):
        v = int(m.group(1))
        if 0 <= v < 60:
            mins.add(v)
    if "half past" in low:
        mins.add(30)
    if ("on the hour" in low or "top of the hour" in low or "the top of the hour" in low
            or re.search(r"on the 00\b", low) or re.search(r"\bthe 00\b", low)):
        mins.add(0)

    if not mins:
        if period == 30:
            mins = {0, 30}
        else:
            mins = {0}

    parity = None
    if period == 120:
        parity = "odd" if re.search(r"\bodd\b", low) else "even"

    res = {
        "kind": "interval",
        "raw": text,
        "period_min": period,
        "minutes": sorted(mins),
    }
    if parity:
        res["hour_parity"] = parity
    if note:
        res["note"] = note
    return res


def html_text(fragment):
    return re.sub(r"\s+", " ", H.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()


def guess_season(today=None):
    """Определить текущий сезон iRacing по дате.

    Сезоны iRacing длятся 12 недель: S1 стартует в начале января,
    далее S2 (~апрель), S3 (~июнь), S4 (~сентябрь). В декабре на
    iracinghub уже опубликовано расписание Season 1 следующего года.
    Точное значение всегда можно передать через --season.
    """
    today = today or datetime.date.today()
    y, m = today.year, today.month
    if m == 12:
        return f"{y + 1} Season 1"
    season = 1 if m <= 3 else 2 if m <= 6 else 3 if m <= 9 else 4
    return f"{y} Season {season}"


def main():
    ap = argparse.ArgumentParser(
        description="Обновить schedule.json из iracinghub.com одним запуском."
    )
    ap.add_argument(
        "output", nargs="?", default=None,
        help="путь к файлу результата (по умолчанию schedule.json рядом со скриптом)",
    )
    ap.add_argument(
        "--season", default=None,
        help='имя сезона, например "2027 Season 2" (по умолчанию определяется по дате)',
    )
    args = ap.parse_args()

    season = args.season or guess_season()
    print("Season: " + season)

    print("Fetching iRacingHub schedule...")
    schedule_html = fetch("https://iracinghub.com/iracing-schedule/")

    # Каталоги iracing.com — источник картинок и признака «входит в подписку».
    # Если какой-то из них недоступен, расписание всё равно соберётся
    # (просто без картинок у соответствующих сущностей).
    series_items = []
    try:
        print("Fetching iRacing series catalogue (series banners + URLs)...")
        series_items = parse_series_images()
    except Exception as e:
        print(f"WARNING: series catalogue unavailable ({e})")
    match_series = build_series_matcher(series_items)
    unmatched_series_images = set()

    try:
        print("Fetching iRacing car catalogue (images + free/paid)...")
        car_lookup = build_lookup(parse_images("https://www.iracing.com/cars/"))
    except Exception as e:
        print(f"WARNING: car catalogue unavailable ({e})")
        car_lookup = {}

    try:
        print("Fetching iRacing track catalogue (images + free/paid)...")
        track_lookup = build_lookup(parse_images("https://www.iracing.com/tracks/"))
    except Exception as e:
        print(f"WARNING: track catalogue unavailable ({e})")
        track_lookup = {}

    sections = re.findall(
        r'<section aria-labelledby=".*?"><h2 id=".*?">(.*?)</h2>(.*?)</section>',
        schedule_html,
        re.DOTALL,
    )
    if not sections:
        raise SystemExit(
            "ERROR: не удалось найти категории серий на iracinghub.com — "
            "вероятно, изменилась структура страницы и скрипт нужно обновить."
        )

    categories = {}
    total_series = 0
    unmatched_cars = set()
    unmatched_tracks = set()
    unmatched_frequencies = set()

    for category_name, content in sections:
        category_name = H.unescape(category_name).strip()
        details_list = re.findall(r"<details>(.*?)</details>", content, re.DOTALL)

        series_list = []
        for detail in details_list:
            series_match = re.search(r"<h3>(.*?)</h3>", detail)
            if not series_match:
                continue
            series_name = H.unescape(series_match.group(1)).strip()

            series_item = match_series(series_name, category_name)
            series_img = None
            series_url = None
            if series_item:
                series_img = series_item["image"]
                series_url = series_item.get("url")
            else:
                unmatched_series_images.add(series_name)

            # License requirement: "Class D (4.0) --> Pro/WC (4.0), Team racing"
            lic_match = re.search(r"<strong>License:</strong>\s*(.*?)<br>", detail, re.DOTALL)
            raw_license = H.unescape(lic_match.group(1)).strip() if lic_match else ""
            min_license = "Rookie"
            lm = re.match(r"(Rookie|Class\s+[A-D]|Class\s+[A-Z]|Pro/WC|Pro)\b", raw_license)
            if lm:
                token = lm.group(1)
                min_license = token.replace("Class", "").strip() if token.startswith("Class") else token
            license_flags = []
            if "Heat racing" in raw_license:
                license_flags.append("Heat racing")
            if "Team racing" in raw_license:
                license_flags.append("Team racing")

            cars_match = re.search(r"<strong>Cars:</strong>(.*?)<br>", detail)
            raw_cars = [c.strip() for c in cars_match.group(1).split(",")] if cars_match else []

            # Race frequency: "Races every 30 minutes at :15 and :45"
            freq_match = re.search(r"Race frequency:</strong>\s*(.*?)</p>", detail, re.DOTALL)
            frequency = html_text(freq_match.group(1)) if freq_match else ""
            timeslots = parse_timeslots(frequency)
            if not timeslots.get("raw"):
                unmatched_frequencies.add(series_name)

            cars = []
            for c in raw_cars:
                c_name = H.unescape(c).strip()
                if not c_name:
                    continue
                img, is_free = match_car(c_name, car_lookup, CAR_ALIASES)
                if not img:
                    unmatched_cars.add(c_name)
                cars.append({"name": c_name, "image": img, "free": bool(is_free)})

            rows = re.findall(
                r'<tr><th scope="row">(\d+)</th><td><time datetime="(.*?)">.*?</time></td><td>(.*?)</td><td>(.*?)</td></tr>',
                detail,
            )
            tracks = []
            for week, date, track_name, race_length in rows:
                track_name_clean = H.unescape(re.sub(r"<br>.*", "", track_name).strip())
                img, is_free = match_track(track_name_clean, track_lookup)
                if not img:
                    unmatched_tracks.add(track_name_clean)
                base = track_name_clean.split(" - ")[0].strip()
                config = track_name_clean.split(" - ", 1)[1].strip() if " - " in track_name_clean else None
                tracks.append({
                    "week": int(week),
                    "date": date,
                    "track": track_name_clean,
                    "base": base,
                    "config": config,
                    "length": race_length,
                    "image": img,
                    "free": bool(is_free),
                })

            if tracks:
                series_list.append({
                    "series": series_name,
                    "category": category_name,
                    "image": series_img,
                    "url": series_url,
                    "license": min_license,
                    "license_raw": raw_license,
                    "flags": license_flags,
                    "fixed": series_is_fixed(series_name),
                    "frequency": frequency,
                    "timeslots": timeslots,
                    "week_count": len(tracks),
                    "starts": tracks[0]["date"],
                    "ends": tracks[-1]["date"],
                    "cars": cars,
                    "tracks": tracks,
                })
                total_series += 1

        if series_list:
            categories[category_name] = series_list

    output = {
        "season": season,
        "generated_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sources": {
            "schedule": "https://iracinghub.com/iracing-schedule/",
            "series": "https://www.iracing.com/series/",
            "cars": "https://www.iracing.com/cars/",
            "tracks": "https://www.iracing.com/tracks/",
        },
        "categories": categories,
    }

    out_path = Path(args.output).expanduser() if args.output else Path(__file__).resolve().parent / "schedule.json"
    tmp_path = out_path.with_name(out_path.name + ".tmp")
    tmp_path.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp_path, out_path)

    print(f"Parsed {total_series} series across {len(categories)} categories.")
    print(f"Series images: {len(series_items)} official banners, unmatched series: {len(unmatched_series_images)}")
    kinds = {}
    for lst in categories.values():
        for s in lst:
            k = s["timeslots"].get("kind", "unknown")
            kinds[k] = kinds.get(k, 0) + 1
    print(f"Timeslots parsed: {kinds}; missing frequency: {len(unmatched_frequencies)}")
    if unmatched_series_images:
        print("Unmatched series images:", sorted(unmatched_series_images))
    if unmatched_cars:
        print(f"Unmatched cars ({len(unmatched_cars)}):", sorted(unmatched_cars))
    if unmatched_tracks:
        print(f"Unmatched tracks ({len(unmatched_tracks)}):", sorted(unmatched_tracks))
    print("Saved to schedule.json")

if __name__ == "__main__":
    main()

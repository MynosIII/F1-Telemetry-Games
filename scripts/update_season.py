"""Adds a finished season to the quiz data from a raw Jolpica dump.

Usage: python3 scripts/update_season.py data/jolpica-2026.json

Updates, in place:
- f1-driver-guess/data.js          (career stats for "¿Quién es el piloto?")
- f1_gps.json, f1_wins.json, f1_wins_with_images.json  (Higher or Lower)
- driver_statistics.csv, f1-bingo/driver_statistics.csv  (F1 Bingo)
- f1-bingo/faces.json, shared/driver_images.json  (photos for new drivers)

The dump comes from api.jolpi.ca (results, qualifying, sprint, drivers, standings).
Running it twice for the same season would count the season twice, so it refuses
when every driver of that season already lists it as their last year.
"""
import csv
import json
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://telemetry-one.com"

# Jolpica driverId -> name already used by the games, when they differ.
NAME_ALIASES = {}

# Photos for drivers new to the games (files live in telemetry-1).
NEW_FACE_ID = {
    "arvid_lindblad": "arvid_lindblad",
    "ryo_hirakawa": "ryo_hirakawa",
    "rafael_camara": "rafael_camara",
}

DEMONYM = {
    "British": "United Kingdom", "Japanese": "Japan", "Brazilian": "Brazil", "Swedish": "Sweden",
    "Italian": "Italy", "French": "France", "German": "Germany", "Spanish": "Spain", "Dutch": "Netherlands",
    "Australian": "Australia", "Mexican": "Mexico", "Finnish": "Finland", "Canadian": "Canada",
    "Argentine": "Argentina", "Argentinian": "Argentina", "Thai": "Thailand", "Monegasque": "Monaco",
    "New Zealander": "New Zealand", "Chinese": "China", "Danish": "Denmark", "American": "United States Of America",
}


def norm(s):
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower().replace("-", " ").strip()


def num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def season_stats(dump):
    races = dump["races"]
    season = int(races[0]["season"])
    stats = defaultdict(lambda: {"gps": 0, "wins": 0, "podiums": 0, "points": 0.0, "sprintPoints": 0.0,
                                 "grid1": 0, "poles": 0, "fastest": 0, "teams": []})
    info = {}
    for d in dump["drivers"]:
        info[d["driverId"]] = d
    for race in races:
        for r in race["Results"]:
            did = r["Driver"]["driverId"]
            info.setdefault(did, r["Driver"])
            s = stats[did]
            s["gps"] += 1
            pos = num(r.get("position"))
            if pos == 1:
                s["wins"] += 1
            if pos is not None and pos <= 3:
                s["podiums"] += 1
            s["points"] += num(r.get("points")) or 0
            if num(r.get("grid")) == 1:
                s["grid1"] += 1
            if r.get("FastestLap", {}).get("rank") == "1":
                s["fastest"] += 1
            team = r["Constructor"]["name"]
            if team not in s["teams"]:
                s["teams"].append(team)
    for q in dump.get("qualifying", []):
        for r in q.get("QualifyingResults", []):
            if r.get("position") == "1" and r["Driver"]["driverId"] in stats:
                stats[r["Driver"]["driverId"]]["poles"] += 1
    for sp in dump.get("sprints", []):
        for r in sp.get("SprintResults", []):
            did = r["Driver"]["driverId"]
            if did in stats:
                stats[did]["sprintPoints"] += num(r.get("points")) or 0
    standings = dump["driverStandings"][0]["DriverStandings"]
    champion = standings[0]["Driver"]["driverId"]
    names = {}
    for did, d in info.items():
        names[did] = NAME_ALIASES.get(did, f'{d["givenName"]} {d["familyName"]}')
    return season, stats, info, names, champion


def clean_points(p):
    return int(p) if float(p).is_integer() else round(p, 2)


def update_driver_guess(season, stats, info, names, champion):
    path = ROOT / "f1-driver-guess/data.js"
    text = path.read_text(encoding="utf-8")
    drivers = json.loads(text[text.index("["):text.rindex("]") + 1])
    by_name = {norm(d["name"]): d for d in drivers}
    if all(by_name.get(norm(names[did]), {}).get("lastYear") == season for did in stats):
        sys.exit(f"{season} is already in f1-driver-guess/data.js")
    added = []
    for did, s in stats.items():
        d = by_name.get(norm(names[did]))
        if d is None:
            d = {"name": names[did], "firstYear": season, "lastYear": season, "wcs": 0, "wins": 0,
                 "podiums": 0, "points": 0, "poles": 0, "gps": 0}
            drivers.append(d)
            by_name[norm(d["name"])] = d
            added.append(d["name"])
        d["lastYear"] = season
        d["wins"] += s["wins"]
        d["podiums"] += s["podiums"]
        d["points"] = clean_points(d["points"] + s["points"])
        d["poles"] += s["grid1"]  # same rule the original data used: started from P1
        d["gps"] += s["gps"]
        if did == champion:
            d["wcs"] += 1
    drivers.sort(key=lambda d: d["name"])
    path.write_text("const drivers = " + json.dumps(drivers, indent=2, ensure_ascii=False) + ";\n", encoding="utf-8")
    return added


def update_higher_lower(season, stats, names):
    for file, key in (("f1_gps.json", "gps"), ("f1_wins.json", "wins"), ("f1_wins_with_images.json", "wins")):
        path = ROOT / file
        rows = json.loads(path.read_text(encoding="utf-8"))
        by_name = {norm(r["driver"]): r for r in rows}
        for did, s in stats.items():
            if s[key] == 0:
                continue
            r = by_name.get(norm(names[did]))
            if r is None:
                r = {"driver": names[did], key: 0}
                rows.append(r)
            r[key] += s[key]
        rows.sort(key=lambda r: -r[key])  # stable: keeps the old order on ties
        path.write_text(json.dumps(rows, indent=2) + "\n", encoding="utf-8")


def update_bingo(season, stats, info, names, champion):
    path = ROOT / "driver_statistics.csv"
    with path.open(encoding="utf-8", newline="") as f:
        rows = list(csv.reader(f))
    header, body = rows[0], rows[1:]
    team_cols = [i for i, h in enumerate(header) if h.startswith("Team_")]
    year_cols = [i for i, h in enumerate(header) if h.startswith("Year_")]
    col = {h: i for i, h in enumerate(header)}
    by_name = {norm(r[0]): r for r in body}

    def ensure(prefix, cols, needed):
        while len(cols) < needed:
            n = len(cols) + 1
            insert_at = cols[-1] + 1
            header.insert(insert_at, f"{prefix}_{n}")
            for r in body:
                r.insert(insert_at, "")
            cols.append(insert_at)
            # shift later columns
            for other in (team_cols, year_cols):
                if other is not cols:
                    for k, c in enumerate(other):
                        if c >= insert_at:
                            other[k] = c + 1

    for did, s in stats.items():
        r = by_name.get(norm(names[did]))
        if r is None:
            r = [""] * len(header)
            r[0] = names[did]
            r[1] = DEMONYM.get(info[did].get("nationality"), "Unknown")
            for flag in ("Scored Point", "Had Podium", "Won Race", "Won Championship", "Had Pole Position", "Had Fastest Lap"):
                r[col[flag]] = "N"
            body.append(r)
            by_name[norm(r[0])] = r
        if s["points"] + s["sprintPoints"] > 0:
            r[col["Scored Point"]] = "Y"
        if s["podiums"]:
            r[col["Had Podium"]] = "Y"
        if s["wins"]:
            r[col["Won Race"]] = "Y"
        if did == champion:
            r[col["Won Championship"]] = "Y"
        if s["poles"]:
            r[col["Had Pole Position"]] = "Y"
        if s["fastest"]:
            r[col["Had Fastest Lap"]] = "Y"
        teams = [r[c] for c in team_cols if r[c]]
        for t in s["teams"]:
            if t not in teams:
                teams.append(t)
        years = [r[c] for c in year_cols if r[c]]
        if str(season) not in years:
            years.append(str(season))
        ensure("Team", team_cols, len(teams))
        ensure("Year", year_cols, len(years))
        for k, c in enumerate(team_cols):
            r[c] = teams[k] if k < len(teams) else ""
        for k, c in enumerate(year_cols):
            r[c] = years[k] if k < len(years) else ""
    body.sort(key=lambda r: r[0])
    for target in (path, ROOT / "f1-bingo/driver_statistics.csv"):
        with target.open("w", encoding="utf-8", newline="") as f:
            w = csv.writer(f, lineterminator="\n")
            w.writerow(header)
            w.writerows(body)


def update_photos(names):
    faces_path = ROOT / "f1-bingo/faces.json"
    faces = json.loads(faces_path.read_text(encoding="utf-8"))
    images_path = ROOT / "shared/driver_images.json"
    images = json.loads(images_path.read_text(encoding="utf-8"))
    for did, fid in NEW_FACE_ID.items():
        if did not in names:
            continue
        name = names[did]
        faces.setdefault(name, f"{SITE}/drivers/faces/{fid}.webp")
        images.setdefault(name, f"{SITE}/drivers/photos/{fid}.jpg")
    faces_path.write_text(json.dumps(dict(sorted(faces.items())), indent=0, ensure_ascii=False) + "\n", encoding="utf-8")
    images_path.write_text(json.dumps(images, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def main():
    dump = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    season, stats, info, names, champion = season_stats(dump)
    added = update_driver_guess(season, stats, info, names, champion)
    update_higher_lower(season, stats, names)
    update_bingo(season, stats, info, names, champion)
    update_photos(names)
    print(f"{season}: {len(stats)} drivers, champion {names[champion]}, new drivers: {', '.join(added) or 'none'}")


if __name__ == "__main__":
    main()

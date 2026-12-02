"""Match private Spotify artist IDs against an independently downloaded Wikidata catalog.

Usage:
  python origins_wikidata.py fetch /private/catalog/
  python origins_wikidata.py match /private/catalog/ artist-ids.json origins.json

The only outgoing requests download global, public catalogs. Matching is local.
Eligible people have a P19 birthplace. Ensembles, choirs and orchestras have a
P740 place of formation. A current ISO 3166-1 alpha-2 country must identify the
place. Multiple places can establish country-level agreement only when every
candidate resolves to that same country. Place candidates remain in evidence.
Artist identity requires one Spotify ID per input name and one Wikidata entity
claiming that Spotify ID.
"""
import argparse
import csv
import json
import re
import shutil
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

ENDPOINT = "https://qlever.dev/api/wikidata"
SOURCES = [
    {"title": "Wikidata (CC0), public catalog via QLever", "url": "https://qlever.dev/wikidata"},
    {"title": "Spotify artist ID (P1902)", "url": "https://www.wikidata.org/wiki/Property:P1902"},
    {"title": "Place of birth (P19)", "url": "https://www.wikidata.org/wiki/Property:P19"},
    {"title": "Location of formation (P740)", "url": "https://www.wikidata.org/wiki/Property:P740"},
]
SPARQL_PREFIX = """
PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
"""
# Use explicit group types to avoid labels and solo projects that have a formation location.
CONDITIONS = {
    "birthplace": "?artist wdt:P1902 ?spotify; wdt:P19 ?place; wdt:P31 wd:Q5 .",
    "formation": """
        VALUES ?groupType { wd:Q215380 wd:Q2088357 wd:Q42998 wd:Q131186 }
        ?artist wdt:P1902 ?spotify; wdt:P740 ?place; wdt:P31/wdt:P279* ?groupType .
        FILTER NOT EXISTS { ?artist wdt:P31 wd:Q5 }
        FILTER NOT EXISTS { ?artist wdt:P31 wd:Q7558495 }
    """,
}
COLUMNS = ["artist", "spotify", "place", "placeName", "country", "iso"]


def download_catalog(directory):
    directory.mkdir(exist_ok=True, parents=True)
    for kind, pattern in CONDITIONS.items():
        query = SPARQL_PREFIX + """
            SELECT DISTINCT ?artist ?spotify ?place ?placeName ?country ?iso WHERE {
        """ + pattern + """
            OPTIONAL { ?place rdfs:label ?placeName . FILTER (LANG(?placeName) = "en") }
            OPTIONAL { ?place wdt:P17? ?country . ?country wdt:P297 ?iso }
        }"""
        save_query(directory / f"{kind}.csv", query, COLUMNS)
    duplicates = SPARQL_PREFIX + """
        SELECT ?spotify (COUNT(DISTINCT ?artist) AS ?count) WHERE { ?artist wdt:P1902 ?spotify }
        GROUP BY ?spotify HAVING (COUNT(DISTINCT ?artist)>1)
    """
    save_query(directory / "ambiguous-ids.csv", duplicates, ["spotify", "count"])


def save_query(target, query, columns):
    request = Request(ENDPOINT + "?" + urlencode({"query": query, "action": "csv_export"}),
                      headers={"User-Agent": "ListeningAtlas/1.0 (public catalog research)", "Accept": "text/csv"})
    temporary = target.with_suffix(".part")
    with urlopen(request, timeout=180) as response, temporary.open("wb") as f:
        shutil.copyfileobj(response, f)
    with temporary.open(newline="") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != columns:
            raise ValueError(f"Unexpected columns in {target.name}")
        if columns == COLUMNS and next(reader, None) is None:
            raise ValueError(f"Empty {target.name}")
    temporary.replace(target)


def qid(uri):
    return uri.rsplit("/", 1)[-1]


def match_origins(directory, artist_ids, countries):
    with (directory / "ambiguous-ids.csv").open(newline="") as f:
        duplicate_ids = {row["spotify"] for row in csv.DictReader(f)}
    wanted = {ids[0] for ids in artist_ids.values() if len(ids) == 1}
    candidates = defaultdict(set)
    for kind in CONDITIONS:
        with (directory / f"{kind}.csv").open(newline="") as f:
            for row in csv.DictReader(f):
                if row["spotify"] in wanted:
                    candidates[row["spotify"]].add((
                        qid(row["artist"]), kind, qid(row["place"]), row["placeName"],
                        row["iso"], qid(row["country"])))
    result, conflicts = {}, {}
    counts = Counter()
    for name, ids in artist_ids.items():
        if len(ids) != 1 or not re.fullmatch(r"[A-Za-z0-9]{22}", ids[0]):
            counts["no_unique_spotify_id"] += 1
            continue
        if ids[0] in duplicate_ids:
            counts["ambiguous_wikidata_spotify_id"] += 1
            continue
        rows = candidates[ids[0]]
        if not rows:
            counts["no_wikidata_location"] += 1
            continue
        identities = {(entity, kind) for entity, kind, *_ in rows}
        places = {r[2] for r in rows}
        resolved_places = {r[2] for r in rows if r[4] in countries}
        valid_countries = {r[4] for r in rows if r[4] in countries}
        mixed_resolution = bool(resolved_places) and resolved_places != places
        if len(identities) != 1 or len(valid_countries) > 1 or mixed_resolution:
            conflicts[name] = [list(row) for row in sorted(rows)]
            counts["conflicting_statements"] += 1
            continue
        if not valid_countries:
            counts["no_current_iso_country"] += 1
            continue
        code = next(iter(valid_countries))
        entity, kind, place_id, label, _, country_id = next(row for row in sorted(rows) if row[-2] == code)
        property_id = "P19" if kind == "birthplace" else "P740"
        result[name] = {
            "country": code, "countryName": countries[code], "place": label,
            "placeQid": place_id, "countryQid": country_id, "spotifyArtistId": ids[0],
            "kind": kind, "source": f"https://www.wikidata.org/wiki/{entity}",
            "method": f"Unique Spotify artist ID (P1902) and Wikidata {property_id}, using the current ISO country of the place",
        }
        if len(places) > 1:
            record = result[name]
            record["place"] = ""
            record.pop("placeQid")
            record["candidatePlaces"] = [{"qid": q, "name": n} for q, n in sorted({(r[2], r[3]) for r in rows})]
            record["method"] += ". Multiple recorded places agree on country only."
            counts["country_only_agreement"] += 1
        counts[kind] += 1
    return {"artists": result, "sources": SOURCES, "coverage": dict(counts), "conflicts": conflicts}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    tasks = parser.add_subparsers(dest="action", required=True)
    fetch = tasks.add_parser("fetch")
    match = tasks.add_parser("match")
    for command in [fetch, match]:
        command.add_argument("directory", type=Path)
    match.add_argument("artist_ids", type=Path)
    match.add_argument("output", type=Path)
    match.add_argument("--countries", type=Path, default=Path("/usr/share/iso-codes/json/iso_3166-1.json"),
                       help="Path to ISO Codes project iso_3166-1.json")
    args = parser.parse_args()
    if args.action == "fetch":
        download_catalog(args.directory)
    else:
        iso_rows = json.loads(args.countries.read_text())["3166-1"]
        names = {r["alpha_2"]: r.get("common_name", r["name"]) for r in iso_rows}
        output = match_origins(args.directory, json.loads(args.artist_ids.read_text()), names)
        args.output.write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":")))

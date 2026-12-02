"""Resolve private archive artist names to sourced places of birth or group formation.

Usage: python origins.py HISTORY ENRICHMENT CATALOG ORIGIN_CATALOG OUTPUT [--download]
Optionally pass --wikidata FILE for independent birthplace/formation statements.
The origin catalog uses the dated MusicBrainz artist and area JSON dumps. Three
MusicBrainz Parquet tables provide independent release-title identity evidence.
All archive joins run locally. The optional download reads generic public snapshots.
To re-query additional artists, regenerate the name-to-ID file with --ids-only,
run origins_wikidata.py fetch and match, and rerun this script with --wikidata.
For a newer MusicBrainz release, change MB_DUMP and MB_REV together and use a
new cache directory. Verify the table schema when changing Parquet revisions.
"""
import argparse
import collections
import csv
import functools
import hashlib
import json
import re
import shutil
import sqlite3
import subprocess
import tarfile
import unicodedata
import urllib.request
from pathlib import Path
from zipfile import ZipFile

from enrich import parse_list, read_csv

MB_DUMP = "https://data.metabrainz.org/pub/musicbrainz/data/json-dumps/20261202-001001/"
MB_PARQUET = "https://huggingface.co/datasets/tompipe/musicbrainz"
MB_REV = "d53607bf7d7bf4f5c98a75871218e8747d258e9a"
RELEASE_TABLES = ("artist", "artist_credit_name", "release_group")
KINDS = {"Person": "birthplace", "Group": "formation", "Orchestra": "formation", "Choir": "formation"}
SPOTIFY_ID = re.compile(r"(?:https?://open\.spotify\.com/(?:intl-[^/]+/)?artist/|spotify:artist:)([A-Za-z0-9]{22})(?:[/?#].*)?$")
WIKIDATA_ID = re.compile(r"https?://(?:www\.)?wikidata\.org/(?:entity|wiki)/(Q[0-9]+)(?:[/?#].*)?$")


def normalized(value):
    return " ".join(unicodedata.normalize("NFKC", value).casefold().split())


def history_metadata(history, enrichment):
    names = set()
    duration = collections.Counter()
    tracks = set()
    albums = collections.defaultdict(set)
    for file in history.rglob("Streaming_History_*.json"):
        for row in json.loads(file.read_bytes()):
            name = row.get("master_metadata_album_artist_name")
            if not name or not row.get("master_metadata_track_name"):
                continue
            names.add(name)
            duration[name] += row["ms_played"]
            tracks.add((row.get("spotify_track_uri") or "").removeprefix("spotify:track:"))
            album = row.get("master_metadata_album_album_name")
            if album:
                albums[name].add(normalized(album))
    for tid in tracks:
        names.update(enrichment["tracks"].get(tid, {}).get("artists", []))
    return names, duration, tracks, albums


def spotify_identities(catalog, names, tracks):
    from_tracks = collections.defaultdict(set)
    by_name = collections.defaultdict(set)
    with ZipFile(catalog / "yama.zip") as zipped:
        for row in read_csv(zipped, "tracks.csv"):
            if row["id"] in tracks:
                for name, aid in zip(parse_list(row["artists"]), parse_list(row["id_artists"])):
                    if name in names:
                        from_tracks[name].add(aid)
        for row in read_csv(zipped, "artists.csv"):
            if row["name"] in names:
                by_name[row["name"]].add(row["id"])
    if (catalog / "modern-artists.raw").is_file():
        with (catalog / "modern-artists.raw").open(encoding="utf-8") as f:
            for row in csv.DictReader(f):
                if row["name"] in names:
                    by_name[row["name"]].add(row["id"])
    if (catalog / "extracted.sqlite").is_file():
        uris = ["spotify:track:" + t for t in tracks if t]
        with sqlite3.connect(catalog / "extracted.sqlite") as db:
            for i in range(0, len(uris), 400):
                chunk = uris[i:i + 400]
                placeholders = ",".join("?" for _ in chunk)
                query = f"SELECT artist_name,artist_uri FROM extracted WHERE track_uri IN ({placeholders})"
                for name, uri in db.execute(query, chunk):
                    if name in names and uri and uri.startswith("spotify:artist:"):
                        from_tracks[name].add(uri.removeprefix("spotify:artist:"))
    unique = {}
    ambiguous = set()
    for name in names:
        evidence = from_tracks.get(name) or by_name.get(name, set())
        if len(evidence) == 1:
            unique[name] = next(iter(evidence))
        elif len(evidence) > 1:
            ambiguous.add(name)
    return unique, ambiguous, set(from_tracks)


def download_public(directory):
    files = {k: MB_DUMP + k for k in ("artist.tar.xz", "area.tar.xz", "SHA256SUMS")}
    for table in RELEASE_TABLES:
        name = f"{table}-00000.parquet"
        files[name] = f"{MB_PARQUET}/resolve/{MB_REV}/data/{table}/{name}"
    for name, url in files.items():
        dst = directory / name
        if dst.is_file():
            continue
        tmp = dst.with_suffix(dst.suffix + ".downloading")
        with urllib.request.urlopen(url, timeout=180) as reader, tmp.open("wb") as writer:
            shutil.copyfileobj(reader, writer, 4 * 1024 * 1024)
        tmp.replace(dst)


def dump_records(directory, entity):
    try:
        from orjson import loads
    except ImportError:
        loads = json.loads
    # GNU xz decompresses independent blocks concurrently, with bounded memory.
    proc = subprocess.Popen(["xz", "-T4", "-dc", str(directory / f"{entity}.tar.xz")], stdout=subprocess.PIPE)
    try:
        with tarfile.open(fileobj=proc.stdout, mode="r|") as tar:
            for member in tar:
                if member.name == f"mbdump/{entity}":
                    for line in tar.extractfile(member):
                        yield loads(line)
        if proc.wait():
            raise RuntimeError(f"Failed to decompress MusicBrainz {entity} records")
    finally:
        proc.stdout.close()
        if proc.poll() is None:
            proc.kill()
            proc.wait()


def dump_checks(directory):
    sums = {name.lstrip("*"): sha for sha, name in
            (line.split() for line in (directory / "SHA256SUMS").read_text().splitlines())}
    for name in ("artist.tar.xz", "area.tar.xz"):
        with (directory / name).open("rb") as f:
            digest = hashlib.sha256()
            for chunk in iter(lambda: f.read(4 * 1024 * 1024), b""):
                digest.update(chunk)
            if digest.hexdigest() != sums[name]:
                raise ValueError(f"Checksum mismatch: {name}")


def area_countries(directory, iso_catalog=Path("/usr/share/iso-codes/json/iso_3166-1.json")):
    valid_codes = {r["alpha_2"] for r in json.loads(iso_catalog.read_bytes())["3166-1"]}
    areas = {}
    for row in dump_records(directory, "area"):
        parents = [r["area"]["id"] for r in row["relations"]
                   if r.get("target-type") == "area" and r.get("type") == "part of"
                   and r.get("direction") == "backward" and not r.get("ended")]
        codes = row.get("iso-3166-1-codes", [])
        areas[row["id"]] = (row["name"], codes if row["type"] == "Country" else [], parents)

    @functools.lru_cache(maxsize=None)
    def lookup(mbid):
        # If replicated places have paths into multiple countries, leave them unresolved.
        stack = [mbid]
        countries = {}
        visited = set()
        while stack:
            current = stack.pop()
            if current in visited or current not in areas:
                continue
            visited.add(current)
            name, codes, parents = areas[current]
            if codes:
                for code in codes:
                    if code in valid_codes:
                        countries[code] = name
            else:
                stack.extend(parents)
        return next(iter(countries.items())) if len(countries) == 1 else None
    return lookup


def release_evidence(directory, albums):
    import duckdb
    canon = collections.defaultdict(list)
    for name in albums:
        canon[normalized(name)].append(name)
    title_credits = collections.defaultdict(set)
    pairs = [(normalized(name), album) for name, titles in albums.items() for album in titles]
    with duckdb.connect(config={"threads": "3", "memory_limit": "1GB"}) as db:
        db.execute("CREATE TEMP TABLE archive(artist VARCHAR, album VARCHAR)")
        db.executemany("INSERT INTO archive VALUES (?,?)", pairs)
        query = """
            SELECT DISTINCT archive.artist, artists.gid, releases.name, releases.gid
            FROM read_parquet(?) AS artists
            JOIN read_parquet(?) AS credits ON artists.id = credits.artist
            JOIN read_parquet(?) AS releases USING (artist_credit)
            JOIN archive ON lower(artists.name) = archive.artist
                        AND lower(releases.name) = archive.album
        """
        files = [str(directory / f"{t}-00000.parquet") for t in RELEASE_TABLES]
        for name, artist, release, gid in db.execute(query, files).fetchall():
            # Self-titled albums are not independent name evidence. Generic release titles
            # commonly occur for unrelated homonyms and cannot identify an artist.
            title = normalized(release)
            if title == name or title in {"greatest hits", "the collection", "live", "best of", "anthology", "singles", "ep", "essential", "the best of", "the album"}:
                continue
            title_credits[(name, title)].add((artist, gid))
    found = collections.defaultdict(set)
    for (name, _), credits in title_credits.items():
        # A shared title, such as an original and its tribute version, cannot disambiguate homonyms.
        if len({mbid for mbid, _ in credits}) == 1:
            for original in canon[name]:
                found[original].update(credits)
    return found


def candidate_rows(directory, names, verified_ids):
    target_names = {normalized(n) for n in names}
    target_spotify = set(verified_ids.values())
    found = {}
    for row in dump_records(directory, "artist"):
        name_hit = normalized(row["name"]) in target_names
        spotify = set()
        wikidata = set()
        for relation in row["relations"]:
            if relation.get("target-type") != "url":
                continue
            url = relation["url"]["resource"]
            matched = SPOTIFY_ID.fullmatch(url)
            if matched:
                spotify.add(matched[1])
            elif "wikidata.org/" in url:
                matched = WIKIDATA_ID.fullmatch(url)
                if matched:
                    wikidata.add(matched[1])
        if name_hit or spotify.intersection(target_spotify):
            area = row.get("begin-area")
            found[row["id"]] = {
                "name": row["name"], "kind": KINDS.get(row.get("type")),
                "area": [area["id"], area["name"]] if area else None,
                "spotify": sorted(spotify), "wikidata": sorted(wikidata),
            }
    return found


def resolve_musicbrainz(names, ids, ambiguous, track_ids, by_release, candidates, country_for):
    matches = {}
    blocked = set(ambiguous)
    by_spotify = collections.defaultdict(set)
    for mbid, row in candidates.items():
        for spotify in row["spotify"]:
            by_spotify[spotify].add(mbid)
    for name in sorted(names - ambiguous):
        sid = ids.get(name)
        linked = by_spotify.get(sid, set())
        releases = by_release.get(name, [])
        from_albums = {artist for artist, _ in releases}
        if len(linked) > 1 or len(from_albums) > 1 or (linked and from_albums and not linked.intersection(from_albums)):
            blocked.add(name)
            continue
        if linked:
            mbid = next(iter(linked))
            row = candidates[mbid]
            if name not in track_ids and normalized(row["name"]) != normalized(name) and mbid not in from_albums:
                continue
            evidence = "Spotify artist ID linked by MusicBrainz"
            if name in track_ids:
                evidence += ", verified by an exact Spotify track credit"
            else:
                evidence += ", joined through the unique exact catalog artist name"
        elif len(from_albums) == 1:
            mbid = next(iter(from_albums))
            row = candidates.get(mbid)
            if not row:
                continue
            if sid and row["spotify"] and sid not in row["spotify"]:
                blocked.add(name)
                continue
            evidence = "Matching artist name and independently credited release title, unique MusicBrainz artist"
        else:
            continue
        if not row["kind"] or not row["area"]:
            continue
        area, place = row["area"]
        country = country_for(area)
        if not country:
            continue
        code, country_name = country
        record = {
            "country": code, "countryName": country_name, "place": place, "kind": row["kind"],
            "source": f"https://musicbrainz.org/artist/{mbid}", "method": evidence,
            "placeSource": f"https://musicbrainz.org/area/{area}", "wikidataIds": row["wikidata"],
        }
        if sid:
            record["spotifyArtistId"] = sid
        if mbid in from_albums:
            gid = min(g for a, g in releases if a == mbid)
            record["releaseSource"] = f"https://musicbrainz.org/release-group/{gid}"
        matches[name] = record
    return matches, blocked


def merge_catalogs(mb, blocked, wikidata):
    merged = mb.copy()
    wd_rows = wikidata.get("artists", {})
    for name in wikidata.get("conflicts", {}):
        blocked.add(name)
    for name, wd in wd_rows.items():
        if name in blocked:
            continue
        row = merged.get(name)
        if not row:
            merged[name] = dict(wd)
            continue
        qid = wd["source"].rsplit("/", 1)[-1]
        if (row["country"] != wd["country"] or row["kind"] != wd["kind"]
                or (row["wikidataIds"] and qid not in row["wikidataIds"])):
            blocked.add(name)
            continue
        alternative_places = [p["name"] for p in wd.get("candidatePlaces", []) if p.get("name")]
        if wd.get("place"):
            alternative_places.append(wd["place"])
        if len(wd.get("candidatePlaces", [])) > 1 or any(normalized(place) != normalized(row["place"]) for place in alternative_places):
            row["candidatePlaces"] = [{"name": place} for place in sorted({row["place"], *alternative_places})]
            row["place"] = ""
        row["supportingSource"] = wd["source"]
        row["method"] += ". Independently corroborated by Wikidata at country level."
    for name in blocked:
        merged.pop(name, None)
    for row in merged.values():
        row.pop("wikidataIds", None)
    return merged


def validate_archive_identity(merged, exact_track_ids, albums, candidates, ids, wikidata):
    """Names without a track-linked identity need independent, artist-specific evidence."""
    by_name = collections.defaultdict(set)
    for mbid, candidate in candidates.items():
        by_name[normalized(candidate["name"])].add(mbid)
    valid = {}
    for name, record in merged.items():
        if name in exact_track_ids:
            if record["source"].startswith("https://www.wikidata.org/"):
                record["method"] += ". Spotify profile confirmed by an exact track credit."
            valid[name] = record
            continue

        sid = ids.get(name)
        wd = wikidata.get("artists", {}).get(name, {})
        qid = wd.get("source", "").rsplit("/", 1)[-1]
        release_ids = {mbid for mbid, _ in albums.get(name, [])}
        source_mbid = record["source"].rsplit("/", 1)[-1] if "musicbrainz.org/artist/" in record["source"] else None
        aligned = []
        for mbid in release_ids:
            row = candidates.get(mbid)
            if row and (source_mbid == mbid or (not source_mbid and
                    ((sid and sid in row["spotify"]) or (qid and qid in row["wikidata"])))):
                aligned.append(mbid)
        if len(aligned) == 1:
            mbid = aligned[0]
            release = min(g for artist, g in albums[name] if artist == mbid)
            record["releaseSource"] = f"https://musicbrainz.org/release-group/{release}"
            record["method"] += ". Archive identity corroborated by the matching artist and credited release title."
            valid[name] = record
            continue

        canonical = by_name.get(normalized(name), set())
        if len(canonical) != 1 or len(name.strip()) < 8 or len(name.split()) < 2:
            continue
        mbid = next(iter(canonical))
        row = candidates[mbid]
        if not sid or sid not in row["spotify"] or not qid or qid not in row["wikidata"]:
            continue
        if source_mbid and mbid != source_mbid:
            continue
        record["identitySource"] = f"https://musicbrainz.org/artist/{mbid}"
        record["method"] += ". Unique canonical artist name with independent MusicBrainz and Wikidata links to the same Spotify profile."
        valid[name] = record
    return valid


def output_report(path, matches, duration, names, wikidata):
    resolved_primary = set(duration) & set(matches)
    rep = {
        "artists": matches,
        "sources": [
            {"title": "MusicBrainz core data (CC0), artist begin areas and place hierarchy", "url": MB_DUMP},
            {"title": "MusicBrainz release-group credit tables for identity checks", "url": f"{MB_PARQUET}/tree/{MB_REV}"},
            *wikidata.get("sources", []),
        ],
        "coverage": {
            "totalArtistsIncludingCredits": len(names), "resolvedArtistsIncludingCredits": len(matches),
            "albumArtists": len(duration), "resolvedAlbumArtists": len(resolved_primary),
            "totalMinutes": sum(duration.values()) / 60000,
            "resolvedMinutes": sum(duration[n] for n in resolved_primary) / 60000,
            "countryCount": len({r["country"] for r in matches.values()}),
            "birthplaces": sum(r["kind"] == "birthplace" for r in matches.values()),
            "formations": sum(r["kind"] == "formation" for r in matches.values()),
        },
        "snapshots": {"musicbrainzJson": MB_DUMP, "musicbrainzParquetRevision": MB_REV},
    }
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(rep, ensure_ascii=False, separators=(",", ":")))
    tmp.replace(path)
    print(json.dumps(rep["coverage"], indent=2))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    for key in ("history", "enrichment", "catalog", "origin_catalog", "output"):
        cli.add_argument(key, type=Path)
    cli.add_argument("--download", action="store_true")
    cli.add_argument("--countries", type=Path, default=Path("/usr/share/iso-codes/json/iso_3166-1.json"),
                     help="Current ISO Codes project iso_3166-1.json for matching to present-day countries")
    cli.add_argument("--ids-only", action="store_true", help="Write unambiguous Spotify IDs for the Wikidata matcher to OUTPUT")
    cli.add_argument("--wikidata", type=Path, help="Supplemental output of origins_wikidata.py")
    args = cli.parse_args()
    archive_names, duration, tids, albums = history_metadata(args.history, json.loads(args.enrichment.read_bytes()))
    ids, ambiguous, exact_track_ids = spotify_identities(args.catalog, archive_names, tids)
    if args.ids_only:
        args.output.write_text(json.dumps({name: [sid] for name, sid in ids.items()}, ensure_ascii=False))
    else:
        args.origin_catalog.mkdir(parents=True, exist_ok=True)
        if args.download:
            download_public(args.origin_catalog)
        dump_checks(args.origin_catalog)
        album_matches = release_evidence(args.origin_catalog, albums)
        candidates = candidate_rows(args.origin_catalog, archive_names, ids)
        countries = area_countries(args.origin_catalog, args.countries)
        mb, blocked = resolve_musicbrainz(archive_names, ids, ambiguous, exact_track_ids, album_matches, candidates, countries)
        supplement = json.loads(args.wikidata.read_bytes()) if args.wikidata else {}
        merged = merge_catalogs(mb, blocked, supplement)
        verified = validate_archive_identity(merged, exact_track_ids, album_matches, candidates, ids, supplement)
        output_report(args.output, verified, duration, archive_names, supplement)

"""Join listening history to local catalog snapshots. No listening records leave this process.

Usage: python enrich.py HISTORY_DIRECTORY CATALOG_DIRECTORY OUTPUT_JSON [--download-catalogs]
The download option obtains public snapshots (~17 GB) without transmitting history.
Put the Kaggle downloads in yama.zip, million.zip and mpd.zip, the additional
artists.csv in modern-artists.raw, and the Hugging Face Parquet in huge.parquet.
The optional Parquet catalogs require DuckDB. Put supplementary feature shards
named spotify_audio_features_*.parquet in the same directory. Sources are listed below.
"""
import argparse
import ast
import collections
import csv
import io
import json
import math
import sqlite3
import shutil
import urllib.request
from pathlib import Path
from zipfile import ZipFile

SOURCES = {
    "yama": ("Spotify Dataset 1921–2020, tracks and artists", "https://www.kaggle.com/datasets/yamaerenay/spotify-dataset-19212020-600k-tracks"),
    "million": ("Spotify 1 Million Tracks", "https://www.kaggle.com/datasets/amitanshjoshi/spotify-1million-tracks"),
    "mpd": ("2 Million Songs from MPD with Audio Features", "https://www.kaggle.com/datasets/krishsharma0413/2-million-songs-from-mpd-with-audio-features"),
    "modern": ("Spotify artist genres, supplementary catalog", "https://www.kaggle.com/datasets/serkantysz/550k-spotify-songs-audio-lyrics-and-genres"),
    "audio": ("Spotify Tracks & Audio Features Dataset, ozefe", "https://huggingface.co/datasets/ozefe/spotify_audio_features"),
    "huge": ("Gildas Le Drogoff, Spotify Huge Track Analysis Dataset (CC BY-NC 4.0)", "https://huggingface.co/datasets/GildasLeDrogoff/spotify-huge-track-analysis-dataset"),
}
FEATURES = "acousticness danceability energy instrumentalness liveness loudness speechiness tempo valence key mode time_signature duration_ms".split()
UNIT_INTERVAL = {"acousticness", "danceability", "energy", "instrumentalness", "liveness", "speechiness", "valence"}


def parse_list(s):
    if not s:
        return []
    try:
        items = ast.literal_eval(s)
    except (SyntaxError, ValueError):
        return []
    return [i for i in items if isinstance(i, str) and i.strip()] if isinstance(items, list) else []


def read_csv(z, name):
    with z.open(name) as raw, io.TextIOWrapper(raw, encoding="utf-8-sig") as stream:
        yield from csv.DictReader(stream)


def add_features(track, row):
    values = track.setdefault("features", {})
    for key in FEATURES:
        raw = row.get(key)
        if key in values or raw is None or raw == "":
            continue
        try:
            value = float(raw)
        except (ValueError, TypeError):
            continue
        if not math.isfinite(value) or (key in UNIT_INTERVAL and not 0 <= value <= 1):
            continue
        if key in {"duration_ms", "tempo", "time_signature"} and value <= 0:
            continue
        if key == "key" and value not in range(12):
            continue
        if key == "mode" and value not in (0, 1):
            continue
        values[key] = int(value) if value.is_integer() else value


def download_catalogs(catalog):
    catalog.mkdir(parents=True, exist_ok=True)
    api = "https://api.kaggle.com/v1/datasets/download/"
    urls = {
        "yama.zip": api + "yamaerenay/spotify-dataset-19212020-600k-tracks?datasetVersionNumber=1",
        "million.zip": api + "amitanshjoshi/spotify-1million-tracks?datasetVersionNumber=1",
        "mpd.zip": api + "krishsharma0413/2-million-songs-from-mpd-with-audio-features?datasetVersionNumber=2",
        "modern-artists.raw": api + "serkantysz/550k-spotify-songs-audio-lyrics-and-genres/artists.csv?datasetVersionNumber=1",
        "huge.parquet": "https://huggingface.co/datasets/GildasLeDrogoff/spotify-huge-track-analysis-dataset/resolve/ed6a690b210029b1e41eeb8a8f4cbd1cdd35a3cd/spotify-huge-audio-features.parquet",
    }
    audio_root = "https://huggingface.co/datasets/ozefe/spotify_audio_features/resolve/9d3e27703b6f2ff2e73688f334a14026faf35fdc/data/"
    for n in range(10):
        name = f"spotify_audio_features_{n}.parquet"
        urls[name] = audio_root + name
    for name, url in urls.items():
        path = catalog / name
        if path.exists():
            continue
        temporary = path.with_suffix(path.suffix + ".downloading")
        with urllib.request.urlopen(url, timeout=180) as source, temporary.open("wb") as output:
            shutil.copyfileobj(source, output, length=4 * 1024 * 1024)
            expected = source.headers.get("Content-Length")
            if expected and output.tell() != int(expected):
                raise IOError(f"Incomplete catalog download: {name}")
        temporary.replace(path)


def read_history(directory):
    plays = collections.Counter()
    artist_time = collections.Counter()
    for path in sorted(directory.rglob("Streaming_History_*.json")):
        for row in json.loads(path.read_bytes()):
            if not row.get("master_metadata_track_name"):
                continue
            uri = row.get("spotify_track_uri") or ""
            if uri.startswith("spotify:track:"):
                plays[uri.removeprefix("spotify:track:")] += 1
            artist_time[row.get("master_metadata_album_artist_name") or "Unknown artist"] += row.get("ms_played", 0)
    return plays, artist_time


def read_genres(rows, names, known_ids):
    candidates = collections.defaultdict(dict)
    for row in rows:
        name = row["name"]
        if name in names:
            candidates[name][row["id"]] = parse_list(row["genres"])
    result = {}
    for name, items in candidates.items():
        # Homonyms require an exact Spotify track-ID credit to choose an identity.
        verified_ids = items.keys() & known_ids.get(name, set())
        eligible = list(items) if len(items) == 1 else list(verified_ids)
        if len(eligible) == 1 and items[eligible[0]]:
            result[name] = sorted(set(items[eligible[0]]))
    return result


def matched_parquet(files, plays, identifier, columns, condition="TRUE"):
    import duckdb

    paths = [str(f) for f in files]
    config = {"threads": "4", "memory_limit": "1GB"}
    with duckdb.connect(config=config) as db:
        db.execute(f"CREATE TEMP TABLE wanted({identifier} VARCHAR)")
        db.executemany("INSERT INTO wanted VALUES (?)", ((tid,) for tid in plays))
        query = (
            f"SELECT {', '.join(columns)} FROM read_parquet(?) "
            f"INNER JOIN wanted USING ({identifier}) WHERE {condition}"
        )
        cursor = db.execute(query, [paths])
        for rows in iter(lambda: cursor.fetchmany(10000), []):
            for values in rows:
                yield dict(zip(columns, values))


def enrich(history, catalog, output):
    plays, artist_time = read_history(history)
    tracks = collections.defaultdict(dict)
    genres = {}
    credited_ids = collections.defaultdict(set)
    weak_tags = collections.defaultdict(set)
    sources = []

    with ZipFile(catalog / "yama.zip") as z:
        for row in read_csv(z, "tracks.csv"):
            tid = row["id"]
            if tid not in plays:
                continue
            artists = parse_list(row["artists"])
            if artists:
                tracks[tid]["artists"] = artists
                for name, artist_id in zip(artists, parse_list(row["id_artists"])):
                    credited_ids[name].add(artist_id)
            add_features(tracks[tid], row)
        genres.update(read_genres(read_csv(z, "artists.csv"), artist_time, credited_ids))
        sources.append("yama")

    if (catalog / "modern-artists.raw").exists():
        with (catalog / "modern-artists.raw").open(encoding="utf-8-sig") as f:
            supplementary = read_genres(csv.DictReader(f), artist_time, credited_ids)
        for name, tags in supplementary.items():
            genres.setdefault(name, tags)
        sources.append("modern")

    if (catalog / "million.zip").exists():
        with ZipFile(catalog / "million.zip") as z:
            for row in read_csv(z, "spotify_data.csv"):
                tid = row["track_id"]
                if tid not in plays:
                    continue
                add_features(tracks[tid], row)
                if row["artist_name"] in artist_time and row["genre"]:
                    weak_tags[row["artist_name"]].add(row["genre"])
        for name, tags in weak_tags.items():
            genres.setdefault(name, sorted(tags))
        sources.append("million")

    db_path = catalog / "extracted.sqlite"
    if not db_path.exists() and (catalog / "mpd.zip").exists():
        with ZipFile(catalog / "mpd.zip") as z:
            z.extract("extracted.sqlite", catalog)
    if db_path.exists():
        with sqlite3.connect(db_path) as conn:
            conn.row_factory = sqlite3.Row
            query = "SELECT * FROM extracted WHERE track_uri IN ({})"
            ids = list(plays)
            for start in range(0, len(ids), 500):
                chunk = ids[start:start + 500]
                marks = ",".join("?" for _ in chunk)
                for record in conn.execute(query.format(marks), ["spotify:track:" + i for i in chunk]):
                    row = dict(record)
                    tid = row["track_uri"].removeprefix("spotify:track:")
                    if row["id"] == tid:
                        add_features(tracks[tid], row)
        sources.append("mpd")

    parquet = catalog / "huge.parquet"
    if parquet.exists():
        columns = ["track_id", "artist_name"] + [f for f in FEATURES if f != "time_signature"]
        exact_credits = collections.defaultdict(set)
        for row in matched_parquet([parquet], plays, "track_id", columns):
            tid = row["track_id"]
            add_features(tracks[tid], row)
            if row["artist_name"]:
                exact_credits[tid].add(row["artist_name"])
        for tid, names in exact_credits.items():
            # Keep one complete credit snapshot so renamed artists never create false edges.
            tracks[tid]["artists"] = sorted(names)
        sources.append("huge")

    feature_shards = sorted(catalog.glob("spotify_audio_features_*.parquet"))
    if feature_shards:
        columns = ["id", *FEATURES]
        condition = "COALESCE(null_response, 0) = 0"
        for row in matched_parquet(feature_shards, plays, "id", columns, condition):
            add_features(tracks[row["id"]], row)
        sources.append("audio")

    weighted = collections.Counter()
    for name, tags in genres.items():
        for tag in tags:
            weighted[tag] += artist_time[name] / (60000 * len(tags))
    (catalog / "tags.json").write_text(json.dumps(weighted, ensure_ascii=False))
    # Report feature-specific coverage as duration alone is available for some rows.
    covered = collections.Counter()
    for tid, count in plays.items():
        for feat in tracks.get(tid, {}).get("features", {}):
            covered[feat] += count
    stats = {
        "trackIds": len(plays), "trackIdPlays": sum(plays.values()),
        "genreArtists": len(genres), "totalArtists": len(artist_time),
        "genreMinutes": sum(artist_time[name] for name in genres) / 60000,
        "totalMinutes": sum(artist_time.values()) / 60000,
        "featurePlays": covered,
        "creditTracks": sum(bool(t.get("artists")) for t in tracks.values()),
        "collaborativeTracks": sum(len(t.get("artists", [])) > 1 for t in tracks.values()),
    }
    result = {
        "tracks": tracks, "artists": genres, "coverage": stats,
        "sources": [{"title": SOURCES[s][0], "url": SOURCES[s][1]} for s in sources],
    }
    tmp = output.with_suffix(".tmp")
    tmp.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")))
    tmp.replace(output)
    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("history", type=Path)
    cli.add_argument("catalog", type=Path)
    cli.add_argument("output", type=Path)
    cli.add_argument("--download-catalogs", action="store_true", help="Download any missing public catalog snapshots")
    args = cli.parse_args()
    if args.download_catalogs:
        download_catalogs(args.catalog)
    enrich(args.history, args.catalog, args.output)

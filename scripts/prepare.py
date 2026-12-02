"""Build a month-level listening dataset for private hosting, outside the GitHub history."""
import argparse
import collections
import gzip
import json
from pathlib import Path

from geography import VERSION as GEOGRAPHY_VERSION, country_paths

FEATURES = ["acousticness", "danceability", "energy", "instrumentalness", "liveness", "speechiness", "valence",
            "tempo", "loudness", "key", "mode", "time_signature", "duration_ms"]


def build(history, enrichment, taxonomy, origins=None):
    artists, albums, tracks = {}, {}, {}
    records, track_rows = [], []
    features = []
    recording_ids = {}
    months = collections.Counter()
    music = skipped = 0
    source = enrichment.get("tracks", {})

    def artist_id(name):
        return artists.setdefault(name, len(artists))

    for path in sorted(history.rglob("Streaming_History_*.json")):
        for row in json.loads(path.read_text()):
            title = row.get("master_metadata_track_name")
            artist = row.get("master_metadata_album_artist_name")
            if not title or not artist:
                skipped += 1
                continue
            duration = row.get("ms_played")
            if duration is None or duration < 0:
                skipped += 1
                continue
            year, month = map(int, row["ts"][:7].split("-"))
            calendar = year * 12 + month - 1
            uri = (row.get("spotify_track_uri") or "").split(":")[-1]
            album = row.get("master_metadata_album_album_name") or "Unknown album"
            key = (uri or title, artist, album)
            if key not in tracks:
                tracks[key] = len(tracks)
                ai = artist_id(artist)
                album_id = albums.setdefault((album, ai), len(albums))
                metadata = source.get(uri, {})
                feature_dict = metadata.get("features", {})
                vals = [feature_dict.get(f) for f in FEATURES]
                fi = None
                if any(v is not None for v in vals):
                    fi = len(features)
                    features.append(vals)
                credits = list(dict.fromkeys(artist_id(n) for n in metadata.get("artists", []) if n))
                # Keep documented co-credits distinct from the album artist in the export.
                recording_id = recording_ids.setdefault(uri or key, len(recording_ids))
                track_rows.append([ai, album_id, fi, credits, recording_id])
            months[(calendar, tracks[key], duration)] += 1
            music += 1
    if not months:
        raise ValueError("No music plays found")
    start = min(m for m, _, _ in months)
    for (m, t, duration), count in sorted(months.items()):
        records.append([m - start, t, duration, count])
    genres = enrichment.get("artists", {})
    tag_table = taxonomy.get("mappings", {})
    tags = list(tag_table)
    tag_ids = {tag: i for i, tag in enumerate(tags)}
    artist_rows = [[name, [tag_ids[tag] for tag in genres.get(name, []) if tag in tag_ids]] for name in artists]
    sources = list(enrichment.get("sources", []))
    if origins:
        paths = country_paths()
        for row in artist_rows:
            origin = origins["artists"].get(row[0])
            if origin:
                displayed = {key: origin[key] for key in ("country", "countryName", "place", "kind", "source", "method")
                             if key in origin}
                row.append({**displayed, **paths[origin["country"]]})
        sources.extend(origins.get("sources", []))
    return dict(start=start, records=records, artists=artist_rows, albums=list(albums), tracks=track_rows,
                features=features, featureNames=FEATURES, tags=[[t, *[tag_table[t][k] for k in
                ("coarse", "fine", "very_fine")]] for t in tags], sources=sources,
                geographyVersion=GEOGRAPHY_VERSION if origins else None,
                coverage=enrichment.get("coverage", {}), music=music, excluded=skipped)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("history", "enrichment", "taxonomy", "output"):
        parser.add_argument(arg, type=Path)
    parser.add_argument("--nomenclature-url")
    parser.add_argument("--origins", type=Path, help="Private artist origin matches from public catalogs")
    args = parser.parse_args()
    origins = json.loads(args.origins.read_text()) if args.origins else None
    data = build(args.history, json.loads(args.enrichment.read_text()), json.loads(args.taxonomy.read_text()), origins)
    if args.nomenclature_url:
        data["nomenclatureUrl"] = args.nomenclature_url
    with gzip.GzipFile(str(args.output), "wb", mtime=0) as output:
        output.write(json.dumps(data, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode())
    print(f"{data['music']:,} plays, {len(data['tracks']):,} track editions, {len(data['records']):,} monthly duration groups")

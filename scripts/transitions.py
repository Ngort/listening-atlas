"""Build private monthly coarse-genre transition matrices from extended Spotify exports.

Inputs are a local directory of exports and the matching preprocessed archive.
The output contains monthly fractional transition counts and coverage counters.
No event times, tracks, artists or source row identifiers are written.
"""
import argparse
import gzip
import json
import math
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

MAX_GAP_MS = 30 * 60 * 1000
# A small overlap accommodates crossfade and second-resolution export clocks.
MAX_OVERLAP_MS = 15_000
EARLIEST_START = datetime(2006, 1, 1, tzinfo=timezone.utc).timestamp() * 1000


@dataclass
class Play:
    start: int
    end: int
    reported: int
    artist: str | None
    measured: bool
    ambiguous: bool = False


def load_events(history):
    events = []
    reported_counts = Counter()
    starts = Counter()
    for file in sorted(history.rglob("Streaming_History_*.json")):
        for row in json.loads(file.read_text()):
            reported = round(datetime.fromisoformat(row["ts"].replace("Z", "+00:00")).timestamp() * 1000)
            ms = row.get("ms_played")
            valid_duration = isinstance(ms, (int, float)) and math.isfinite(ms) and ms >= 0
            duration = round(ms) if valid_duration else 0
            clock = row.get("offline_timestamp")
            if isinstance(clock, (int, float)) and math.isfinite(clock):
                if clock < 10**11:
                    clock *= 1000
            else:
                clock = None
            measured = clock is not None and EARLIEST_START <= clock <= reported + 1000
            start = round(clock) if measured else reported - duration
            # Unknown media and unusable durations interrupt music adjacency.
            artist = row.get("master_metadata_album_artist_name") if valid_duration and row.get("master_metadata_track_name") else None
            events.append(Play(start, start + duration, reported, artist, measured))
            reported_counts[reported] += 1
            starts[start] += 1
    for event in events:
        # Offline sync batches can contain many shuffled tracks sharing one end stamp.
        event.ambiguous = starts[event.start] > 1 or (not event.measured and reported_counts[event.reported] > 1)
    return sorted(events, key=lambda e: e.start)


def genre_index(archive):
    names = sorted({tag[1] for tag in archive["tags"]} | {"Unknown"})
    labels = {name: i for i, name in enumerate(names)}
    weights = {}
    for name, tag_ids, *_ in archive["artists"]:
        paths = {tuple(archive["tags"][i][1:]) for i in tag_ids}
        coarse = Counter(path[0] for path in paths)
        weights[name] = [(labels[tag], count / len(paths)) for tag, count in coarse.items()] if paths else [(labels["Unknown"], 1)]
    return names, weights


def summarize(events, archive):
    names, weights = genre_index(archive)
    unknown = [(names.index("Unknown"), 1)]
    first_month = archive["start"]
    num_months = max(r[0] for r in archive["records"]) + 1
    matrices = [defaultdict(float) for _ in range(num_months)]
    coverage = [Counter() for _ in range(num_months)]
    previous = None
    outside = 0
    for event in events:
        stamp = datetime.fromtimestamp(event.start / 1000, timezone.utc)
        month = stamp.year * 12 + stamp.month - 1 - first_month
        if not 0 <= month < num_months:
            outside += 1
            previous = None
            continue
        counts = coverage[month]
        if event.artist:
            counts["musicPlays"] += 1
            counts["deviceStart" if event.measured else "estimatedStart"] += 1
            if event.ambiguous:
                counts["ambiguousPlays"] += 1
            if previous is None or not previous.artist:
                counts["afterBreak"] += 1
            elif previous.ambiguous or event.ambiguous:
                counts["uncertainAdjacency"] += 1
            elif previous.end - event.start > MAX_OVERLAP_MS:
                counts["overlap"] += 1
            elif event.start - previous.end > MAX_GAP_MS:
                counts["longGap"] += 1
            else:
                counts["transitions"] += 1
                for left, p in weights.get(previous.artist, unknown):
                    for right, q in weights.get(event.artist, unknown):
                        matrices[month][left, right] += p * q
        previous = event
    for matrix, counts in zip(matrices, coverage):
        if not math.isclose(sum(matrix.values()), counts["transitions"], abs_tol=1e-6):
            raise ValueError("Genre weights do not sum to the number of transitions")
    return {"version": 1, "start": first_month, "genres": names, "gapMinutes": MAX_GAP_MS // 60000,
            "overlapSeconds": MAX_OVERLAP_MS // 1000,
            "coverage": coverage, "eventsOutsideArchiveMonths": outside,
            "months": [[[left, right, value] for (left, right), value in sorted(matrix.items())] for matrix in matrices]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("history", "archive", "output"):
        parser.add_argument(key, type=Path)
    args = parser.parse_args()
    with gzip.open(args.archive, "rt") as f:
        archive = json.load(f)
    data = summarize(load_events(args.history), archive)
    with gzip.GzipFile(str(args.output), "wb", mtime=0) as f:
        f.write(json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode())
    total = sum(map(Counter, data["coverage"]), Counter())
    print(json.dumps(dict(total), sort_keys=True))

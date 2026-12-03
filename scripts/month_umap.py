"""Fit reproducible UMAP layouts to non-overlapping periods of listening history.

Run in a Python environment with umap-learn==0.5.9.post2:
  python scripts/month_umap.py dist/archive.json.gz dist/month-map.json.gz

Each width starts at the first calendar month present in the archive. A final
short period is retained. For genres and artists, exact neighbors use Hellinger
distance between listening-minute shares. Genre attribution splits minutes
among distinct taxonomy paths, as in the timeline; unresolved paths are excluded.
Audio profiles are means of nine jointly measured continuous features, weighted
by listening minutes. Within each bin width, z-score each feature across bins
and compute root-mean-square Euclidean distance. Each lens and width gets its
own seeded UMAP. Nearest-neighbor lists use original profiles, not the 2D layout.
"""
import argparse
import collections
import gzip
import json
import math
import warnings
from importlib.metadata import version
from pathlib import Path

import numpy as np
from scipy.spatial.distance import pdist, squareform
from umap import UMAP

SEED = 42
EPOCHS = 400
MIN_DIST = 0.18
FEATURES = ["acousticness", "danceability", "energy", "instrumentalness",
            "liveness", "speechiness", "valence", "tempo", "loudness"]
GROUPS = ("coarse", "fine", "artist")


def genre_weights(archive):
    weights = []
    for artist in archive["artists"]:
        paths = {tuple(archive["tags"][tag][1:]) for tag in artist[1]}
        levels = [collections.Counter(), collections.Counter()]
        for coarse, fine, _ in sorted(paths):
            if coarse in {"Unknown", "Unclassified"}:
                continue
            weight = 1 / len(paths)
            levels[0][coarse] += weight
            levels[1][fine] += weight
        weights.append(levels)
    return weights


def monthly_profiles(archive):
    count = max(record[0] for record in archive["records"]) + 1
    minutes = np.zeros(count)
    plays = np.zeros(count, dtype=int)
    audio_minutes = np.zeros(count)
    audio_sums = np.zeros((count, len(FEATURES)))
    feature_indices = [archive["featureNames"].index(f) for f in FEATURES]
    audio = []
    for row in archive["features"]:
        values = [row[i] for i in feature_indices]
        audio.append(np.asarray(values) if all(v is not None and math.isfinite(v) for v in values) else None)
    credited = genre_weights(archive)
    categories = {kind: [collections.Counter() for _ in range(count)] for kind in GROUPS}
    for month, track, ms, n in archive["records"]:
        amount = ms * n / 60000
        minutes[month] += amount
        plays[month] += n
        if amount <= 0:
            continue
        ai, _, fi = archive["tracks"][track][:3]
        categories["artist"][month][archive["artists"][ai][0]] += amount
        for level, kind in enumerate(("coarse", "fine")):
            for name, weight in credited[ai][level].items():
                categories[kind][month][name] += amount * weight
        if fi is not None and audio[fi] is not None:
            audio_minutes[month] += amount
            audio_sums[month] += amount * audio[fi]
    dimensions = {}
    for kind, series in categories.items():
        names = sorted({name for point in series for name in point})
        positions = {name: i for i, name in enumerate(names)}
        vectors = np.zeros((count, len(names)))
        for month, point in enumerate(series):
            for name, value in point.items():
                vectors[month, positions[name]] = value
        dimensions[kind] = (names, vectors)
    return minutes, plays, dimensions, audio_minutes, audio_sums


def period_totals(values, width):
    return np.add.reduceat(values, np.arange(0, len(values), width), axis=0)


def make_layout(matrix):
    distances = squareform(pdist(matrix))
    n = len(matrix)
    k = min(12, max(2, int(math.sqrt(n))), n - 1)
    if n < 3 or not np.any(distances):
        return None, distances, 0
    model = UMAP(
        n_components=2, n_neighbors=k, min_dist=MIN_DIST, metric="precomputed",
        random_state=SEED, n_jobs=1, n_epochs=EPOCHS, init="random",
    )
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message="using precomputed metric")
        xy = model.fit_transform(distances.astype(np.float32))
    if not np.isfinite(xy).all():
        raise ValueError("UMAP returned a non-finite position")
    return xy, distances, k


def lens(kind, names, sums, measured):
    valid = np.flatnonzero(measured > 0)
    rows = [None] * len(sums)
    if not len(valid):
        return {"k": 0, "rows": rows}
    values = sums[valid] / measured[valid, None]
    if kind == "audio":
        scale = values.std(axis=0)
        scale[scale < 1e-12] = 1
        matrix = (values - values.mean(axis=0)) / scale / math.sqrt(len(names))
    else:
        matrix = np.sqrt(values) / math.sqrt(2)
    xy, distances, k = make_layout(matrix)
    for j, bin_index in enumerate(valid):
        ids = np.arange(len(names)) if kind == "audio" else np.argsort(-values[j], kind="stable")[:5]
        details = [[names[i], round(float(values[j, i]), 5)] for i in ids
                   if kind == "audio" or values[j, i] > 0]
        nearest = [int(i) for i in np.argsort(distances[j], kind="stable") if i != j][:5]
        rows[bin_index] = {
            "xy": [round(float(c), 6) for c in xy[j]] if xy is not None else None,
            "near": [[int(valid[i]), round(float(distances[j, i]), 6)] for i in nearest],
            "minutes": round(float(measured[bin_index]), 4),
            "detail": details,
        }
    return {"k": k, "rows": rows}


def build(archive):
    minutes, plays, dims, audio_minutes, audio_sums = monthly_profiles(archive)
    result = {
        "schema": 1, "start": archive["start"], "months": len(minutes), "plays": int(plays.sum()),
        "method": {"algorithm": "UMAP", "seed": SEED, "minDist": MIN_DIST, "epochs": EPOCHS,
                   "versions": {pkg: version(pkg) for pkg in ["umap-learn", "numpy", "scipy", "numba", "scikit-learn"]}},
        "bins": {},
    }
    for width in range(1, 13):
        amounts = period_totals(minutes, width)
        counts = period_totals(plays, width)
        periods = [
            {"first": i * width, "last": min((i + 1) * width, len(minutes)) - 1,
             "minutes": round(float(m), 4), "plays": int(n)}
            for i, (m, n) in enumerate(zip(amounts, counts))
        ]
        profiles = {}
        for kind, (names, vectors) in dims.items():
            totals = period_totals(vectors, width)
            profiles[kind] = lens(kind, names, totals, totals.sum(axis=1))
        profiles["audio"] = lens("audio", FEATURES, period_totals(audio_sums, width), period_totals(audio_minutes, width))
        result["bins"][width] = {"periods": periods, "profiles": profiles}
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    with gzip.open(args.archive, "rt", encoding="utf-8") as reader:
        data = build(json.load(reader))
    temp = args.output.with_suffix(".tmp")
    with temp.open("wb") as raw, gzip.GzipFile(filename="", fileobj=raw, mode="wb", mtime=0) as file:
        file.write(json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode())
    temp.replace(args.output)
    print(f"Built 48 layouts across {data['months']} calendar months")

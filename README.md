# Listening Atlas

A private ChatGPT Site for exploring an extended Spotify history. This repository contains the buildless web application and preprocessing code. A separate owner-private Sites deployment holds the generated dataset. The browser performs all interactive queries against that dataset.

## Prepare a dataset

Use Python 3.10 or later with DuckDB installed. Keep the history, catalogs and outputs in a directory outside this checkout. The enrichment script downloads bulk catalogs and performs its joins locally. See its module documentation for the optional sources and disk requirements.

```sh
python scripts/enrich.py /path/to/spotify-history /path/to/catalogs /path/to/enrichment.json --download-catalogs
python scripts/taxonomy.py /path/to/catalogs/tags.json /path/to/genre-nomenclature.json
python scripts/prepare.py /path/to/spotify-history /path/to/enrichment.json /path/to/genre-nomenclature.json dist/archive.json.gz
```

To use a maintained crosswalk, pass the JSON downloaded from Drive as the third argument to prepare.py. Add `--nomenclature-url` with its Drive URL to enable the link in the genre index. Serve the dist directory with any static HTTP server. The generated archive is ignored by Git.

For artist birthplace and group formation place, see the [source queries, geographic boundaries and rebuild instructions](ORIGINS.md).

## Calculations

- Genre totals split each play equally across distinct three-level paths, then roll up those shares.
- The timeline uses UTC calendar months. Rolling volume divides by months in the available window. Discrete volume sums each bin. The stream threshold uses strict greater-than.
- Continuous audio-feature statistics weight each measured play equally. Track duration uses minutes, with variance in minutes squared and the displayed lower band bounded by zero. Pitch class, mode and time signature use per-category play counts or shares. Time signature gives the beats per bar. The mean view shows one population standard deviation on either side and reports numeric population variance on inspection. The numeric variance-band option draws the requested literal bounds. Median bands show the 25th and 75th percentiles with linear interpolation.
- Genre-map edges use Jaccard similarity of source tags. Collaboration edges count distinct co-credited recordings. Sound similarity compares mean profiles across nine standardized continuous features, with one vote per distinct measured recording.

## Analysis views

To rebuild the private files for Month UMAP and Transitions, run these commands after preparing the main archive. The UMAP script uses `umap-learn==0.5.9.post2`. Use the same history and genre mapping for both files. The two generated archives belong in the private Site deployment.

```sh
python scripts/month_umap.py dist/archive.json.gz dist/month-map.json.gz
python scripts/transitions.py /path/to/spotify-history dist/archive.json.gz dist/transitions.json.gz
```

What changed compares listening shares or monthly averages and attributes each difference to artists or albums. On the timeline, choose Line plot and the Rank scale to rank series in each bin or trailing window. Rank 1 is at the top. Ranks beyond 10 and periods with no qualifying listening share the bottom row.

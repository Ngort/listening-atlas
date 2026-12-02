# Artist origin and geographic hierarchy

The timeline attributes each play once to its primary album artist. The location is the recorded birthplace of a person or the formation place of a group, orchestra or choir. Each resolved location has one path from region to subregion to country or territory. Unknown stays in the denominator at every level. Listening location, nationality, language, genre and the locations of band members do not establish an origin.

## Geographic boundaries · version 1.1

The crosswalk covers all 249 ISO 3166-1 country and territory codes plus the commonly used XK code for Kosovo. Each code occurs exactly once. It starts from UN M49 and uses the following project-specific subdivisions for exploring music. Borders follow the country or territory code resolved for the documented place. A historical empire or disputed birthplace can remain unresolved. [UN M49](https://unstats.un.org/unsd/methodology/m49/) · [Complete crosswalk](scripts/geography.py)

| Region | Subregions |
| --- | --- |
| Latin America and the Caribbean | Caribbean, Central America, South America |
| Northern America | US and Canada, Northern Atlantic territories |
| Europe | Northern Europe, Western Europe, Eastern Europe, Southern Europe |
| Africa | Northern Africa, Western Africa, Middle Africa, Eastern Africa, Southern Africa |
| Asia | Middle East, South Caucasus, Central Asia, East Asia, Southeast Asia, South Asia |
| Oceania | Australia and New Zealand, Melanesia, Micronesia, Polynesia |
| Antarctica | Antarctica |

- Latin America and the Caribbean follows the three M49 subregions. Argentina and Brazil are both in South America. Jamaica and Puerto Rico are in the Caribbean. Mexico and Belize are in Central America.
- Northern America's US and Canada branch contains those two countries. Bermuda, Greenland, and Saint Pierre and Miquelon are in Northern Atlantic territories.
- Middle East covers Iran and the M49 Western Asia countries outside the South Caucasus. Armenia, Azerbaijan and Georgia form the South Caucasus. Cyprus and Türkiye are in the Middle East for this crosswalk. Egypt is in Northern Africa, and Russia is in Eastern Europe.
- A separately resolved territory keeps its own geographic path. For example, an origin coded PR falls under Caribbean and an origin coded GP also falls under Caribbean. If a catalog resolves only to the sovereign country, the pipeline uses that code. The country level describes the geographic resolution of the source.

For example, these three countries illustrate how two South American countries and a Caribbean country roll up to the same region.

| Region | Subregion | Country |
| --- | --- | --- |
| Latin America and the Caribbean | South America | Brazil |
| Latin America and the Caribbean | Caribbean | Jamaica |
| Latin America and the Caribbean | South America | Argentina |

Export the complete machine-readable crosswalk with the following command.

```sh
python scripts/geography.py > /path/to/private-work/geography-v1.1.json
```

## Origin evidence

The pipeline downloads public, global catalogs before matching locally. MusicBrainz supplies the beginning area for an eligible artist type. Its area relationships connect a birthplace or formation place to a country. Wikidata supplies P19 (place of birth) for a human or P740 (location of formation) for an eligible musical ensemble. P1902 is the Spotify artist identifier. When several documented places agree on one country, a country can be known even when the exact locality is unresolved. [MusicBrainz artist areas](https://musicbrainz.org/doc/Artist) · [Wikidata birthplace](https://www.wikidata.org/wiki/Property:P19) · [Wikidata formation place](https://www.wikidata.org/wiki/Property:P740)

The local matcher first looks for a Spotify artist ID credited on a track in the archive. A unique artist name paired with an independently credited MusicBrainz release title can also establish identity. It discards generic or self-titled releases as evidence. For the remaining names, it requires a unique multiword canonical name of at least eight characters and matching MusicBrainz, Wikidata and Spotify links. If accepted sources disagree on the country, artist identity or whether the artist is a person or a group, the origin stays Unknown. The private output retains the evidence used for each accepted match.

The artist neighborhood links to the source record. The timeline's **Choose series within** menu narrows the picker and Top N buttons to a branch. **% of all listening** keeps the archive-wide denominator for each time slice. **% of selected series** shows the mix within the selection.

## Re-query or reproduce a run

Use Python 3.10 or later, DuckDB, xz, and the ISO Codes project's `iso_3166-1.json`. The Wikidata matcher accepts `--countries PATH` on systems without the Linux ISO Codes location. Start with the catalog and enrichment built by [the archive preparation steps](README.md). In the shell example, set `work` to a private directory, `history` to the extracted Spotify export, and `catalog` to the existing Spotify metadata directory.

```sh
work=/path/to/private-work
history=/path/to/spotify-history
catalog=/path/to/spotify-catalog
mkdir -p "$work"

python scripts/origins.py "$history" "$work/enrichment.json" "$catalog" "$work/musicbrainz" "$work/ids.json" --ids-only
python scripts/origins_wikidata.py fetch "$work/wikidata"
python scripts/origins_wikidata.py match "$work/wikidata" "$work/ids.json" "$work/wikidata-origins.json"
python scripts/origins.py "$history" "$work/enrichment.json" "$catalog" "$work/musicbrainz" "$work/origins.json" --download --wikidata "$work/wikidata-origins.json"
python scripts/prepare.py "$history" "$work/enrichment.json" "$work/genre-nomenclature.json" dist/archive.json.gz --origins "$work/origins.json"
```

For an exact replay, keep the original private inputs, the public catalog files, the code revision, and the geography version. Run the match and prepare steps against those saved inputs. For an update, fetch the Wikidata tables into a new directory and rerun both matchers. The SPARQL patterns and QLever endpoint are in [origins_wikidata.py](scripts/origins_wikidata.py). For a newer MusicBrainz snapshot, update the dated dump and release-credit revision in [origins.py](scripts/origins.py) and use a new cache directory. MusicBrainz's artist and area dumps are pinned to `20261202-001001`; the release-credit Parquet snapshot is pinned to `d53607bf7d7bf4f5c98a75871218e8747d258e9a`. Geographic boundary changes belong in [geography.py](scripts/geography.py); increment its version before rebuilding.

The December 2, 2026 Wikidata query returned the following public CSV snapshots. Use these SHA-256 checksums to identify the inputs for this run.

- `birthplace.csv` · `f791cd7b655712882221737f8d8f479b95ab24796588d9ff0c9ce9a61199ddc4`
- `formation.csv` · `8c81a27453711f367424473a26f8b1f2107387206cea5af74b2abf981cf369af`
- `ambiguous-ids.csv` · `633170af6137cefd86b8f905b6578fd22d165a15ceaf7938df11a1121964331d`

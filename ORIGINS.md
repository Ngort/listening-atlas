# Artist origin and geographic hierarchy

The timeline attributes each play once to its primary album artist. The location is the recorded birthplace of a person or the formation place of a group, orchestra or choir. Each resolved location has one path from region to subregion to country or territory. Unknown stays in the denominator at every level. Listening location, nationality, language, genre and the locations of band members do not establish an origin.

## Geographic boundaries · version 1.0

The crosswalk covers all 249 ISO 3166-1 country and territory codes plus the commonly used XK code for Kosovo. Each code occurs exactly once. It starts from UN M49 and uses the following project-specific subdivisions for exploring music. Borders follow the country or territory code resolved for the documented place. A historical empire or disputed birthplace can remain unresolved. [UN M49](https://unstats.un.org/unsd/methodology/m49/) · [Complete crosswalk](scripts/geography.py)

| Region | Subregions |
| --- | --- |
| Latin America and the Caribbean | Mexico, Central America, Caribbean, Andean South America, Brazil, Southern Cone, Guianas, South Atlantic islands |
| Northern America | US and Canada, Northern Atlantic territories |
| Europe | Northern Europe, Western Europe, Eastern Europe, Southern Europe |
| Africa | Northern Africa, Western Africa, Middle Africa, Eastern Africa, Southern Africa |
| Asia | Middle East, South Caucasus, Central Asia, East Asia, Southeast Asia, South Asia |
| Oceania | Australia and New Zealand, Melanesia, Micronesia, Polynesia |
| Antarctica | Antarctica |

- Southern Cone comprises Argentina, Chile, Paraguay and Uruguay. Brazil has its own subregion. Andean South America comprises Bolivia, Colombia, Ecuador, Peru and Venezuela. The Guianas comprise French Guiana, Guyana and Suriname.
- The Caribbean covers the island countries and territories under M49. Belize falls in Central America. Mexico has its own branch. Bermuda, Greenland, and Saint Pierre and Miquelon are in Northern Atlantic territories.
- Middle East covers Iran and the M49 Western Asia countries outside the South Caucasus. Armenia, Azerbaijan and Georgia form the South Caucasus. Cyprus and Türkiye are in the Middle East for this crosswalk. Egypt is in Northern Africa, and Russia is in Eastern Europe.
- A separately resolved territory keeps its own geographic path. For example, an origin coded PR falls under Caribbean and an origin coded GP also falls under Caribbean. If a catalog resolves only to the sovereign country, the pipeline uses that code. The country level describes the geographic resolution of the source.

Export the complete machine-readable crosswalk with:

```sh
python scripts/geography.py > /path/to/private-work/geography-v1.json
```

## Origin evidence

The pipeline downloads public, global catalogs before matching locally. MusicBrainz supplies the beginning area for an eligible artist type. Its area relationships connect a birthplace or formation place to a country. Wikidata supplies P19 (place of birth) for a human or P740 (location of formation) for an eligible musical ensemble. P1902 is the Spotify artist identifier. When several documented places agree on one country, a country can be known even when the exact locality is unresolved. [MusicBrainz artist areas](https://musicbrainz.org/doc/Artist) · [Wikidata birthplace](https://www.wikidata.org/wiki/Property:P19) · [Wikidata formation place](https://www.wikidata.org/wiki/Property:P740)

The artist neighborhood links to the source record. The timeline's **Choose series within** menu narrows the picker and Top N buttons to a branch. **% of all listening** keeps the archive-wide denominator for each time slice. **% of selected series** shows the mix within the selection.

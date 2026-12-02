"""Listening Atlas origin geography v1. Run this module to export the complete JSON crosswalk."""
import json


# Start from UN M49. The documented refinements keep all subdivisions disjoint.
VERSION = "1.0"
BASELINE = "https://unstats.un.org/unsd/methodology/m49/"
HIERARCHY = {
    "Latin America and the Caribbean": {
        "Mexico": "MX",
        "Central America": "BZ CR SV GT HN NI PA",
        "Caribbean": "AI AG AW BS BB BQ VG KY CU CW DM DO GD GP HT JM MQ MS PR BL KN LC MF VC SX TT TC VI",
        "Andean South America": "BO CO EC PE VE",
        "Brazil": "BR",
        "Southern Cone": "AR CL PY UY",
        "Guianas": "GF GY SR",
        "South Atlantic islands": "BV FK GS",
    },
    "Northern America": {
        "US and Canada": "US CA",
        "Northern Atlantic territories": "BM GL PM",
    },
    "Europe": {
        "Northern Europe": "AX DK EE FO FI GG IS IE IM JE LV LT NO SJ SE GB",
        "Western Europe": "AT BE FR DE LI LU MC NL CH",
        "Eastern Europe": "BY BG CZ HU PL MD RO RU SK UA",
        "Southern Europe": "AL AD BA HR GI GR VA IT XK MT ME MK PT SM RS SI ES",
    },
    "Africa": {
        "Northern Africa": "DZ EG LY MA SD TN EH",
        "Western Africa": "BJ BF CV CI GM GH GN GW LR ML MR NE NG SH SN SL TG",
        "Middle Africa": "AO CM CF TD CG CD GQ GA ST",
        "Eastern Africa": "IO BI KM DJ ER ET TF KE MG MW MU YT MZ RE RW SC SO SS UG TZ ZM ZW",
        "Southern Africa": "BW SZ LS NA ZA",
    },
    "Asia": {
        "Middle East": "BH CY IR IQ IL JO KW LB OM PS QA SA SY TR AE YE",
        "South Caucasus": "AM AZ GE",
        "Central Asia": "KZ KG TJ TM UZ",
        "East Asia": "CN HK MO KP JP MN KR TW",
        "Southeast Asia": "BN KH ID LA MY MM PH SG TH TL VN",
        "South Asia": "AF BD BT IN MV NP PK LK",
    },
    "Oceania": {
        "Australia and New Zealand": "AU CX CC HM NZ NF",
        "Melanesia": "FJ NC PG SB VU",
        "Micronesia": "GU KI MH FM NR MP PW UM",
        "Polynesia": "AS CK PF NU PN WS TK TO TV WF",
    },
    "Antarctica": {"Antarctica": "AQ"},
}


def country_paths():
    paths = {}
    subregions = set()
    for region, groups in HIERARCHY.items():
        for subregion, codes in groups.items():
            if subregion in subregions:
                raise ValueError(f"Subregion has more than one parent: {subregion}")
            subregions.add(subregion)
            for code in codes.split():
                if code in paths:
                    raise ValueError(f"Country or territory has more than one parent: {code}")
                paths[code] = {"region": region, "subregion": subregion}
    return paths


if __name__ == "__main__":
    print(json.dumps({"version": VERSION, "baseline": BASELINE, "countries": country_paths()},
                     ensure_ascii=False, indent=2, sort_keys=True))

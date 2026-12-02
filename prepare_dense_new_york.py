"""Build the New York atlas from real 2024 wind and synthetic annual turbine generation."""

import argparse
import gzip
import json
from collections import defaultdict
from pathlib import Path
from statistics import mean

from prepare_new_york import annual_generation, build_atlas
from prepare_site_geography import DOCS, read_land_cover, read_terrain_tiff
from recommend_geographic_sites import distance_km


def synthetic_generation(actual, pilot):
    """Anchor each annual estimate to 2024 and blend in nearby pilot generation."""
    years = defaultdict(list)
    for day, row in zip(pilot["dates"], pilot["speeds"]):
        if day < "2024-01-01":
            years[day[:4]].append(row)
    baseline, = annual_generation({"2024": actual["speeds"]})
    legacy = dict(zip(years, annual_generation(years)))
    estimates = {year: [] for year in legacy}
    for site, generation in zip(actual["locations"], baseline):
        closest = sorted(enumerate(pilot["locations"]), key=lambda item: distance_km(site, item[1]))[:4]
        weights = [(index, 1 / max(0.1, distance_km(site, point)) ** 2) for index, point in closest]
        total = sum(weight for _, weight in weights)
        for year, values in legacy.items():
            nearby = sum(values[index] * weight for index, weight in weights) / total
            estimates[year].append(round(0.75 * generation + 0.25 * nearby, 2))
    return estimates


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("archive", "pilot", "terrain", "land_cover"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    with gzip.open(args.archive, "rt") as stream:
        actual = json.load(stream)
    pilot = json.loads(args.pilot.read_text(encoding="utf-8").split("=", 1)[1].strip().removesuffix(";"))
    estimates = synthetic_generation(actual, pilot["archive"])
    result = build_atlas(actual["locations"], actual["dates"], actual["speeds"],
                         pilot["boundary"], pilot["shorelines"], read_terrain_tiff(args.terrain),
                         read_land_cover(args.land_cover), is_ny=True, annual_estimates=estimates)
    result["archive"]["gridCells"] = actual["cells"]
    result["annualEstimates"] = estimates
    result["defaultMask"] = result["bestMask"]
    target = DOCS / "new-york-atlas.js"
    temporary = target.with_suffix(".tmp")
    temporary.write_text("window.newYorkAtlas = " + json.dumps(result, separators=(",", ":"), allow_nan=False)
                         + ";\n", encoding="utf-8")
    temporary.replace(target)
    print({key: result[key] for key in ("bestMask", "transfer", "candidateCount", "shoreCorrelation")})
    print("Best:", result["comparisons"][result["bestMask"]])
    print("NJ inputs refitted:", result["comparisons"][31])


if __name__ == "__main__":
    main()

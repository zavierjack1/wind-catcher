"""Generate unsampled New Jersey recommendations for every geographic input combination."""

import argparse
import json
import math
from pathlib import Path
from statistics import mean

from energy_benchmark import (
    GEOGRAPHIC_COLUMNS, atlantic_shore, example_annual_generation, geographic_features,
    linear_regression, load_annual_readings, load_site_geography, select_geographic_features,
)
from prepare_site_geography import DOCS, read_land_cover, read_terrain, summarize_sites


def distance_km(a, b):
    scale = math.cos(math.radians(a[0]))
    return math.hypot(a[0] - b[0], (a[1] - b[1]) * scale) * 111.195


def inside_ring(lat, lon, ring):
    inside = False
    for (x, y), (next_x, next_y) in zip(ring, ring[1:] + ring[:1]):
        if (y > lat) != (next_y > lat) and lon < x + (next_x - x) * (lat - y) / (next_y - y):
            inside = not inside
    return inside


def candidate_grid(locations, rings):
    longitudes, latitudes = zip(*(point for ring in rings for point in ring))
    for i in range(math.ceil(min(latitudes) / 0.025), math.floor(max(latitudes) / 0.025) + 1):
        lat = round(i * 0.025, 5)
        for j in range(math.ceil(min(longitudes) / 0.035), math.floor(max(longitudes) / 0.035) + 1):
            lon = round(j * 0.035, 5)
            point = (lat, lon)
            if sum(inside_ring(lat, lon, ring) for ring in rings) % 2 and all(
                distance_km(point, site) >= 3 for site in locations
            ):
                yield point


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("land_cover_tiff", type=Path, help="Same regional NLCD 2020 TIFF used by prepare_site_geography.py")
    args = parser.parse_args()
    sites, annual = load_annual_readings()
    source = (DOCS / "new-jersey.js").read_text(encoding="utf-8")
    rings = json.loads(source.split("window.newJerseyBoundary = ", 1)[1].split(";", 1)[0])
    grid = list(candidate_grid(sites, rings))
    shore = atlantic_shore()
    terrain = read_terrain()
    cover = read_land_cover(args.land_cover_tiff)
    geography = summarize_sites(grid, cover, terrain)
    candidates = [[*point, features["terrain_elevation"]] for point, features in zip(grid, geography)]
    training = geographic_features(sites, load_site_geography(sites), shore)
    testing = geographic_features(candidates, geography, shore)
    targets = [mean(year) for year in zip(*[
        [example_annual_generation(values) for values in zip(*rows)] for rows in annual.values()
    ])]
    max_full_load_hours = 24 * mean(map(len, annual.values()))
    result = {}
    for mask in range(1, 1 << len(GEOGRAPHIC_COLUMNS)):
        predictions = linear_regression(select_geographic_features(training, mask), targets,
                                        select_geographic_features(testing, mask))
        shortlist = []
        for index in sorted(range(len(grid)), key=lambda i: predictions[i], reverse=True):
            point = grid[index]
            if all(distance_km(point, [site[0], site[1]]) >= 12 for site in shortlist):
                hours = max(0, min(max_full_load_hours, predictions[index] / 3))
                shortlist.append([*point, round(hours, 3)])
            if len(shortlist) == 5:
                break
        if len(shortlist) != 5:
            raise ValueError(f"Model {mask} only produced {len(shortlist)} candidates.")
        result[mask] = shortlist
    (DOCS / "geographic-recommendations.js").write_text(
        "window.windGeographicRecommendations = " + json.dumps(result, separators=(",", ":")) + ";\n", encoding="utf-8"
    )
    print(f"Scored {len(grid)} unsampled locations across {len(result)} models.")


if __name__ == "__main__":
    main()

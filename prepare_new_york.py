"""Build the offline New York or Connecticut atlas and evaluate geographic holdouts."""

import argparse
import base64
import gzip
import json
import math
import struct
from collections import defaultdict
from pathlib import Path
from statistics import mean
from xml.etree import ElementTree
from zipfile import ZipFile

from energy_benchmark import (
    compare_geographic_models, distance_to_shore, example_annual_generation, geographic_features,
    linear_regression, load_annual_readings, load_site_geography, rank_correlation, select_geographic_features,
)
from prepare_site_geography import DOCS, read_land_cover, read_terrain_tiff, summarize_sites
from recommend_geographic_sites import distance_km, inside_ring

NJ_WINNER = 31


def load_boundary(path, state_name):
    with ZipFile(path) as archive:
        name = next(name for name in archive.namelist() if name.endswith(".kml"))
        root = ElementTree.fromstring(archive.read(name))
    place = next(item for item in root.findall(".//{*}Placemark") if state_name in (item.findtext("{*}name") or ""))
    return [[[round(float(v), 5) for v in point.split(",")[:2]] for point in node.text.split()]
            for node in place.findall(".//{*}LinearRing/{*}coordinates")]


def load_shore(path):
    lines = []
    for feature in json.loads(path.read_text(encoding="utf-8"))["features"]:
        geometry = feature["geometry"]
        parts = [geometry["coordinates"]] if geometry["type"] == "LineString" else geometry["coordinates"]
        for part in parts:
            line = []
            for a, b in zip(part, part[1:]):
                if max(a[0], b[0]) >= -81 and min(a[0], b[0]) <= -69 and max(a[1], b[1]) >= 37 and min(a[1], b[1]) <= 46:
                    if not line:
                        line.append(a)
                    line.append(b)
                elif line:
                    lines.append(line)
                    line = []
            if line:
                lines.append(line)
    return lines


def regional_shore_distance(lat, lon, lines):
    return min(distance_to_shore(lat, lon, line) for line in lines)


def extract_archive(path, state):
    with gzip.open(path, "rt", encoding="utf-8") as stream:
        data = json.load(stream)
    indices = [i for i, site in enumerate(data["locations"]) if site["state"] == state]
    if len(indices) < 12:
        raise ValueError(f"{state} needs enough archive locations for four geographic holdouts.")
    sites = [[data["locations"][i][field] for field in ("latitude", "longitude", "elevation_m")] for i in indices]
    return sites, data["dates"], [[row[i] for i in indices] for row in data["speeds"]]


def geographic_folds(sites):
    order = sorted(range(len(sites)), key=lambda i: sites[i][0])
    blocks = []
    for half in (order[:len(order)//2], order[len(order)//2:]):
        half.sort(key=lambda i: sites[i][1])
        blocks += [half[:len(half)//2], half[len(half)//2:]]
    return [([i for i in range(len(sites)) if i not in block], block) for block in blocks]


def annual_generation(years):
    return [[example_annual_generation(values) for values in zip(*rows)] for rows in years.values()]


def build_candidates(sites, boundary, lat_step, lon_step, max_distance):
    longitudes, latitudes = zip(*(point for ring in boundary for point in ring))
    for i in range(math.ceil(min(latitudes) / lat_step), math.floor(max(latitudes) / lat_step) + 1):
        lat = round(i * lat_step, 5)
        for j in range(math.ceil(min(longitudes) / lon_step), math.floor(max(longitudes) / lon_step) + 1):
            lon = round(j * lon_step, 5)
            point = (lat, lon)
            if sum(inside_ring(lat, lon, ring) for ring in boundary) % 2:
                nearest = min(distance_km(point, site) for site in sites)
                if 3 <= nearest <= max_distance:
                    yield point


def terrain_bundle(terrain):
    west, north, dx, dy, cols, rows, cell = terrain
    values = [cell(x, y) for y in range(0, rows, 2) for x in range(0, cols, 2)]
    assert math.isclose(dx, dy)
    return {"west": west, "north": north, "step": round(dx * 2, 8), "columns": math.ceil(cols / 2),
            "rows": math.ceil(rows / 2), "encoded": base64.b64encode(struct.pack("<" + "h" * len(values), *values)).decode()}


def shortlist(features, grid, targets, minimum_spacing):
    results = {}
    for mask in range(1, 64):
        predictions = linear_regression(select_geographic_features(features, mask), targets,
                                        select_geographic_features(grid, mask))
        selected = []
        for index in sorted(range(len(grid)), key=predictions.__getitem__, reverse=True):
            point = grid[index][:2]
            if all(distance_km(point, site) >= minimum_spacing for site in selected):
                peak_hours = 8784
                selected.append([*point, round(max(0, min(peak_hours, predictions[index] / 3)), 3)])
            if len(selected) == 5:
                break
        if len(selected) != 5:
            raise ValueError(f"Model {mask} produced fewer than five candidates.")
        results[mask] = selected
    return results


def transfer_score(sites, targets, shore, new_features, new_targets, folds):
    nj_features = geographic_features(sites, load_site_geography(sites), shore, regional_shore_distance)
    x_train = select_geographic_features(nj_features, NJ_WINNER)
    x_test = select_geographic_features(new_features, NJ_WINNER)
    scores, errors = [], []
    for y_train, y_test in zip(targets, new_targets):
        predictions = linear_regression(x_train, y_train, x_test)
        errors.extend(abs(a - p) for a, p in zip(y_test, predictions))
        for _, block in folds:
            scores.append(rank_correlation([y_test[i] for i in block], [predictions[i] for i in block]))
    return {"correlation": mean(scores), "mae": mean(errors)}


def build_atlas(locations, dates, speeds, boundary, shore, terrain, cover, *, is_ny, geography=None, annual_estimates=None):
    if geography is None:
        geography = summarize_sites(locations, cover, terrain)
    years = defaultdict(list)
    for date, row in zip(dates, speeds):
        years[date[:4]].append(row)
    generation = annual_generation(years)
    features = geographic_features(locations, geography, shore, regional_shore_distance)
    folds = geographic_folds(locations)
    typical = list(map(mean, zip(*generation, *(annual_estimates or {}).values())))
    training_targets = typical if annual_estimates is not None else None
    comparisons = compare_geographic_models(features, generation, folds, training_targets=training_targets)
    best = max(comparisons, key=lambda mask: (comparisons[mask]["correlation"], -comparisons[mask]["mae"]))
    transfer = None
    if is_ny:
        nj_locations, nj_years = load_annual_readings()
        if not years.keys() <= nj_years.keys():
            raise ValueError("New Jersey must cover every year in the transfer test.")
        matched_years = {year: nj_years[year] for year in years}
        transfer = transfer_score(nj_locations, annual_generation(matched_years), shore, features, generation, folds)
    grid = (0.05, 0.065, 45) if is_ny else (0.025, 0.035, 25)
    site_geography = summarize_sites(build_candidates(locations, boundary, *grid), cover, terrain, skip_missing=True)
    candidate_sites = [[*geo["location"], geo["terrain_elevation"]] for geo in site_geography]
    candidates = geographic_features(candidate_sites, site_geography, shore, regional_shore_distance)
    recommendations = shortlist(features, candidates, typical, 30 if is_ny else 15)

    scores = {}
    for year, rows in years.items():
        target = [mean(speed ** 3 for speed in values) for values in zip(*rows)]
        values = [None] * len(locations)
        for train, test in folds:
            predictions = linear_regression([locations[i] for i in train], [target[i] for i in train],
                                            [locations[i] for i in test])
            for i, prediction in zip(test, predictions):
                values[i] = round(prediction, 4)
        scores[year] = values

    if annual_estimates is not None:
        selected = select_geographic_features(features, best)
        for year in years:
            for train, test in folds:
                predictions = linear_regression([selected[i] for i in train], [typical[i] for i in train],
                                                [selected[i] for i in test])
                for index, prediction in zip(test, predictions):
                    scores[year][index] = round(max(0, prediction / 3), 4)

    actual_mean = list(map(mean, zip(*generation)))
    result = {"archive": {"locations": locations, "dates": dates, "speeds": speeds},
              "boundary": boundary, "shorelines": shore, "terrain": terrain_bundle(terrain),
              "geography": geography, "comparisons": comparisons, "recommendations": recommendations,
              "scores": scores, "defaultMask": NJ_WINNER if is_ny else best, "bestMask": best, "transfer": transfer,
              "candidateCount": len(candidates), "shoreCorrelation": rank_correlation([f[3] for f in features], actual_mean)}
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("archive", "states", "coastline", "terrain", "land_cover"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--state", choices=("NY", "CT"), default="NY")
    args = parser.parse_args()
    is_ny = args.state == "NY"
    name = "New York" if is_ny else "Connecticut"
    locations, dates, speeds = extract_archive(args.archive, args.state)
    boundary = load_boundary(args.states, name)
    shore = load_shore(args.coastline)
    terrain = read_terrain_tiff(args.terrain)
    cover = read_land_cover(args.land_cover)
    result = build_atlas(locations, dates, speeds, boundary, shore, terrain, cover, is_ny=is_ny)
    filename, variable = ("new-york-atlas.js", "newYorkAtlas") if is_ny else ("connecticut-atlas.js", "connecticutAtlas")
    (DOCS / filename).write_text(
        f"window.{variable} = " + json.dumps(result, separators=(",", ":"), allow_nan=False) + ";\n", encoding="utf-8"
    )
    print(f"{args.state}: {len(locations)} archive sites, {result['candidateCount']} candidate locations, folds {[len(test) for _, test in geographic_folds(locations)]}")
    print(f"Shore distance association: {result['shoreCorrelation']:.3f}")
    print(f"Best {args.state} combination {result['bestMask']}: {result['comparisons'][result['bestMask']]}")
    if is_ny:
        print(f"NJ inputs fit on NY: {result['comparisons'][NJ_WINNER]}")
        print(f"NJ coefficients applied to NY: {result['transfer']}")


if __name__ == "__main__":
    main()

"""Measure whether the top three predictions land in the best 10% of each holdout."""

import json
from collections import defaultdict
from math import ceil
from statistics import mean

from energy_benchmark import (
    atlantic_shore, geographic_features, linear_regression, load_annual_readings,
    load_site_geography, new_jersey_folds, select_geographic_features,
)
from prepare_new_york import annual_generation, geographic_folds, regional_shore_distance
from prepare_site_geography import DOCS, read_bundle


def benchmark(features, generation, folds, training_targets=None):
    results = {}
    for mask in range(1, 64):
        selected = select_geographic_features(features, mask)
        hits = picks = 0
        for train, test in folds:
            x_train = [selected[i] for i in train]
            x_test = [selected[i] for i in test]
            for actual in generation:
                targets = actual if training_targets is None else training_targets
                predictions = linear_regression(x_train, [targets[i] for i in train], x_test)
                top = sorted(range(len(test)), key=predictions.__getitem__, reverse=True)[:3]
                cut = sorted((actual[i] for i in test), reverse=True)[ceil(len(test) * .1) - 1]
                hits += sum(actual[test[i]] >= cut for i in top)
                picks += len(top)
        results[mask] = [hits, picks]
    return results


def regional_benchmark(bundle):
    archive = bundle["archive"]
    locations = archive["locations"]
    years = defaultdict(list)
    for date, row in zip(archive["dates"], archive["speeds"]):
        years[date[:4]].append(row)
    generation = annual_generation(years)
    estimates = bundle.get("annualEstimates")
    targets = list(map(mean, zip(*generation, *estimates.values()))) if estimates else None
    features = geographic_features(locations, bundle["geography"], bundle["shorelines"], regional_shore_distance)
    return benchmark(features, generation, geographic_folds(locations), targets)


def main():
    locations, years = load_annual_readings()
    features = geographic_features(locations, load_site_geography(locations), atlantic_shore())
    results = {"nj": benchmark(features, annual_generation(years), new_jersey_folds(locations)),
               "ny": regional_benchmark(read_bundle("new-york-atlas.js")),
               "ct": regional_benchmark(read_bundle("connecticut-atlas.js"))}
    target = DOCS / "top-pick-validation.js"
    target.write_text("window.windTopPickValidation = " + json.dumps(results, separators=(",", ":")) + ";\n",
                      encoding="utf-8")
    for state, mask in (("nj", 31), ("ny", 53), ("ct", 62)):
        print(state, *results[state][mask])


if __name__ == "__main__":
    main()

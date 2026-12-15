"""Export fitted geographic models for the Python prediction API."""

import json
from collections import defaultdict
from pathlib import Path
from statistics import mean

from energy_benchmark import (
    atlantic_shore, distance_to_shore, geographic_features, linear_regression,
    load_annual_readings, load_site_geography, select_geographic_features,
)
from prepare_new_york import annual_generation, regional_shore_distance
from prepare_site_geography import read_bundle

DATA = Path(__file__).resolve().parent / "prediction_data"


def fit_models(features, yearly_generation):
    targets = list(map(mean, zip(*yearly_generation)))
    models = {}
    for mask in range(1, 64):
        training = select_geographic_features(features, mask)
        # Sample the affine regression at its mean and one unit along each axis.
        # This preserves the same solver and column ordering used in the atlas.
        center = list(map(mean, zip(*training)))
        basis = [center, *[[value + (index == axis) for index, value in enumerate(center)]
                          for axis in range(len(center))]]
        offset, *shifted = linear_regression(training, targets, basis)
        models[mask] = {"center": center, "offset": offset,
                        "coefficients": [value - offset for value in shifted]}
    return models


def regional_models(bundle):
    archive = bundle["archive"]
    years = defaultdict(list)
    for date, row in zip(archive["dates"], archive["speeds"]):
        years[date[:4]].append(row)
    estimates = bundle.get("annualEstimates", {})
    features = geographic_features(archive["locations"], bundle["geography"], bundle["shorelines"],
                                   regional_shore_distance)
    return fit_models(features, [*annual_generation(years), *estimates.values()])


def main():
    locations, years = load_annual_readings()
    features = geographic_features(locations, load_site_geography(locations), atlantic_shore(), distance_to_shore)
    result = {"nj": fit_models(features, annual_generation(years)),
              "ny": regional_models(read_bundle("new-york-atlas.js")),
              "ct": regional_models(read_bundle("connecticut-atlas.js"))}
    (DATA / "models.json").write_text(json.dumps(result, separators=(",", ":"), allow_nan=False) + "\n",
                                      encoding="utf-8")


if __name__ == "__main__":
    main()

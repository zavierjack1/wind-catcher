"""Compare annual wind-energy potential estimates at unseen New Jersey locations."""

import argparse
import json
from collections import defaultdict
from math import cos, hypot, radians, sqrt
from pathlib import Path
from statistics import mean, median


def load_annual_readings():
    path = Path(__file__).resolve().parent / "docs" / "weather.js"
    payload = path.read_text(encoding="utf-8").split("=", 1)[1].strip()
    archive = json.loads(payload.removesuffix(";"))
    annual_readings = defaultdict(list)
    for date, row in zip(archive["dates"], archive["speeds"]):
        annual_readings[date[:4]].append(row)

    return archive["locations"], annual_readings


def load_archive():
    locations, annual_readings = load_annual_readings()
    scores = {
        year: [mean(speed ** 3 for speed in site if speed is not None)
               for site in zip(*rows)]
        for year, rows in annual_readings.items()
    }
    return locations, scores


def distance_weighted(train, targets, test):
    longitude_scale = cos(radians(mean(lat for lat, _, _ in train)))
    predictions = []
    for lat, lon, _ in test:
        distances = [hypot(lat - a, (lon - b) * longitude_scale) for a, b, _ in train]
        if 0 in distances:
            predictions.append(mean(y for distance, y in zip(distances, targets) if distance == 0))
            continue
        weights = [1 / distance ** 2 for distance in distances]
        predictions.append(sum(w * y for w, y in zip(weights, targets)) / sum(weights))
    return predictions


def linear_regression(train, targets, test):
    """Fit ordinary least squares by orthogonalizing the three centered inputs."""
    def dot(left, right):
        return sum(a * b for a, b in zip(left, right))

    train_columns = list(zip(*train))
    test_columns = list(zip(*test))
    basis = []
    predictions = [mean(targets)] * len(test)
    for train_column, test_column in zip(train_columns, test_columns):
        center = mean(train_column)
        train_vector = [value - center for value in train_column]
        test_vector = [value - center for value in test_column]
        for prior_train, prior_test, squared_norm in basis:
            projection = dot(train_vector, prior_train) / squared_norm
            train_vector = [value - projection * prior for value, prior in zip(train_vector, prior_train)]
            test_vector = [value - projection * prior for value, prior in zip(test_vector, prior_test)]
        squared_norm = dot(train_vector, train_vector)
        if squared_norm < 1e-12:
            continue
        basis.append((train_vector, test_vector, squared_norm))
        slope = dot(targets, train_vector) / squared_norm
        predictions = [value + slope * feature for value, feature in zip(predictions, test_vector)]
    return predictions


def ranks(values):
    return [sum(other < value for other in values) +
            (sum(other == value for other in values) - 1) / 2 for value in values]


def rank_correlation(actual, predicted):
    actual_ranks = ranks(actual)
    predicted_ranks = ranks(predicted)
    actual_center = mean(actual_ranks)
    predicted_center = mean(predicted_ranks)
    a = [rank - actual_center for rank in actual_ranks]
    p = [rank - predicted_center for rank in predicted_ranks]
    denominator = sqrt(sum(x ** 2 for x in a) * sum(y ** 2 for y in p))
    return sum(x * y for x, y in zip(a, p)) / denominator if denominator else 0.0


def atlantic_shore():
    source = (Path(__file__).resolve().parent / "docs" / "new-jersey.js").read_text(encoding="utf-8")
    boundary = json.loads(source.split("window.newJerseyBoundary = ", 1)[1].split(";", 1)[0])
    start, end = json.loads(source.split("window.atlanticShoreRange = ", 1)[1].split(";", 1)[0])
    return boundary[0][start:end]


def distance_to_shore(latitude, longitude, shore):
    scale = cos(radians(latitude))
    distances = []
    for (a_lon, a_lat), (b_lon, b_lat) in zip(shore, shore[1:]):
        x, y = (a_lon - longitude) * scale, a_lat - latitude
        dx, dy = (b_lon - a_lon) * scale, b_lat - a_lat
        square = dx ** 2 + dy ** 2
        t = max(0, min(1, -(x * dx + y * dy) / square)) if square else 0
        distances.append(hypot(x + t * dx, y + t * dy))
    return min(distances) * 111.195


def example_annual_generation(values):
    # Same 3 MW example power curve and daily aggregation as docs/turbine-model.js.
    fractions = [0 if speed < 3 or speed >= 25 else min(1, (speed ** 3 - 3 ** 3) / (12 ** 3 - 3 ** 3))
                 for speed in values if speed is not None]
    return mean(fractions) * len(values) * 24 * 3


def load_site_geography(locations):
    path = Path(__file__).resolve().parent / "docs" / "site-geography.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    if [site["location"] for site in data] != [point[:2] for point in locations]:
        raise ValueError("Site geography must match the wind archive coordinates and order.")
    return data


GEOGRAPHIC_COLUMNS = ((0,), (1,), (2,), (3,), (4,), (5, 6, 7, 8))


def geographic_features(sites, geography, shore, distance=distance_to_shore):
    # Open land is the reference because the cover shares add to 100%.
    classes = ("water", "forest", "developed", "wetland")
    return [[*site, distance(*site[:2], shore), geo["relative_elevation"],
             *(geo["land_cover"][name] for name in classes)] for site, geo in zip(sites, geography)]


def select_geographic_features(rows, mask):
    columns = [column for i, group in enumerate(GEOGRAPHIC_COLUMNS) if mask & (1 << i) for column in group]
    return [[row[column] for column in columns] for row in rows]


def run_shore_benchmark(locations, folds, geography):
    shore = atlantic_shore()
    with_distance = [[*site, distance_to_shore(*site[:2], shore)] for site in locations]
    _, annual_readings = load_annual_readings()
    generation = [[example_annual_generation(values) for values in zip(*rows)]
                  for rows in annual_readings.values()]
    models = {
        "Shore distance alone": [[site[-1]] for site in with_distance],
        "Coordinates and elevation": locations,
        "Coordinates, elevation and shore": with_distance,
    }

    rows = geographic_features(locations, geography, shore)
    print("\nGeography-only benchmark · annual generation (3 MW scenario)")
    print(f"{'Features':34} {'Spearman rank correlation':>25} {'MAE (MWh/yr)':>14}")
    def evaluate(features):
        return evaluate_generation_model(features, generation, folds)

    for name, features in models.items():
        correlation, error = evaluate(features)
        print(f"{name:34} {correlation:25.3f} {error:14.1f}")

    comparisons = compare_geographic_models(rows, generation, folds)

    print("\nAdded factors · held-out Spearman / MAE (MWh/yr)")
    for mask, label in [(15, "Original four inputs"), (31, "Plus relative elevation"),
                        (47, "Plus land cover"), (63, "Plus both")]:
        result = comparisons[mask]
        print(f"{label:26} {result['correlation']:.3f} / {result['mae']:.1f}")

    print("\nFactor ranking · change in held-out Spearman from including each factor")
    for item in comparisons[63]["ranking"]:
        print(f"{item['factor']:20} {item['impact']:+.4f}")
    return comparisons


def evaluate_generation_model(features, generation, folds, *, training_targets=None):
    errors = []
    correlations = []
    for train, test in folds:
        for values in generation:
            actual = [values[i] for i in test]
            targets = values if training_targets is None else training_targets
            predicted = linear_regression(
                [features[i] for i in train], [targets[i] for i in train],
                [features[i] for i in test],
            )
            errors.extend(abs(a - p) for a, p in zip(actual, predicted))
            correlations.append(rank_correlation(actual, predicted))
    return mean(correlations), mean(errors)


def compare_geographic_models(rows, generation, folds, *, training_targets=None):
    factors = ("latitude", "longitude", "elevation", "shore", "relativeElevation", "landCover")
    comparisons = {}
    for mask in range(1, 1 << len(factors)):
        included = [i for i in range(len(factors)) if mask & (1 << i)]
        features = select_geographic_features(rows, mask)
        correlation, error = evaluate_generation_model(features, generation, folds, training_targets=training_targets)
        ranking = [
            {"factor": factors[i], "impact": round(correlation - comparisons[mask ^ (1 << i)]["correlation"], 4)}
            for i in included if mask ^ (1 << i)
        ]
        ranking.sort(key=lambda item: item["impact"], reverse=True)
        comparisons[mask] = {"correlation": correlation, "mae": error, "ranking": ranking}

    return comparisons


def new_jersey_folds(locations):
    middle_lat = median(lat for lat, _, _ in locations)
    middle_lon = median(lon for _, lon, _ in locations)
    regions = [(lat >= middle_lat, lon >= middle_lon) for lat, lon, _ in locations]
    return [
        ([i for i, value in enumerate(regions) if value != region],
         [i for i, value in enumerate(regions) if value == region])
        for region in sorted(set(regions))
    ]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--export", action="store_true", help="Update the atlas prediction data.")
    args = parser.parse_args()
    locations, annual_scores = load_archive()
    models = {"Distance-weighted interpolation": distance_weighted, "Linear regression": linear_regression}
    errors = defaultdict(list)
    correlations = defaultdict(list)

    predictions = {year: [None] * len(locations) for year in annual_scores}
    folds = new_jersey_folds(locations)
    for train_indices, test_indices in folds:
        train = [locations[i] for i in train_indices]
        test = [locations[i] for i in test_indices]
        for year, scores in annual_scores.items():
            targets = [scores[i] for i in train_indices]
            actual = [scores[i] for i in test_indices]
            for name, predict in models.items():
                predicted = predict(train, targets, test)
                if predict is linear_regression:
                    for index, score in zip(test_indices, predicted):
                        predictions[year][index] = round(score, 4)
                errors[name].extend(abs(a - p) for a, p in zip(actual, predicted))
                correlations[name].append(rank_correlation(actual, predicted))

    print(f"{len(locations)} locations, {len(annual_scores)} years, "
          f"{len(folds)} held-out regions")
    print(f"{'Method':34} {'Spearman rank correlation':>25} {'Score MAE':>10}")
    for name in models:
        print(f"{name:34} {mean(correlations[name]):25.3f} {mean(errors[name]):10.1f}")

    geography = load_site_geography(locations)
    comparisons = run_shore_benchmark(locations, folds, geography)

    if args.export:
        path = Path(__file__).resolve().parent / "docs" / "energy-predictions.js"
        path.write_text("window.windEnergyPredictions = " + json.dumps(predictions) + ";\n", encoding="utf-8")
        path.with_name("generation-factor-ranking.js").write_text(
            "window.windGenerationFactorComparisons = " + json.dumps(comparisons) + ";\n"
            "window.windSiteGeography = " + json.dumps(geography) + ";\n", encoding="utf-8"
        )


if __name__ == "__main__":
    main()

"""Package the cached daily Open-Meteo data for the static demo."""
import csv
import json
from pathlib import Path

output = Path(__file__).resolve().parent
locations = {}
days = {}
with (output.parent / "nj_weather_data_daily.csv").open(newline="") as file:
    for row in csv.DictReader(file):
        location = (float(row["latitude"]), float(row["longitude"]), float(row["elevation"]))
        index = locations.setdefault(location, len(locations))
        # The original archive request used Open-Meteo's default km/h units.
        speed = float(row["wind_speed_100m"]) / 3.6
        days.setdefault(row["date"], {})[index] = round(speed, 2)

payload = {
    "locations": list(locations),
    "dates": sorted(days),
    "speeds": [[days[date].get(index) for index in range(len(locations))] for date in sorted(days)],
}
(output / "weather.js").write_text("window.windArchive = " + json.dumps(payload, separators=(",", ":"), allow_nan=False) + ";\n")

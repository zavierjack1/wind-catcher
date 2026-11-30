from meteostat import Daily
from meteostat import Stations
from datetime import datetime

def fetch_meteostat_data():
    stations = Stations()
    stations = stations.region('US', 'NJ').fetch()

    # # Set time period
    start = datetime(2020, 1, 1)
    end = datetime(2025, 12, 31)

    data = Daily(stations, start, end)
    data = data.fetch()

    # Merge weather data with station metadata (longitude, latitude, etc.)
    data = data.merge(
        stations[['latitude', 'longitude']],  # Select only latitude and longitude
        left_on='station',  # Match station IDs in weather data
        right_index=True    # Match station IDs in station metadata (index)
    )

    return data
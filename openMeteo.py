import openmeteo_requests

import pandas as pd
import requests_cache
from retry_requests import retry

# Setup the Open-Meteo API client with cache and retry on error
cache_session = requests_cache.CachedSession('.cache', expire_after = -1)
retry_session = retry(cache_session, retries = 5, backoff_factor = 0.2)
openmeteo = openmeteo_requests.Client(session = retry_session)

# Make sure all required weather variables are listed here
# The order of variables in hourly or daily is important to assign them correctly below
# url = "https://archive-api.open-meteo.com/v1/archive"
# params = {
# 	"latitude": [39.75710706451613, 40.787478451612905, 40.291373709677416, 39.56629754838709, 41.01644987096774],
# 	"longitude": [-74.91957487096774, -75.02664022580645, -74.73221050000001, -75.05340656451612, -74.17011738709678],
# 	"start_date": "2025-08-01",
# 	"end_date": "2025-08-31",
# 	"hourly": ["temperature_2m", "wind_speed_100m", "wind_direction_100m"],
# }
# responses = openmeteo.weather_api(url, params=params)

# # Process 5 locations
# for response in responses:
# 	print(f"\nCoordinates: {response.Latitude()}°N {response.Longitude()}°E")
# 	print(f"Elevation: {response.Elevation()} m asl")
# 	print(f"Timezone difference to GMT+0: {response.UtcOffsetSeconds()}s")
	
# 	# Process hourly data. The order of variables needs to be the same as requested.
# 	hourly = response.Hourly()
# 	hourly_temperature_2m = hourly.Variables(0).ValuesAsNumpy()
# 	hourly_wind_speed_100m = hourly.Variables(1).ValuesAsNumpy()
# 	hourly_wind_direction_100m = hourly.Variables(2).ValuesAsNumpy()
	
# 	hourly_data = {"date": pd.date_range(
# 		start = pd.to_datetime(hourly.Time(), unit = "s", utc = True),
# 		end = pd.to_datetime(hourly.TimeEnd(), unit = "s", utc = True),
# 		freq = pd.Timedelta(seconds = hourly.Interval()),
# 		inclusive = "left"
# 	)}
	
# 	hourly_data["temperature_2m"] = hourly_temperature_2m
# 	hourly_data["wind_speed_100m"] = hourly_wind_speed_100m
# 	hourly_data["wind_direction_100m"] = hourly_wind_direction_100m
	
# 	hourly_dataframe = pd.DataFrame(data = hourly_data)
# 	print("\nHourly data\n", hourly_dataframe)
	
def fetch_weather_data(coordinates, start_date, end_date):
    """
    Fetch weather data (temperature, wind speed, wind direction) for a list of coordinates.

    Args:
        coordinates (list): A list of (latitude, longitude) tuples.
        start_date (str): The start date in "YYYY-MM-DD" format.
        end_date (str): The end date in "YYYY-MM-DD" format.

    Returns:
        DataFrame: A Pandas DataFrame containing the date, temperature, wind speed, and wind direction.
    """
    # Prepare the API parameters
    latitudes, longitudes = zip(*coordinates)
    params = {
        "latitude": latitudes,
        "longitude": longitudes,
        "start_date": start_date,
        "end_date": end_date,
        "hourly": ["temperature_2m", "wind_speed_100m", "wind_direction_100m"],
    }


    # Fetch data from the Open-Meteo API
    responses = openmeteo.weather_api("https://archive-api.open-meteo.com/v1/archive", params=params)
    # Process the responses
    all_data = []
    for response in responses:
        # Extract metadata
        latitude = response.Latitude()
        longitude = response.Longitude()

        # Extract hourly data
        hourly = response.Hourly()
        hourly_temperature_2m = hourly.Variables(0).ValuesAsNumpy()
        hourly_wind_speed_100m = hourly.Variables(1).ValuesAsNumpy()
        hourly_wind_direction_100m = hourly.Variables(2).ValuesAsNumpy()

        # Create a DataFrame for this location
        hourly_data = {
            "date": pd.date_range(
                start=pd.to_datetime(hourly.Time(), unit="s", utc=True),
                end=pd.to_datetime(hourly.TimeEnd(), unit="s", utc=True),
                freq=pd.Timedelta(seconds=hourly.Interval()),
                inclusive="left"
            ),
            "latitude": latitude,
            "longitude": longitude,
            "temperature_2m": hourly_temperature_2m,
            "wind_speed_100m": hourly_wind_speed_100m,
            "wind_direction_100m": hourly_wind_direction_100m,
        }
        location_df = pd.DataFrame(hourly_data)
        all_data.append(location_df)

    # Combine all locations into a single DataFrame
    combined_data = pd.concat(all_data, ignore_index=True)
    return combined_data

# coordinates = [
#     (39.7571, -74.9196),
#     (40.7875, -75.0266),
#     (40.2914, -74.7322),
#     (39.5663, -75.0534),
#     (41.0164, -74.1701),
# ]
# start_date = "2025-08-31"
# end_date = "2025-08-31"

# weather_data = fetch_weather_data(coordinates, start_date, end_date)
# print(weather_data)
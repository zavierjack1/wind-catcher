import sys
import pandas as pd
from pathlib import Path
from openMeteo import fetch_weather_data
from get_elevation import fetch_elevation
import numpy as np
from pyproj import Transformer

def round_coordinates(df, decimal_places=5):
    df['latitude'] = df['latitude'].round(decimal_places)
    df['longitude'] = df['longitude'].round(decimal_places)
    return df


def add_seasonality(df):
    """
    Add cyclical time features (sin, cos) for seasonality.
    - datetime_col: column with datetime values
    - period: number of days in full cycle (365 for annual, 24 for daily)
    - prefix: name prefix (e.g. "day", "hour")
    """
    # Convert to day of year (1–365)
    day_of_year = df['date'].dt.dayofyear
    
    df["day_sin"] = np.sin(2 * np.pi * day_of_year / 365)
    df["day_cos"] = np.cos(2 * np.pi * day_of_year / 365)
    
    return df

def encode_wind(df):
    """
    Encode wind direction (degrees) and speed into u,v vector components.
    0° = North, 90° = East, 180° = South, 270° = West
    """
    radians = np.deg2rad(df["wind_direction_100m"])
    
    df["wind_u"] = df["wind_speed_100m"] * np.sin(radians)  # east-west (x axis)
    df["wind_v"] = df["wind_speed_100m"] * np.cos(radians)  # north-south (y axis)
    
    return df


from pyproj import Transformer

def convert_to_utm(df):
    """
    Convert latitude and longitude to UTM coordinates using vectorized operations.

    Args:
        df (pd.DataFrame): DataFrame containing latitude and longitude columns.

    Returns:
        pd.DataFrame: DataFrame with added 'utm_easting' and 'utm_northing' columns.
    """
    # Create a transformer for WGS84 to UTM (auto-detects UTM zone based on longitude)
    transformer = Transformer.from_crs("EPSG:4326", "EPSG:32633", always_xy=True)  # Replace 32633 with your UTM zone

    # Perform vectorized transformation
    utm_coords = transformer.transform(df['longitude'].values, df['latitude'].values)
    df['utm_easting'], df['utm_northing'] = utm_coords

    return df

def save_to_csv(data, filename):
    data.to_csv(filename, index=False)  # Prevents row numbers from being saved

def load_data(filename):
    return pd.read_csv(Path(filename))


def get_daily_data(weather_data):
    daily_data = weather_data.groupby(
        [
            pd.to_datetime(weather_data['date']).dt.date, 
            'latitude', 
            'longitude', 
            # 'elevation',
            'day_sin',
            'day_cos'
        ]
        ).agg(
            {
                'wind_u': 'mean',
                'wind_v': 'mean',
                'wind_speed_100m': 'mean',
            }
        ).reset_index()
    return daily_data

def get_weather_data(points, start_dt, end_dt, data_file_prefix, refresh):
    """
    Check if the refresh flag is passed. If so, refetch the data; otherwise, load from the saved file.

    Args:
        data_file (str): Path to the saved data file.
        refresh_flag (str): The flag to trigger data refresh (default: "--refresh").

    Returns:
        pd.DataFrame: The weather data.
    """
    data_file = data_file_prefix+'.csv'
    daily_file = data_file_prefix+'_daily.csv'
    if refresh:
        print("Refresh flag detected. Refetching data...")
        weather_data = round_coordinates(fetch_weather_data(points,start_dt, end_dt))
        
        # Map elevation data to the coordinates returned by Open-Meteo
        # unique_coords = weather_data[['latitude', 'longitude']].drop_duplicates()
        # elevation_df = round_coordinates(pd.DataFrame(fetch_elevation(list(unique_coords.itertuples(index=False, name=None)))))
        # weather_data = weather_data.merge(
        #     elevation_df, on=["latitude", "longitude"], how="left"
        # )

        # Add seasonality and encode wind features
        add_seasonality(weather_data)
        encode_wind(weather_data)
        convert_to_utm(weather_data)
        weather_data = weather_data.drop(columns=["wind_direction_100m"])
        daily_data = get_daily_data(weather_data)

        # Save the updated data to a file
        save_to_csv(weather_data, data_file)
        save_to_csv(daily_data, daily_file)
    else:
        print("No refresh flag detected. Loading data from file...")
        # Load the data from the saved file
        weather_data = load_data(data_file)
        daily_data = load_data(daily_file)
        
    return [weather_data, daily_data]

def convert_file_to_utm(data_file):
    df = pd.read_csv(data_file)
    df = convert_to_utm(df)
    save_to_csv(df, data_file)
    print(f"Converted {data_file} to UTM coordinates and saved.")
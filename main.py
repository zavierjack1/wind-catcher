from pathlib import Path
import sys
import matplotlib.pyplot as plt
import pandas as pd
from gen_coordinates import sample_points_in_state

from get_weather_data import get_weather_data
import numpy as np
import pandas as pd
import numpy as np

from graphs import plot_points, plot_windspeed_by_day

refreshFlag = "--refresh" in sys.argv

[weather_data, daily_data] = get_weather_data(
    sample_points_in_state('new jersey', 100), 
    "2020-01-01", 
    "2024-12-31", 
    'nj_weather_data', 
    refreshFlag
    )

#plot_wind_vectors(daily_data)
#histogram_weather_data(weather_data, ["temperature_2m", "wind_speed_100m", "elevation"])
#plot_points(daily_data)
# #plot_windspeed_by_day(daily_data)

import pandas as pd
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler

# Get unique stations
points = daily_data[['utm_easting', 'utm_northing']].drop_duplicates()

# Split stations into train and test sets
train_points, test_points = train_test_split(points, test_size=0.2, random_state=42)

# Map back to rows
train_df = daily_data.merge(train_points, on=['utm_easting', 'utm_northing'])
test_df = daily_data.merge(test_points, on=['utm_easting', 'utm_northing'])

# Separate features and target
X_train = train_df[['utm_easting', 'utm_northing', 'day_sin', 'day_cos']]
y_train = train_df[['wind_speed_100m']]

X_test = test_df[['utm_easting', 'utm_northing', 'day_sin', 'day_cos']]
y_test = test_df[['wind_speed_100m']]
# Normalize features
scaler = StandardScaler()
X_train = scaler.fit_transform(X_train)
X_test = scaler.transform(X_test)

# # from sklearn.preprocessing import PolynomialFeatures
# poly = PolynomialFeatures(degree=4, include_bias=False)
# X_train = poly.fit_transform(X_train)
# X_test = poly.transform(X_test)

print("done scaling")

from sklearn.linear_model import LinearRegression
model = LinearRegression()
model.fit(X_train, y_train)
y_pred = model.predict(X_test)

print("done predicting")

from sklearn.metrics import mean_squared_error
import numpy as np
mse = mean_squared_error(y_test, y_pred)
rmse = np.sqrt(mse)
print("RMSE:", rmse)








# TODO
# Recommended starting setup

# Normalize / scale features:

# Feature	Suggested scaling
# Latitude	0–1 relative to NJ bounding box
# Longitude	0–1 relative to NJ bounding box
# Elevation	StandardScaler (mean 0, std 1)
# Wind_u	StandardScaler (optional)
# Wind_v	StandardScaler (optional)
# day_sin/day_cos	Already in [-1,1], no scaling needed

# Use linear regression

# Input: [lat_scaled, lon_scaled, elevation_scaled, day_sin, day_cos]

# Output: [wind_u, wind_v]

# Evaluate carefully

# Compute RMSE on wind speed: sqrt(wind_u^2 + wind_v^2)

# Compare predicted vectors vs true vectors in both magnitude and direction.
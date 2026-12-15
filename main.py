import sys

import numpy as np
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_squared_error
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler

from gen_coordinates import sample_points_in_state
from get_weather_data import get_weather_data

refreshFlag = "--refresh" in sys.argv

_, daily_data = get_weather_data(
    sample_points_in_state('new jersey', 100), 
    "2020-01-01", 
    "2024-12-31", 
    'nj_weather_data', 
    refreshFlag
    )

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

print("done scaling")

model = LinearRegression()
model.fit(X_train, y_train)
y_pred = model.predict(X_test)

print("done predicting")

mse = mean_squared_error(y_test, y_pred)
rmse = np.sqrt(mse)
print("RMSE:", rmse)

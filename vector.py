import sys
import numpy as np
import pandas as pd
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_squared_error

from gen_coordinates import sample_points_in_state
from get_weather_data import get_weather_data

refreshFlag = "--refresh" in sys.argv

[weather_data, daily_data] = get_weather_data(
    sample_points_in_state('new jersey', 100), 
    "2020-01-01", 
    "2024-12-31", 
    'nj_weather_data', 
    refreshFlag
    )

daily_data = daily_data[daily_data['date'] == '2020-01-01']

# ------------------------
# 1. Train/test split by coordinates (so we test on unseen stations)
# ------------------------
points = daily_data[['utm_easting', 'utm_northing']].drop_duplicates()
train_points, test_points = train_test_split(points, test_size=0.2, random_state=42)

train_df = daily_data.merge(train_points, on=['utm_easting', 'utm_northing'])
test_df  = daily_data.merge(test_points,  on=['utm_easting', 'utm_northing'])

# ------------------------
# 2. Features and vector targets
# ------------------------
X_train = train_df[['utm_easting', 'utm_northing', 'day_sin', 'day_cos']]
y_train = train_df[['wind_u', 'wind_v']]

X_test = test_df[['utm_easting', 'utm_northing', 'day_sin', 'day_cos']]
y_test = test_df[['wind_u', 'wind_v']]

# ------------------------
# 3. Scale features (not targets)
# ------------------------
scaler = StandardScaler()
X_train = scaler.fit_transform(X_train)
X_test  = scaler.transform(X_test)

# ------------------------
# 4. Train linear regression on vector outputs
# ------------------------
model = LinearRegression()
model.fit(X_train, y_train)
y_pred = model.predict(X_test)

# ------------------------
# 5. Evaluation
# ------------------------
# RMSE in vector space (distance between predicted and true vectors)
vector_rmse = np.sqrt(np.mean(np.sum((y_pred - y_test.values)**2, axis=1)))

# Recover speeds and directions
pred_speed = np.linalg.norm(y_pred, axis=1)
true_speed = np.linalg.norm(y_test.values, axis=1)
speed_rmse = np.sqrt(mean_squared_error(true_speed, pred_speed))

pred_dir = np.arctan2(y_pred[:,1], y_pred[:,0])
true_dir = np.arctan2(y_test.values[:,1], y_test.values[:,0])
dir_error = np.degrees(np.mean(np.abs(np.arctan2(np.sin(pred_dir - true_dir),
                                                 np.cos(pred_dir - true_dir)))))

print(f"Vector RMSE: {vector_rmse:.2f} m/s")
print(f"Speed RMSE: {speed_rmse:.2f} m/s")
print(f"Mean Direction Error: {dir_error:.2f}°")

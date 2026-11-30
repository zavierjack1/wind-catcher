import sys
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import mean_squared_error
from gen_coordinates import sample_points_in_state
from get_weather_data import get_weather_data
import xgboost as xgb

refreshFlag = "--refresh" in sys.argv

[weather_data, daily_data] = get_weather_data(
    sample_points_in_state('new jersey', 100), 
    "2020-01-01", 
    "2024-12-31", 
    'nj_weather_data', 
    refreshFlag
    )

# ------------------------
# Prepare data
# ------------------------
features = ['utm_easting', 'utm_northing', 'day_sin', 'day_cos', 'elevation']
target_u = 'wind_u'
target_v = 'wind_v'

X = daily_data[features]
y_u = daily_data[target_u]
y_v = daily_data[target_v]

# Train/test split by station (so test points are spatially unseen)
points = daily_data[['utm_easting', 'utm_northing']].drop_duplicates()
train_pts, test_pts = train_test_split(points, test_size=0.2, random_state=42)
train_df = daily_data.merge(train_pts, on=['utm_easting','utm_northing'])
test_df  = daily_data.merge(test_pts,  on=['utm_easting','utm_northing'])

X_train = train_df[features]
X_test  = test_df[features]
y_u_train, y_u_test = train_df[target_u], test_df[target_u]
y_v_train, y_v_test = train_df[target_v], test_df[target_v]
true_speed = np.sqrt(test_df['wind_u']**2 + test_df['wind_v']**2)
true_dir   = np.arctan2(test_df['wind_v'], test_df['wind_u'])

# ------------------------
# Train XGBoost models
# ------------------------
params = {
    "n_estimators": 500,
    "learning_rate": 0.05,
    "max_depth": 6,
    "subsample": 0.8,
    "colsample_bytree": 0.8,
    "random_state": 42
}

model_u = xgb.XGBRegressor(**params)
model_v = xgb.XGBRegressor(**params)

model_u.fit(X_train, y_u_train)
model_v.fit(X_train, y_v_train)

# ------------------------
# Evaluate
# ------------------------
y_u_pred = model_u.predict(X_test)
y_v_pred = model_v.predict(X_test)

pred_speed = np.sqrt(y_u_pred**2 + y_v_pred**2)
pred_dir   = np.arctan2(y_v_pred, y_u_pred)

rmse_speed = np.sqrt(mean_squared_error(true_speed, pred_speed))
mean_dir_err = np.mean(np.abs(np.rad2deg(pred_dir - true_dir)))

print(f"XGBoost -> Speed RMSE: {rmse_speed:.2f} m/s, Mean Dir Error: {mean_dir_err:.2f}°")

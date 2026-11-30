import sys
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
from sklearn.neighbors import KNeighborsRegressor
from sklearn.gaussian_process import GaussianProcessRegressor
from sklearn.gaussian_process.kernels import RBF, WhiteKernel
from sklearn.metrics import mean_squared_error

from gen_coordinates import sample_points_in_state
from get_weather_data import get_weather_data

refreshFlag = "--refresh" in sys.argv

# ----------------------
# Load your dataset
# ----------------------
[weather_data, daily_data] = get_weather_data(
    sample_points_in_state('new jersey', 100), 
    "2020-01-01", 
    "2024-12-31", 
    'nj_weather_data', 
    refreshFlag
    )

# We'll use UTM coords + seasonal encodings as input
features = ["utm_easting", "utm_northing", "day_sin", "day_cos"]
target_u = "wind_u"
target_v = "wind_v"

# Train/test split by station coordinates
points = daily_data[["utm_easting", "utm_northing"]].drop_duplicates()
train_points, test_points = train_test_split(points, test_size=0.2, random_state=42)

train_df = daily_data.merge(train_points, on=["utm_easting", "utm_northing"])
test_df  = daily_data.merge(test_points,  on=["utm_easting", "utm_northing"])

X_train = train_df[features]
y_train_u = train_df[target_u]
y_train_v = train_df[target_v]

X_test = test_df[features]
y_test_u = test_df[target_u]
y_test_v = test_df[target_v]

# Standardize features
scaler = StandardScaler()
X_train = scaler.fit_transform(X_train)
X_test = scaler.transform(X_test)

# ----------------------
# KNN Regressor
# ----------------------
knn_u = KNeighborsRegressor(n_neighbors=5, weights="distance")
knn_v = KNeighborsRegressor(n_neighbors=5, weights="distance")
knn_u.fit(X_train, y_train_u)
knn_v.fit(X_train, y_train_v)

y_pred_knn_u = knn_u.predict(X_test)
y_pred_knn_v = knn_v.predict(X_test)

# ----------------------
# Gaussian Process Regressor
# ----------------------
# Kernel = spatial RBF + noise term
kernel = 1.0 * RBF(length_scale=1.0) + WhiteKernel(noise_level=1)

gpr_u = GaussianProcessRegressor(kernel=kernel, alpha=1e-2, normalize_y=True)
gpr_v = GaussianProcessRegressor(kernel=kernel, alpha=1e-2, normalize_y=True)

# Downsample training for speed (GPR is O(n^3))
sample_idx = np.random.choice(len(X_train), size=3000, replace=False)
gpr_u.fit(X_train[sample_idx], y_train_u.iloc[sample_idx])
gpr_v.fit(X_train[sample_idx], y_train_v.iloc[sample_idx])

y_pred_gpr_u = gpr_u.predict(X_test)
y_pred_gpr_v = gpr_v.predict(X_test)

# ----------------------
# Evaluate (convert back to speed + direction)
# ----------------------
def evaluate(y_true_u, y_true_v, y_pred_u, y_pred_v, label):
    true_speed = np.sqrt(y_true_u**2 + y_true_v**2)
    pred_speed = np.sqrt(y_pred_u**2 + y_pred_v**2)
    mse = mean_squared_error(true_speed, pred_speed)
    rmse = np.sqrt(mse)

    true_dir = np.degrees(np.arctan2(y_true_u, y_true_v)) % 360
    pred_dir = np.degrees(np.arctan2(y_pred_u, y_pred_v)) % 360
    dir_error = np.abs(true_dir - pred_dir)
    dir_error = np.where(dir_error > 180, 360 - dir_error, dir_error)
    mean_dir_err = np.mean(dir_error)

    print(f"{label} -> Speed RMSE: {rmse:.2f} m/s, Mean Dir Error: {mean_dir_err:.2f}°")

evaluate(y_test_u, y_test_v, y_pred_knn_u, y_pred_knn_v, "KNN Regression")
evaluate(y_test_u, y_test_v, y_pred_gpr_u, y_pred_gpr_v, "Gaussian Process Regression")

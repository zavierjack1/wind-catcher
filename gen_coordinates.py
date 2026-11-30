import geopandas as gpd
import numpy as np
from shapely.geometry import Point
import matplotlib.pyplot as plt

def sample_points_in_state(state, n=100, grid_scale=4):
    """
    Return n roughly-evenly-distributed (lat, lon) points inside New Jersey.
    - grid_scale controls grid density: larger -> more candidate points -> more even sampling.
    """
    # --- 1) load a US states GeoJSON (PublicaMundi is lightweight and online)
    url = "https://raw.githubusercontent.com/PublicaMundi/MappingAPI/master/data/geojson/us-states.json"
    states = gpd.read_file(url)
    
    # --- 2) select New Jersey polygon
    nj_row = states[states['name'].str.lower() == state.lower()]
    if nj_row.empty:
        raise RuntimeError("Couldn't find New Jersey in the states GeoJSON.")
    nj_poly = nj_row.geometry.iloc[0]  # shapely Polygon / MultiPolygon
    
    # --- 3) bounding box for NJ (minx, miny, maxx, maxy) -> (lon_min, lat_min, lon_max, lat_max)
    minx, miny, maxx, maxy = nj_poly.bounds
    
    # --- 4) create a grid of candidate points across bbox
    # grid_size chosen to create more candidates than n; adjust grid_scale to tune
    grid_size = int(np.sqrt(n) * grid_scale)
    xs = np.linspace(minx, maxx, grid_size)
    ys = np.linspace(miny, maxy, grid_size)
    pts = [Point(x, y) for x in xs for y in ys]  # Point(lon, lat) internally
    
    # turn into GeoDataFrame and filter to those inside NJ polygon
    gdf_pts = gpd.GeoDataFrame(geometry=pts, crs="EPSG:4326")
    inside_mask = gdf_pts.within(nj_poly)
    inside_pts = gdf_pts[inside_mask]
    
    # --- 5) if we have enough candidate points, sample n of them
    if len(inside_pts) >= n:
        sampled = inside_pts.sample(n)
        # return as list of (lat, lon) tuples
        return [(pt.y, pt.x) for pt in sampled.geometry]
    
    # --- 6) fallback: random-sample points in bbox until we have n points inside NJ
    chosen = []
    attempts = 0
    max_attempts = n * 50
    while len(chosen) < n and attempts < max_attempts:
        attempts += 1
        lon = np.random.uniform(minx, maxx)
        lat = np.random.uniform(miny, maxy)
        p = Point(lon, lat)
        if p.within(nj_poly):
            chosen.append((lat, lon))
    if len(chosen) < n:
        raise RuntimeError(f"Could only find {len(chosen)} points inside NJ after {attempts} tries.")
    return chosen




# points = sample_points_in_state('new jersey', 100)
# print(points[:5])

# # Extract latitude and longitude from the points
# lats, lons = zip(*points)

# # Create a scatter plot
# plt.figure(figsize=(8, 6))
# plt.scatter(lons, lats, c='blue', marker='o', label='Sampled Points')
# plt.title('Sampled Points in New Jersey')
# plt.xlabel('Longitude')
# plt.ylabel('Latitude')
# plt.grid(True)
# plt.legend()
# plt.axis('equal')  # This ensures the aspect ratio is 1:1

# plt.show()
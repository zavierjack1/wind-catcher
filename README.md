# Wind Catcher

Wind Catcher estimates wind and turbine generation at unsampled locations. The New Jersey demo ships with five years of wind data and five recommended sites, so you can see the same results as soon as you open it. Change the geographic model inputs in **Model predictions** to update the recommended sites.

![Northeast wind map with recommended turbine sites and revenue estimates for New York, New Jersey, and Connecticut](screenshots/regional.png)

## Quick start with Docker

Start Docker with Docker Compose installed, then run these commands in a terminal.

```sh
git clone https://github.com/zavierjack1/wind-catcher.git
cd wind-catcher
docker compose up --build
```

Open [Wind Catcher](http://localhost:8080) and click inside a state to compare the geographic model’s prediction with the nearby-wind estimate for that location. Press Ctrl+C in the terminal to stop the app.

Compose starts the React frontend served by Nginx and the Python prediction API. Nginx forwards API requests on the same port. See the [FastAPI documentation](http://localhost:8080/api/docs) for request examples.

## Offline demo

Open `docs/index.html` directly in a browser to explore the maps, recommended sites, and nearby-wind estimates without starting a server. **Geographic predictions for custom pins require the API** and are unavailable when you open the file directly.

## Explore the atlas

With an internet connection, the homepage fetches current 100 m wind from Open-Meteo every 15 minutes and estimates session revenue for the displayed turbines at $50/MWh.

Choose **Explore model** on the **New York** card to explore 728 sites with complete 2024 Open-Meteo data and an average nearest-site distance of 10.99 km. The atlas starts with New York’s highest-ranked model inputs and shows how New Jersey’s model performed on the same year. The annual view includes labeled synthetic generation for 2020–2023, anchored to 2024. New York’s model fits the five-year mean annual generation and is evaluated against real 2024 wind-derived generation at held-out locations. The daily view and custom wind pins use real 2024 data. **Download model data** exports the real 2024 wind archive. Select **Connecticut** for its 102-site atlas and state-specific model. The map shows the average distance from each sample to its nearest other site. Use the map controls to zoom in or out and drag to pan when zoomed.

![New York atlas showing model inputs, sampled locations, and estimated generation for the top recommended site](screenshots/new-york.png)

## Develop the React atlas

Use Node.js 22.12+ with npm. The React source is in `src/`. The production build writes the browser bundle to `docs/atlas.js` so the demo still opens directly from disk after a clone.

```sh
npm ci
npm run dev
npm run build
```

The dev server prints its local URL. Run the build after editing the React source to update the checked-in offline demo.

To run the prediction API during development, use a second terminal:

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r prediction-requirements.txt
python -m uvicorn prediction_api:app --port 8000
```

Vite forwards prediction requests to port 8000. The bundled atlas and nearby-wind pins also work when opened directly from disk. The geographic API uses bundled land-cover and terrain rasters and the fitted models in `prediction_data/`. After regenerating the state atlas data, run `python3 export_prediction_models.py` to refresh the API’s coefficients.

## Try your own data

Use the atlas’s model data download as a CSV template. Open `docs/custom-data.html` directly to load your CSV and calculate recommendations. The browser reads the file locally.

Use one row per site per UTC day. Provide at least four distinct coordinates that enclose an area, with the same dates at every site for one or more complete calendar years. Use daily mean winds in meters per second at 100 m above ground. Use simple comma-separated fields. The elevation column in the template is optional.

```csv
date_utc,site_id,latitude,longitude,wind_height_m,daily_mean_wind_speed_m_s
2024-01-01,site-a,39.33216,-74.60690,100,7.2
```

The custom-data tool searches between your sites and returns up to five candidate coordinates ranked by estimated annual generation. The New Jersey map and its bundled archive are available separately from **Back to atlas**.

### Test the CSV upload

```sh
npx playwright install chromium --only-shell
npm run test:e2e
```

The tests open the standalone CSV tool, upload a complete year of wind data, and check the resulting recommendations. They also verify that an incomplete year shows a validation message.

## How it works

Custom pins use distance-weighted k-nearest neighbors to estimate wind from the four closest sites. The five stars use linear regression with the selected geographic inputs. An example turbine power curve converts that wind to estimated generation. In the New Jersey holdout test, four neighbors cut annual generation error from **326 to 278 MWh** compared with using the nearest site alone.

See the [methodology](docs/methodology.html) for the data sources, assumptions, and validation. To rerun the main benchmarks from the repo root, use the built-in libraries in Node.js and Python 3.9+.

```sh
node pin_benchmark.js
python3 energy_benchmark.py
node recommend_sites.js
```

## TODO

- Check where the Connecticut model’s top three picks rank against wind-derived annual generation in the southwest holdout. If they consistently miss the strongest sites, test upwind water exposure alongside shore distance and compare results across all four geographic holdouts.

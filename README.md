# Wind Catcher

An interactive atlas of daily wind and annual wind-energy potential in New Jersey. Explore 84 locations from January 2020 through December 2024.

- **Wind map** · Compare daily average wind speeds at 100 m above ground.
- **Energy potential** · Compare sites by their annual scores and plot estimated electricity generation against ground elevation or Atlantic shore distance for the selected year.
- **Recommended sites** · Gold stars mark five unsampled sites with high predicted annual turbine generation over 2020–2024. Select a star to inspect the prediction and the four nearby locations that informed it.
- **Predict a new location** · In Model predictions, click inside New Jersey or enter coordinates to place a pin and estimate wind and turbine output using the four closest sample locations.
- **Turbine estimates** · Hover over or select a spot to see average wind, estimated generation, and gross revenue for one example turbine.
- **Location details** · See the selected spot's wind speed, coordinates, and elevation.
- **Year chart** · See where the selected day falls in the year's readings, with the annual average and peak day.

## What it helps you decide

Wind Catcher is a first-pass site screening tool. Save a dot or a custom pin as a comparison site, then select a second location. The atlas shows the difference in annual generation and gross revenue with both sites evaluated under the same assumptions. This helps prioritize locations for a closer look before investing time in site-specific wind measurements or a detailed feasibility study. Start with the five gold-star sites in **Model predictions**. The model estimates wind, generation, and gross revenue at each starred site using nearby archive locations and the selected turbine scenario.

## Run it locally

Open [`docs/index.html`](docs/index.html) in your browser. In Finder, open the project folder, then `docs`, and double-click `index.html`. From the project folder in macOS Terminal, you can also run:

```sh
open docs/index.html
```

The demo works offline. It bundles the weather data and requires only a browser. If you download the project as a ZIP, unzip the entire folder first so the HTML, styling, JavaScript, and data stay together.

## Ground elevation

Sampled spots show the elevation stored in the wind archive. Custom pins use bundled [USGS 3DEP bare-earth terrain data](https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer), sampled on a 0.01° WGS84 grid (roughly 1 km) and rounded to meters. Treat a pin’s elevation as approximate. It appears in the site panel and side-by-side comparison. Pin wind predictions still use distance-weighted wind observations. The wind archive uses speeds at 100 m above ground.

## Turbine estimates

The atlas applies an illustrative 3 MW turbine power curve to each daily mean wind speed at 100 m. The example starts generating at 3 m/s, reaches rated power at 12 m/s, and shuts down at 25 m/s. Daily power estimates are multiplied by 24 hours and aggregated by year. Gross revenue uses an assumed sale price of $50/MWh before costs and losses. The prediction view shows the average annual turbine estimates from the historical archive alongside the separate ML ranking. Daily mean winds smooth out hourly changes, so these estimates are approximate.

For a new pin, the atlas estimates each day’s wind speed using the four nearest sample locations, weighted by inverse squared distance. It applies the same turbine curve and averages the annual generation estimates across the archive. The highlighted dots identify the four contributing locations. Change turbine capacity or sale price in the atlas to explore other scenarios. Changing capacity scales the same example power curve, and changing price only affects revenue.

### How the app recommends new sites

Run `node recommend_sites.js` to score a roughly 3 km grid within the bundled New Jersey boundary. The search excludes points less than 3 km from an archive location and ranks the remaining candidates by predicted average annual generation, using the same four-neighbor model as custom pins. The shortlist keeps the five highest candidates subject to at least 12 km between recommendations. This screens wind potential and does not assess parcel conditions, zoning, grid access, or construction feasibility.

### How well does the pin estimate work?

The pin benchmark hides one location at a time and compares both approaches with the five-year average computed from that location’s archived wind. Generation errors use the default 3 MW scenario.

| Method | Average wind MAE | Annual generation MAE |
| --- | ---: | ---: |
| Closest location only | 0.17 m/s | 326 MWh/year |
| Four distance-weighted locations | **0.14 m/s** | **278 MWh/year** |

This measures agreement with the archive and the example turbine calculation. It does not validate a new site against measurements from a real turbine. Run `node pin_benchmark.js` to reproduce the results.

## Wind-energy potential benchmark

Can a model rank sites in a part of New Jersey it has never seen? Wind Catcher scores a site by cubing each daily mean wind speed at 100 m and averaging those cubes over the year. The score is a relative proxy derived from archived weather. Estimating turbine generation in kWh would require hourly wind and a turbine power curve.

The benchmark divides the 84 locations into four geographic regions at the median latitude and longitude. For each of the five years it fits a separate model on three regions and predicts scores in the fourth, rotating through all four. The baseline weights that year's known site scores by inverse squared distance. Linear regression uses latitude, longitude, and elevation.

| Method | Mean Spearman rank correlation | Mean absolute score error |
| --- | ---: | ---: |
| Distance-weighted interpolation | 0.417 | 31.4 |
| Linear regression | **0.780** | **29.7** |

Rank correlation is averaged over 20 region-year tests. Score error is averaged across all 420 held-out site-years. Linear regression ranked the sites more accurately and modestly reduced score error. Choose **Model predictions** in the atlas to compare sites by long-term potential. The map averages each site’s five annual held-out estimates and compares the resulting rank with the rank based on its five annual archive scores.

Reproduce the benchmark using the bundled data and Python 3.9 or newer.

```sh
python3 energy_benchmark.py
```

Run `python3 energy_benchmark.py --export` to regenerate the atlas predictions.

### Does distance to the Atlantic improve site screening?

The atlas measures approximate straight-line distance to the outer Atlantic shoreline between Cape May and Sandy Hook, using the bundled Census boundary. The distance appears for sampled spots and custom pins. In **Annual energy potential**, switch the scatter plot to **Atlantic shore distance**.

The same geographic folds were used to predict estimated annual generation from geography alone. The target is annual MWh calculated from daily wind at 100 m for the example 3 MW turbine.

| Geographic inputs | Mean Spearman rank correlation | Mean absolute error (MWh/year) |
| --- | ---: | ---: |
| Atlantic shore distance alone | 0.689 | 484.2 |
| Coordinates and elevation | 0.782 | **424.3** |
| Coordinates, elevation, and shore distance | **0.788** | 438.3 |

Shore distance slightly improved ranking and increased generation error. The atlas keeps the existing model for its default rankings. Run `python3 energy_benchmark.py` to reproduce both geographic benchmarks.

## Push your first version to GitHub

### 1. Open the project folder in Terminal

On the Mac where this project was built, run the commands below. On another machine, replace the path with your copy's location. The last command should print `docs/index.html`.

```sh
cd ~/Documents/wind_catcher
git --version
ls docs/index.html
```

If macOS prompts you to install the Command Line Tools for Git, finish the installation and rerun `git --version`.

### 2. Create an empty repository on GitHub

Sign in to [GitHub's new repository page](https://github.com/new), name the repository `wind-catcher`, and choose its visibility. Choose **Public** if you want a shareable demo using GitHub Free. Leave the **README**, **.gitignore**, and **license** options unset. Click **Create repository** and keep the Quick Setup page open.

### 3. Make the first commit

Run these in the same Terminal window. The staging command picks the demo and wind-related source files. Check the file list before committing. You should see `docs/index.html` and `docs/weather.js` in the list.

```sh
git init -b main
git add .gitignore README.md docs/ energy_benchmark.py .python-version requirements.txt convertToUtm.py gboost.py gen_coordinates.py get_elevation.py get_weather_data.py graphs.py knn.py linear-power-generation.py main.py meteo-stat.py openMeteo.py vector.py
git status --short
git commit -m "Add Wind Catcher atlas"
```

If Git reports **Author identity unknown**, set the name and email you want on your commits and retry the commit. Replace both example values first. You can use the no-reply address from [GitHub email settings](https://github.com/settings/emails).

```sh
git config user.name "Your Name"
git config user.email "your-email@example.com"
git commit -m "Add Wind Catcher atlas"
```

### 4. Connect the repository and push

Copy the **HTTPS** URL from Quick Setup. Replace the example URL with the one you copied, then run:

```sh
git remote add origin https://github.com/YOUR-USERNAME/wind-catcher.git
git remote -v
git push -u origin main
```

If the push needs authentication, complete the browser sign-in if offered. If Git asks for an HTTPS password, use a GitHub personal access token with write access to the repository. [GitHub authentication help](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/about-authentication-to-github)

Refresh the repository page. You should see the files and this README. [GitHub's guide to pushing local code](https://docs.github.com/en/migrations/importing-source-code/using-the-command-line-to-import-source-code/adding-locally-hosted-code-to-github)

## Put the demo online with GitHub Pages

1. In the GitHub repository, open **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Choose **main** and **/docs**, then click **Save**.
4. Once deployment finishes, return to **Settings → Pages** and open **Visit site**. On the default domain, the address follows the pattern `https://YOUR-USERNAME.github.io/wind-catcher/`.

The **Actions** tab shows the deployment status. [GitHub Pages publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Data and project status

The data comes from the [Open-Meteo Historical Weather API](https://open-meteo.com/en/docs/historical-weather-api). The atlas shows historical daily averages in UTC. The bundle converts the source wind speeds from km/h to m/s.

The browser demo is the runnable part of the project. The Python scripts at the project root are research experiments, and some expect local data files. The large CSVs, request cache, and Python environment stay local. If you already have the original `nj_weather_data_daily.csv` in the project root, run `python3 docs/export_data.py` to regenerate `docs/weather.js`.

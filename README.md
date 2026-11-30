# Wind Catcher

A small interactive atlas of historical winds in New Jersey. Pick one of 84 sample locations and scrub through five years of daily wind speeds, from January 2020 through December 2024.

- **Wind map** · Compare daily average wind speeds at 100 m above ground.
- **Location details** · See the selected spot's wind speed, coordinates, and elevation.
- **Year chart** · See where the selected day falls in the year's readings, with the annual average and peak day.

## Run it locally

Open [`docs/index.html`](docs/index.html) in your browser. In Finder, open the project folder, then `docs`, and double-click `index.html`. From the project folder in macOS Terminal, you can also run:

```sh
open docs/index.html
```

The demo works offline. It bundles the weather data and requires only a browser. If you download the project as a ZIP, unzip the entire folder first so the HTML, styling, JavaScript, and data stay together.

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
git add .gitignore README.md docs/ .python-version requirements.txt convertToUtm.py gboost.py gen_coordinates.py get_elevation.py get_weather_data.py graphs.py knn.py linear-power-generation.py main.py meteo-stat.py openMeteo.py vector.py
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

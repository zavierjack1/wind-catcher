"""Serve geographic wind-energy predictions from offline fitted models."""

import json
from collections import Counter
from contextlib import asynccontextmanager
from functools import lru_cache
from statistics import mean
from typing import Literal

from fastapi import FastAPI, HTTPException, Query

from energy_benchmark import atlantic_shore, distance_to_shore, geographic_features, select_geographic_features
from export_prediction_models import DATA
from prepare_new_york import regional_shore_distance
from prepare_site_geography import DOCS, read_bundle, read_land_cover, read_terrain, read_terrain_tiff, summarize_sites
from recommend_geographic_sites import inside_ring

@lru_cache(maxsize=1)
def fitted_models():
    return json.loads((DATA / "models.json").read_text(encoding="utf-8"))


@lru_cache(maxsize=3)
def state_data(state):
    cover = read_land_cover(DATA / f"{state}-land-cover.tiff.gz")
    if state == "nj":
        source = (DOCS / "new-jersey.js").read_text(encoding="utf-8")
        boundary = json.JSONDecoder().raw_decode(source.split("=", 1)[1].lstrip())[0]
        dates = read_bundle("weather.js")["dates"]
        shore = atlantic_shore()
        terrain = read_terrain()
        distance = distance_to_shore
    else:
        bundle = read_bundle({"ny": "new-york-atlas.js", "ct": "connecticut-atlas.js"}[state])
        boundary, shore, dates = bundle["boundary"], bundle["shorelines"], bundle["archive"]["dates"]
        terrain = read_terrain_tiff(DATA / f"{state}-terrain.tiff.gz")
        distance = regional_shore_distance
    # Match the maximum generation used by each state's recommendation builder.
    maximum_hours = 24 * mean(Counter(date[:4] for date in dates).values()) if state == "nj" else 8784
    return boundary, shore, distance, terrain, cover, maximum_hours


@asynccontextmanager
async def lifespan(app):
    models = fitted_models()
    for state in ("nj", "ny", "ct"):
        state_data(state)
        if len(models[state]) != 63:
            raise ValueError(f"Missing fitted models for {state}")
    yield


app = FastAPI(title="Wind Catcher prediction API", docs_url="/api/docs", openapi_url="/api/openapi.json",
              redoc_url=None, lifespan=lifespan)


@app.get("/api/predict")
def predict(state: Literal["nj", "ny", "ct"], lat: float = Query(..., ge=-90, le=90),
            lon: float = Query(..., ge=-180, le=180), mask: int = Query(..., ge=1, le=63)):
    boundary, shore, distance, terrain, cover, maximum_hours = state_data(state)
    if not sum(inside_ring(lat, lon, ring) for ring in boundary) % 2:
        raise HTTPException(422, "Choose a location inside the selected state.")
    try:
        geography = summarize_sites([(lat, lon)], cover, terrain)
    except ValueError:
        raise HTTPException(422, "Terrain or land cover is unavailable at this location.") from None
    elevation = geography[0]["terrain_elevation"]
    features = geographic_features([(lat, lon, elevation)], geography, shore, distance)
    values, = select_geographic_features(features, mask)
    model = fitted_models()[state][str(mask)]
    generation = model["offset"] + sum(coefficient * (value - center) for coefficient, value, center
                                       in zip(model["coefficients"], values, model["center"]))
    return {"fullLoadHours": min(maximum_hours, max(0, generation / 3))}

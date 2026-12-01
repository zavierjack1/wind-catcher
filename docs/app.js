"use strict";

const { locations, dates, speeds } = window.windArchive;
const element = id => document.getElementById(id);
const timeline = element("timeline");
const dateInput = element("date");
const locationInput = element("location");
const mapView = element("map-view");
const energyYear = element("energy-year");
const chart = element("chart");
const context = chart.getContext("2d");
const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });
const formatDate = date => dateFormat.format(new Date(date));
const coordinates = ([lat, lon]) => `${lat.toFixed(3)}° N, ${Math.abs(lon).toFixed(3)}° W`;
const firstDate = dates[0];
const lastDate = dates.at(-1);
const boundary = window.newJerseyBoundary;
const atlanticShore = boundary[0].slice(...window.atlanticShoreRange);
const factorDefinitions = {
    elevation: { label: "Ground elevation", unit: "m", step: 100, coordinate: 2 },
    shore: { label: "Atlantic shore distance", unit: "km", step: 30 },
    latitude: { label: "Latitude", unit: "°N", step: 0.5, coordinate: 0 },
    longitude: { label: "Longitude", unit: "°W", step: 0.5, coordinate: 1 },
    relativeElevation: { label: "Relative elevation", unit: "m", step: 20 },
    landCover: { label: "Land cover", unit: "%", step: 20 },
};
const factorInputs = [...element("generation-model-inputs").querySelectorAll("input")];
const factorKeys = ["latitude", "longitude", "elevation", "shore", "relativeElevation", "landCover"];
const landCoverClass = element("land-cover-class");
const modelComparisons = window.windGenerationFactorComparisons;
let generationFactor = "elevation";
let displayedFactorMask;
let displayedFactorButtons = [];

function selectedModelMask() {
    return factorInputs.reduce((sum, input) => sum + (input.checked ? Number(input.value) : 0), 0);
}

function drawFactorRanking() {
    const mask = selectedModelMask();
    const { correlation, mae, ranking } = modelComparisons[mask];
    const active = factorKeys.filter((_, index) => mask & (1 << index));
    if (!active.includes(generationFactor)) generationFactor = ranking[0]?.factor ?? active[0];
    for (const input of factorInputs) input.disabled = input.checked && active.length === 1;

    if (mask === displayedFactorMask) {
        for (const { factor, button } of displayedFactorButtons) {
            button.setAttribute("aria-pressed", factor === generationFactor);
        }
        return;
    }
    displayedFactorMask = mask;
    element("generation-model-results").textContent =
        `Held-out rank correlation: ${correlation.toFixed(3)} · Average generation error: ${wholeNumber.format(mae)} MWh/year (3 MW baseline)`;
    element("generation-ranking-caption").hidden = !ranking.length;
    const factors = ranking.length ? ranking : [{ factor: active[0] }];
    displayedFactorButtons = factors.map(({ factor, impact }) => {
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "data-action";
        button.textContent = factorDefinitions[factor].label;
        if (impact !== undefined) button.textContent += ` · ${impact >= 0 ? "+" : "−"}${Math.abs(impact).toFixed(3)}`;
        button.setAttribute("aria-pressed", factor === generationFactor);
        button.addEventListener("click", () => {
            generationFactor = factor;
            drawGenerationChart(energyYear.value);
        });
        item.append(button);
        return { factor, button, item };
    });
    element("generation-factor-ranking").replaceChildren(...displayedFactorButtons.map(({ item }) => item));
}


function distanceToShore([latitude, longitude]) {
    const scale = Math.cos(latitude * Math.PI / 180);
    let nearest = Infinity;
    for (let i = 1; i < atlanticShore.length; i++) {
        const [startLon, startLat] = atlanticShore[i - 1];
        const [endLon, endLat] = atlanticShore[i];
        const x = (startLon - longitude) * scale;
        const y = startLat - latitude;
        const dx = (endLon - startLon) * scale;
        const dy = endLat - startLat;
        const squaredLength = dx * dx + dy * dy;
        const t = squaredLength ? Math.max(0, Math.min(1, -(x * dx + y * dy) / squaredLength)) : 0;
        nearest = Math.min(nearest, Math.hypot(x + t * dx, y + t * dy));
    }
    return nearest * 111.195;
}
const shoreDistances = locations.map(distanceToShore);
const shoreLabel = distance => `~${distance.toFixed(1)} km`;
const mapCoordinates = [...boundary.flat().map(([lon, lat]) => [lat, lon]), ...locations];
const latitudes = mapCoordinates.map(([lat]) => lat);
const longitudes = mapCoordinates.map(([, lon]) => lon);
const minLat = Math.min(...latitudes);
const maxLat = Math.max(...latitudes);
const minLon = Math.min(...longitudes);
const maxLon = Math.max(...longitudes);
// Local equirectangular projection with longitude scaled at New Jersey’s midpoint.
const longitudeScale = Math.cos((minLat + maxLat) / 2 * Math.PI / 180);
const padding = 9;
const width = (maxLon - minLon) * longitudeScale * 100 + 2 * padding;
const height = (maxLat - minLat) * 100 + 2 * padding;
const project = ([lat, lon]) => [
    (lon - minLon) * longitudeScale * 100 + padding,
    (maxLat - lat) * 100 + padding,
];
const mapPlot = element("map-plot");
const stateOutline = element("state-outline");
mapPlot.style.setProperty("--map-ratio", width / height);
element("state-map").setAttribute("viewBox", `0 0 ${width} ${height}`);
stateOutline.setAttribute("d", boundary.map(ring => {
    const points = ring.map(([lon, lat]) => project([lat, lon]).map(value => value.toFixed(2)).join(","));
    return `M${points.join(" L")} Z`;
}).join(" "));
let day = Math.max(0, dates.indexOf("2024-03-15"));
let spot = Math.floor(locations.length / 2);

const { average, summarizeWind, averageSiteStats, groupByYear, nearestSites, estimateAnnual } = turbineModel;
const dailyByYear = groupByYear(dates, speeds);
const capacityInput = element("turbine-capacity");
const priceInput = element("electricity-price");
const scenario = { ...turbineModel.defaults };
capacityInput.value = scenario.ratedPower;
priceInput.value = scenario.pricePerMWh;

function percentileRanks(scores) {
    const available = scores.filter(Number.isFinite);
    return scores.map(score => {
        if (!Number.isFinite(score)) return null;
        const lower = available.filter(value => value < score).length;
        const tied = available.filter(value => value === score).length;
        return available.length === 1 ? 50 : 100 * (lower + (tied - 1) / 2) / (available.length - 1);
    });
}

const annualSiteStats = new Map();
const annualScores = new Map();
const annualPredictions = new Map();
for (const [year, rows] of dailyByYear) {
    const stats = locations.map((_, index) => {
        const values = rows.map(row => row[index]).filter(Number.isFinite);
        const site = summarizeWind(values, rows.length);
        return site && { ...site, score: average(values.map(speed => speed ** 3)) };
    });
    annualSiteStats.set(year, stats);
    const scores = stats.map(site => site?.score ?? null);
    annualScores.set(year, { scores, percentiles: percentileRanks(scores) });
    const predicted = window.windEnergyPredictions[year];
    annualPredictions.set(year, { scores: predicted, percentiles: percentileRanks(predicted) });
    energyYear.add(new Option(year, year));
}
energyYear.value = dates[day].slice(0, 4);

function averageAnnualScores(byYear) {
    const scores = locations.map((_, index) => {
        const values = Array.from(byYear.values(), year => year.scores[index]).filter(Number.isFinite);
        return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
    });
    return { scores, percentiles: percentileRanks(scores) };
}

const longTermPrediction = averageAnnualScores(annualPredictions);
const longTermHistorical = averageAnnualScores(annualScores);
const archivePeriod = `${firstDate.slice(0, 4)}–${lastDate.slice(0, 4)}`;

const longTermSiteStats = locations.map((_, index) =>
    averageSiteStats(Array.from(annualSiteStats.values(), stats => stats[index])));
const wholeNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const map = element("map");
const tooltip = element("map-tooltip");
let tooltipIndex = null;
let pinnedSite = null;
let savedSite = null;

const terrain = window.newJerseyElevation;
const terrainBytes = Uint8Array.from(atob(terrain.encoded), character => character.charCodeAt(0));
const terrainValues = new DataView(terrainBytes.buffer);

function terrainElevation([latitude, longitude]) {
    const column = Math.floor((longitude - terrain.west) / terrain.step);
    const row = Math.floor((terrain.north - latitude) / terrain.step);
    if (column < 0 || column >= terrain.columns || row < 0 || row >= terrain.rows) return null;
    const meters = terrainValues.getInt16((row * terrain.columns + column) * 2, true);
    return meters === -32768 ? null : meters;
}

function elevationLabel(meters, approximate = false) {
    return Number.isFinite(meters) ? `${approximate ? "~" : ""}${meters} m` : "Unavailable";
}

function estimateAt(x, y) {
    const location = [maxLat - (y - padding) / 100, minLon + (x - padding) / (longitudeScale * 100)];
    const neighbors = nearestSites(location, locations);
    const annual = Array.from(dailyByYear.values(), rows => estimateAnnual(rows, neighbors));
    return { x, y, neighbors, location, elevation: terrainElevation(location), shore: distanceToShore(location), stats: averageSiteStats(annual) };
}

function siteStats(index) {
    const longTerm = mapView.value === "prediction";
    const year = mapView.value === "energy" ? energyYear.value : dates[day].slice(0, 4);
    return {
        period: longTerm ? `${archivePeriod} historical average` : `${year} historical data`,
        stats: longTerm ? longTermSiteStats[index] : annualSiteStats.get(year)[index],
    };
}

function displaySiteStats(prefix, { period, stats }) {
    const energy = stats ? stats.fullLoadHours * scenario.ratedPower : null;
    if (period) element(`${prefix}-period`).textContent = period;
    element(`${prefix}-wind`).textContent = Number.isFinite(stats?.wind) ? `${stats.wind.toFixed(1)} m/s` : "—";
    element(`${prefix}-energy`).textContent = stats ? `~${wholeNumber.format(energy)} MWh/yr` : "—";
    element(`${prefix}-revenue`).textContent = stats ? `~${dollars.format(energy * scenario.pricePerMWh)}/yr` : "—";
}

function comparisonSite(pin) {
    return pin
        ? { name: pin.rank ? `Recommendation ${pin.rank}` : `Pin at ${coordinates(pin.location)}`, stats: pin.stats, elevation: elevationLabel(pin.elevation, true), shore: shoreLabel(pin.shore), key: pin.location.join(",") }
        : { name: `Spot ${spot + 1}`, stats: longTermSiteStats[spot], elevation: elevationLabel(locations[spot][2]), shore: shoreLabel(shoreDistances[spot]), key: spot };
}

function renderComparison(predictionMode, pin) {
    const panel = element("site-comparison");
    const save = element("save-comparison");
    save.hidden = !predictionMode;
    panel.hidden = !predictionMode || !savedSite;
    if (!predictionMode) return;

    const current = comparisonSite(pin);
    save.disabled = !current.stats || current.key === savedSite?.key;
    save.textContent = savedSite ? "Replace comparison site" : "Save as comparison site";
    if (!savedSite) return;

    element("saved-site").textContent = savedSite.name;
    element("current-site").textContent = current.name;
    element("saved-elevation").textContent = savedSite.elevation;
    element("current-elevation").textContent = current.elevation;
    element("saved-shore").textContent = savedSite.shore;
    element("current-shore").textContent = current.shore;
    displaySiteStats("saved", savedSite);
    displaySiteStats("current", current);
    const result = element("comparison-result");
    if (current.key === savedSite.key) {
        result.textContent = "Select another dot or drop a new pin to compare sites.";
        return;
    }
    if (!current.stats) {
        result.textContent = "This location has insufficient wind data for comparison.";
        return;
    }

    const difference = (current.stats.fullLoadHours - savedSite.stats.fullLoadHours) * scenario.ratedPower;
    const additionalEnergy = Math.round(Math.abs(difference));
    if (!additionalEnergy) {
        result.textContent = "The sites have about the same estimated annual generation.";
        return;
    }
    const higher = difference > 0 ? "The current site" : "The saved site";
    result.textContent = `${higher} could generate about ${wholeNumber.format(additionalEnergy)} MWh more per year, worth ${dollars.format(Math.abs(difference) * scenario.pricePerMWh)} in additional gross annual revenue at the selected price.`;
}

function showTooltip(index) {
    if (tooltipIndex !== null) hideTooltip();
    tooltipIndex = index;
    const button = markers[index];
    displaySiteStats("tooltip", siteStats(index));
    element("tooltip-elevation").textContent = elevationLabel(locations[index][2]);
    element("tooltip-spot").textContent = `Spot ${index + 1}`;
    tooltip.hidden = false;
    button.setAttribute("aria-describedby", "map-tooltip");
    const bounds = map.getBoundingClientRect();
    const point = button.getBoundingClientRect();
    const x = (point.left + point.right) / 2 - bounds.left;
    const y = (point.top + point.bottom) / 2 - bounds.top;
    const gap = 15;
    const margin = 8;
    const right = bounds.width - tooltip.offsetWidth - margin;
    const bottom = bounds.height - tooltip.offsetHeight - margin;
    const left = x + gap <= right ? x + gap : x - tooltip.offsetWidth - gap;
    const top = left < margin ? (y + gap <= bottom ? y + gap : y - tooltip.offsetHeight - gap) : y - tooltip.offsetHeight / 2;
    tooltip.style.left = `${Math.max(margin, Math.min(right, left))}px`;
    tooltip.style.top = `${Math.max(margin, Math.min(bottom, top))}px`;
}

function hideTooltip() {
    if (tooltipIndex === null) return;
    markers[tooltipIndex].removeAttribute("aria-describedby");
    tooltipIndex = null;
    tooltip.hidden = true;
}

const markers = locations.map((location, index) => {
    const [x, y] = project(location);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "point";
    button.style.left = `${x / width * 100}%`;
    button.style.top = `${y / height * 100}%`;
    button.addEventListener("click", () => {
        spot = index;
        pinnedSite = null;
        render();
    });
    button.addEventListener("pointerenter", event => {
        if (event.pointerType !== "touch") showTooltip(index);
    });
    button.addEventListener("pointerleave", () => {
        if (tooltipIndex === index && !button.matches(":focus-visible")) hideTooltip();
    });
    button.addEventListener("focus", () => {
        if (button.matches(":focus-visible")) showTooltip(index);
    });
    button.addEventListener("blur", () => {
        if (tooltipIndex === index) hideTooltip();
    });
    button.addEventListener("keydown", event => {
        if (event.key === "Escape") hideTooltip();
    });
    mapPlot.append(button);
    locationInput.add(new Option(`Spot ${index + 1} · ${coordinates(location)}`, index));
    return button;
});

let recommendations = [];
function updateRecommendations() {
    for (const { star } of recommendations) star.remove();
    element("recommendation-list").replaceChildren();
    recommendations = window.windGeographicRecommendations[selectedModelMask()].map(([lat, lon, fullLoadHours], index) => {
        const location = [lat, lon];
        const [x, y] = project(location);
        const pin = {
            x, y, location, rank: index + 1, neighbors: [],
            elevation: terrainElevation(location), shore: distanceToShore(location),
            stats: { fullLoadHours },
        };
        const label = `Recommendation ${pin.rank} · ${coordinates(pin.location)}`;
        const star = document.createElement("button");
        star.type = "button";
        star.className = "point recommended";
        star.title = label;
        star.setAttribute("aria-label", label);
        star.style.left = `${pin.x / width * 100}%`;
        star.style.top = `${pin.y / height * 100}%`;
        star.addEventListener("click", () => selectPin(pin));
        mapPlot.append(star);

        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = `Site ${pin.rank}`;
        button.setAttribute("aria-label", label);
        button.addEventListener("click", () => selectPin(pin));
        item.append(button);
        element("recommendation-list").append(item);
        return { pin, button, star };
    });
}

function drawYear(year, highlightDay) {
    const start = dates.indexOf(`${year}-01-01`);
    const end = dates.indexOf(`${year}-12-31`);
    const values = speeds.slice(start, end + 1).map(row => row[spot]);
    const available = values.filter(Number.isFinite);
    const peak = Math.max(0, ...available);
    const ceiling = Math.max(12, Math.ceil(peak / 4) * 4);
    const left = 48;
    const right = chart.width - 14;
    const top = 14;
    const bottom = chart.height - 12;
    const x = index => left + index / (values.length - 1) * (right - left);
    const y = value => bottom - value / ceiling * (bottom - top);
    context.clearRect(0, 0, chart.width, chart.height);
    context.font = "22px system-ui";
    context.textBaseline = "middle";

    for (let value = 0; value <= ceiling; value += ceiling / 3) {
        const height = y(value);
        context.strokeStyle = "#dbe5d6";
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(left, height);
        context.lineTo(right, height);
        context.stroke();
        context.fillStyle = "#53655c";
        context.fillText(Number(value.toFixed(1)), 0, height);
    }

    context.strokeStyle = "#287858";
    context.lineWidth = 2.5;
    context.lineJoin = "round";
    context.beginPath();
    let connected = false;
    values.forEach((value, index) => {
        if (!Number.isFinite(value)) {
            connected = false;
            return;
        }
        if (connected) context.lineTo(x(index), y(value));
        else context.moveTo(x(index), y(value));
        connected = true;
    });
    context.stroke();

    const selected = values[day - start];
    if (highlightDay && Number.isFinite(selected)) {
        context.fillStyle = "#1b5d45";
        context.beginPath();
        context.arc(x(day - start), y(selected), 6, 0, 2 * Math.PI);
        context.fill();
    }

    const mean = available.reduce((sum, value) => sum + value, 0) / available.length;
    const summary = available.length
        ? `Year average ${mean.toFixed(1)} m/s · Peak day ${peak.toFixed(1)} m/s`
        : "No readings for this year";
    element("season-summary").textContent = summary;
    chart.setAttribute("aria-label", `Daily wind speed in ${year}. ${summary}.`);
}

function percentileLabel(rank) {
    const suffix = rank % 100 >= 11 && rank % 100 <= 13
        ? "th"
        : ({ 1: "st", 2: "nd", 3: "rd" }[rank % 10] ?? "th");
    return `${rank}${suffix} percentile`;
}

function drawGenerationChart(year) {
    const stats = annualSiteStats.get(year);
    drawFactorRanking();
    const { label: factorLabel, unit, step, coordinate } = factorDefinitions[generationFactor];
    const usesLandCover = generationFactor === "landCover";
    element("land-cover-chart-controls").hidden = !usesLandCover;
    const label = usesLandCover ? landCoverClass.selectedOptions[0].textContent + " within 5 km" : factorLabel;
    const formatFactor = value => `${Number(value.toFixed(3))} ${unit}`;
    element("generation-axis").textContent = `${label} (${unit})`;
    const points = locations.flatMap((location, index) => {
        const geography = window.windSiteGeography[index];
        const values = {
            shore: shoreDistances[index],
            relativeElevation: geography.relative_elevation,
            landCover: geography.land_cover[landCoverClass.value],
        };
        const factor = values[generationFactor] ?? (coordinate === 1 ? -location[coordinate] : location[coordinate]);
        return Number.isFinite(factor) && stats[index]
            ? [{ index, factor, energy: stats[index].fullLoadHours * scenario.ratedPower }]
            : [];
    });
    const left = 76;
    const right = 441;
    const top = 14;
    const bottom = 211;
    const factorValues = points.map(point => point.factor);
    const factorStart = Math.floor(Math.min(...factorValues) / step) * step;
    const factorEnd = Math.max(factorStart + step, Math.ceil(Math.max(...factorValues) / step) * step);
    const maxEnergy = Math.max(1, ...points.map(point => point.energy));
    const magnitude = 10 ** Math.floor(Math.log10(maxEnergy / 4));
    const energyStep = Math.ceil(maxEnergy / (4 * magnitude)) * magnitude;
    const x = factor => left + (factor - factorStart) / (factorEnd - factorStart) * (right - left);
    const y = energy => bottom - energy / (energyStep * 4) * (bottom - top);
    const svg = (tag, attributes, text) => {
        const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
        for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
        if (text !== undefined) node.textContent = text;
        return node;
    };

    const grid = [];
    for (let tick = 0; tick <= 4; tick++) {
        const energy = energyStep * tick;
        const row = y(energy);
        grid.push(svg("line", { x1: left, x2: right, y1: row, y2: row }));
        grid.push(svg("text", { x: left - 8, y: row, "text-anchor": "end", "dominant-baseline": "middle" }, wholeNumber.format(energy)));
    }
    for (let factor = factorStart; factor <= factorEnd; factor += step) {
        const column = x(factor);
        grid.push(svg("line", { x1: column, x2: column, y1: top, y2: bottom }));
        grid.push(svg("text", { x: column, y: bottom + 20, "text-anchor": "middle" }, factor));
    }
    element("elevation-chart-grid").replaceChildren(...grid);

    // Draw the selected site last so other marks cannot cover it.
    const selected = points.find(point => point.index === spot);
    const marks = points.filter(point => point !== selected);
    if (selected) marks.push(selected);
    element("elevation-chart-points").replaceChildren(...marks.map(({ index, factor, energy }) => {
        const mark = svg("circle", {
            cx: x(factor), cy: y(energy), r: index === spot ? 6 : 4,
            class: index === spot ? "elevation-mark selected" : "elevation-mark",
        });
        mark.append(svg("title", {}, `Spot ${index + 1} · ${formatFactor(factor)} · ${wholeNumber.format(energy)} MWh/year`));
        mark.addEventListener("click", () => markers[index].click());
        return mark;
    }));
    element("elevation-chart-period").textContent = `${year} · ${scenario.ratedPower} MW example turbine · One dot per site`;
    element("elevation-chart-selection").textContent = selected
        ? `Spot ${spot + 1} · ${label}: ${formatFactor(selected.factor)} · ~${wholeNumber.format(selected.energy)} MWh/year`
        : `Spot ${spot + 1} has no estimate for ${year}.`;
}

function render() {
    const date = dates[day];
    const predictionMode = mapView.value === "prediction";
    const pin = predictionMode ? pinnedSite : null;
    const recommendation = pin?.rank;
    const energyMode = mapView.value !== "wind";
    const year = energyMode ? energyYear.value : date.slice(0, 4);
    const annual = predictionMode ? longTermPrediction : annualScores.get(year);
    const readings = energyMode ? annual.percentiles : speeds[day];
    const selected = energyMode ? annual.scores[spot] : readings[spot];
    timeline.value = day;
    timeline.setAttribute("aria-valuetext", formatDate(date));
    dateInput.value = date;
    locationInput.value = pin ? "" : spot;
    element("daily-controls").hidden = energyMode;
    const annualMode = energyMode && !predictionMode;
    element("annual-controls").hidden = !annualMode;
    element("elevation-chart-panel").hidden = !annualMode;
    element("generation-model-controls").hidden = !energyMode;
    if (annualMode) drawGenerationChart(year);
    else if (predictionMode) drawFactorRanking();
    element("historical-chart").hidden = predictionMode;
    element("standard-reading").hidden = predictionMode;
    element("reading-date").hidden = predictionMode;
    element("energy-method").hidden = !energyMode || predictionMode;
    element("prediction-comparison").hidden = !predictionMode || Boolean(pin);
    element("pin-instructions").hidden = !predictionMode;
    element("recommendations").hidden = !predictionMode;
    for (const { pin: candidate, button, star } of recommendations) {
        star.hidden = !predictionMode;
        star.setAttribute("aria-pressed", pin === candidate);
        button.setAttribute("aria-pressed", pin === candidate);
    }
    element("coordinates-entry").hidden = !predictionMode;
    map.classList.toggle("can-pin", predictionMode);
    element("site-title").textContent = pin ? "Pinned location estimate" : "Selected spot";
    if (recommendation) element("site-title").textContent = `Recommendation ${recommendation} · New site`;
    element("site-icon").textContent = recommendation ? "★" : "◎";
    element("pin-neighbors").hidden = !pin;
    element("clear-pin").hidden = !pin;
    const pinMarker = element("custom-pin");
    pinMarker.hidden = !pin || Boolean(recommendation);
    if (pin) {
        pinMarker.style.left = `${pin.x / width * 100}%`;
        pinMarker.style.top = `${pin.y / height * 100}%`;
        const contributingSites = pin.neighbors.map(({ index }) => index + 1).join(", ");
        element("pin-neighbors").textContent = recommendation
            ? "The selected geographic model estimates annual generation directly from the checked inputs."
            : `Wind predicted from nearby archive spots ${contributingSites}. Closer spots count more.`;
    }
    if (predictionMode && !pin) {
        const historical = longTermHistorical;
        const estimatedRank = Math.round(readings[spot]);
        const historicalRank = Math.round(historical.percentiles[spot]);
        element("model-rank").value = estimatedRank;
        element("archive-rank").value = historicalRank;
        element("model-rank-label").textContent = percentileLabel(estimatedRank);
        element("archive-rank-label").textContent = percentileLabel(historicalRank);
        const difference = estimatedRank - historicalRank;
        element("prediction-summary").textContent = difference === 0
            ? "The model and historical wind put this site at the same rank."
            : `The model ranked this site ${difference > 0 ? "higher" : "lower"} than the historical wind data did.`;
        element("model-score").textContent = selected.toFixed(1);
        element("archive-score").textContent = historical.scores[spot].toFixed(1);
    }
    element("map-title").textContent = predictionMode ? "Long-term wind-energy potential" : energyMode ? "Wind-energy potential" : "Wind map";
    element("map-subtitle").textContent = "Daily average at 100 m above ground";
    if (energyMode) {
        const period = predictionMode ? archivePeriod : year;
        element("map-subtitle").textContent = `${period} · Darker dots rank higher for wind-energy potential.`;
    }
    element("legend-low").textContent = energyMode ? "Lower potential" : "0";
    element("legend-high").textContent = energyMode ? "Higher potential" : "12+ m/s";
    element("speed").textContent = selected === null ? "—" : selected.toFixed(1);
    element("reading-unit").textContent = energyMode ? "potential score" : "m/s";
    element("reading-date").textContent = energyMode
        ? (selected === null ? year : `${year} · ${percentileLabel(Math.round(readings[spot]))}`)
        : formatDate(date);
    element("elevation").textContent = pin ? elevationLabel(pin.elevation, true) : elevationLabel(locations[spot][2]);
    element("shore-distance").textContent = shoreLabel(pin ? pin.shore : shoreDistances[spot]);
    element("coords").textContent = coordinates(pin ? pin.location : locations[spot]);
    element("chart-year").textContent = `Daily average in ${year} · m/s`;
    markers.forEach((button, index) => {
        const value = readings[index];
        const strength = Math.min(1, value / (energyMode ? 100 : 12));
        const reading = energyMode ? percentileLabel(Math.round(value)) : `${Number(value).toFixed(1)} m/s`;
        const label = `Spot ${index + 1} · ${value === null ? "No reading" : reading}`;
        button.style.setProperty("--dot", value === null ? "#c3cbc5" : `hsl(${83 + strength * 77} 46% ${88 - strength * 62}%)`);
        button.setAttribute("aria-label", label);
        button.setAttribute("aria-pressed", !pin && index === spot);
        button.classList.toggle("neighbor", Boolean(pin?.neighbors.some(neighbor => neighbor.index === index)));
    });
    displaySiteStats("site", pin
        ? { stats: pin.stats, period: `${archivePeriod} ${recommendation ? "geographic model estimate" : "estimate from nearby sites"}` }
        : siteStats(spot));
    renderComparison(predictionMode, pin);
    if (tooltipIndex !== null) showTooltip(tooltipIndex);
    if (!predictionMode) drawYear(year, !energyMode);
}

timeline.min = 0;
timeline.max = dates.length - 1;
timeline.step = 1;
dateInput.min = firstDate;
dateInput.max = lastDate;
element("count").textContent = `${locations.length} spots`;
element("range-labels").append(...[firstDate, lastDate].map(date => {
    const label = document.createElement("span");
    label.textContent = formatDate(date);
    return label;
}));
timeline.addEventListener("input", () => {
    day = Number(timeline.value);
    energyYear.value = dates[day].slice(0, 4);
    render();
});
dateInput.addEventListener("change", () => {
    const index = dates.indexOf(dateInput.value);
    if (index >= 0) day = index;
    energyYear.value = dates[day].slice(0, 4);
    render();
});
locationInput.addEventListener("change", () => {
    pinnedSite = null;
    spot = Number(locationInput.value);
    render();
});
const pinLatitude = element("pin-latitude");
const pinLongitude = element("pin-longitude");
const coordinateError = element("coordinate-error");

function selectPin(pin) {
    pinnedSite = pin;
    const [latitude, longitude] = pinnedSite.location;
    pinLatitude.value = latitude.toFixed(5);
    pinLongitude.value = Math.abs(longitude).toFixed(5);
    coordinateError.textContent = "";
    hideTooltip();
    render();
}

stateOutline.addEventListener("click", event => {
    if (mapView.value !== "prediction") return;
    const bounds = mapPlot.getBoundingClientRect();
    const x = (event.clientX - bounds.left) * width / bounds.width;
    const y = (event.clientY - bounds.top) * height / bounds.height;
    selectPin(estimateAt(x, y));
});
element("pin-form").addEventListener("submit", event => {
    event.preventDefault();
    if (mapView.value !== "prediction") return;
    const [x, y] = project([pinLatitude.valueAsNumber, -Math.abs(pinLongitude.valueAsNumber)]);
    if (!stateOutline.isPointInFill(new DOMPoint(x, y))) {
        coordinateError.textContent = "Enter coordinates inside the New Jersey outline.";
        return;
    }
    selectPin(estimateAt(x, y));
});
element("clear-pin").addEventListener("click", () => {
    pinnedSite = null;
    render();
    locationInput.focus();
});
for (const [input, field] of [[capacityInput, "ratedPower"], [priceInput, "pricePerMWh"]]) {
    input.addEventListener("input", () => {
        if (!input.validity.valid) return;
        scenario[field] = input.valueAsNumber;
        render();
    });
    input.addEventListener("change", () => {
        if (!input.validity.valid) input.value = scenario[field];
    });
}
element("save-comparison").addEventListener("click", () => {
    savedSite = comparisonSite(pinnedSite);
    render();
});
element("clear-comparison").addEventListener("click", () => {
    savedSite = null;
    render();
    element("save-comparison").focus();
});
mapView.addEventListener("change", render);
energyYear.addEventListener("change", render);
for (const input of factorInputs) {
    input.addEventListener("change", () => {
        updateRecommendations();
        if (pinnedSite?.rank) selectPin(recommendations[0].pin);
        else render();
    });
}
const [defaultModelMask] = Object.entries(modelComparisons).sort(([, a], [, b]) =>
    b.correlation - a.correlation || a.mae - b.mae)[0];
for (const input of factorInputs) input.checked = Boolean(Number(defaultModelMask) & Number(input.value));
updateRecommendations();
landCoverClass.addEventListener("change", render);
if (mapView.value === "prediction" && recommendations.length) selectPin(recommendations[0].pin);
else render();

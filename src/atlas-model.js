import { createContext, useContext } from "react";

const atlasContext = createContext(null);
const useAtlas = () => useContext(atlasContext);

const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });
const formatDate = date => dateFormat.format(new Date(date));
const coordinates = ([lat, lon]) => `${lat.toFixed(3)}° N, ${Math.abs(lon).toFixed(3)}° W`;
const factorDefinitions = {
    elevation: { label: "Ground elevation", unit: "m", step: 100, coordinate: 2 },
    shore: { label: "Atlantic shore distance", unit: "km", step: 30 },
    latitude: { label: "Latitude", unit: "°N", step: 0.5, coordinate: 0 },
    longitude: { label: "Longitude", unit: "°W", step: 0.5, coordinate: 1 },
    relativeElevation: { label: "Relative elevation", unit: "m", step: 20 },
    landCover: { label: "Land cover", unit: "%", step: 20 },
};
const shoreLabel = distance => `~${distance.toFixed(1)} km`;
const wholeNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
function elevationLabel(meters, approximate = false) {
    return Number.isFinite(meters) ? `${approximate ? "~" : ""}${meters} m` : "Unavailable";
}

function percentileLabel(rank) {
    const suffix = rank % 100 >= 11 && rank % 100 <= 13
        ? "th"
        : ({ 1: "st", 2: "nd", 3: "rd" }[rank % 10] ?? "th");
    return `${rank}${suffix} percentile`;
}

const factorKeys = ["latitude", "longitude", "elevation", "shore", "relativeElevation", "landCover"];
const defaultScenario = turbineModel.defaults;

function createAtlas(data) {
    const { locations, dates, speeds } = data.archive;
    const { annualEstimates } = data;
    const modelYears = new Set(dates.map(date => date.slice(0, 4)));
    const isSynthetic = year => Object.hasOwn(annualEstimates ?? {}, year);
    const firstDate = dates[0];
    const lastDate = dates.at(-1);
    const { boundary, shorelines } = data;
    const shoreSegments = shorelines.flatMap(line => line.slice(1).map((end, i) => [line[i], end]));
    function distanceToShore([latitude, longitude]) {
        const scale = Math.cos(latitude * Math.PI / 180);
        let nearest = Infinity;
        for (const [[startLon, startLat], [endLon, endLat]] of shoreSegments) {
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
    const mapCoordinates = [...boundary.flat().map(([lon, lat]) => [lat, lon]), ...locations];
    const latitudes = mapCoordinates.map(([lat]) => lat);
    const longitudes = mapCoordinates.map(([, lon]) => lon);
    const minLat = Math.min(...latitudes);
    const maxLat = Math.max(...latitudes);
    const minLon = Math.min(...longitudes);
    const maxLon = Math.max(...longitudes);
    // Local equirectangular projection with longitude scaled at the region’s midpoint.
    const longitudeScale = Math.cos((minLat + maxLat) / 2 * Math.PI / 180);
    const padding = 9;
    const width = (maxLon - minLon) * longitudeScale * 100 + 2 * padding;
    const height = (maxLat - minLat) * 100 + 2 * padding;
    const project = ([lat, lon]) => [
        (lon - minLon) * longitudeScale * 100 + padding,
        (maxLat - lat) * 100 + padding,
    ];
    const outline = boundary.map(ring => {
        const points = ring.map(([lon, lat]) => project([lat, lon]).map(value => value.toFixed(2)).join(","));
        return `M${points.join(" L")} Z`;
    }).join(" ");
    const { average, summarizeWind, averageSiteStats, groupByYear, nearestSites, estimateAnnual } = turbineModel;
    const dailyByYear = groupByYear(dates, speeds);
    const averageNearestKm = average(locations.map(([lat, lon], index) => {
        const scale = Math.cos(lat * Math.PI / 180);
        let nearest = Infinity;
        locations.forEach(([otherLat, otherLon], otherIndex) => {
            if (index !== otherIndex) {
                nearest = Math.min(nearest, Math.hypot(lat - otherLat, (lon - otherLon) * scale));
            }
        });
        return nearest * 111.195;
    }));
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
            return site && { ...site, score: annualEstimates ? site.fullLoadHours : average(values.map(speed => speed ** 3)) };
        });
        annualSiteStats.set(year, stats);
        const scores = stats.map(site => site?.score ?? null);
        annualScores.set(year, { scores, percentiles: percentileRanks(scores) });
        const predicted = data.scores[year];
        if (predicted) annualPredictions.set(year, { scores: predicted, percentiles: percentileRanks(predicted) });
    }

    for (const [year, generation] of Object.entries(annualEstimates ?? {})) {
        const scores = generation.map(mwh => mwh / 3);
        annualSiteStats.set(year, scores.map(fullLoadHours => ({ fullLoadHours })));
        annualScores.set(year, { scores, percentiles: percentileRanks(scores) });
    }

    function averageAnnualScores(byYear) {
        const scores = locations.map((_, index) => {
            const values = Array.from(byYear.values(), year => year.scores[index]).filter(Number.isFinite);
            return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
        });
        return { scores, percentiles: percentileRanks(scores) };
    }

    const longTermPrediction = averageAnnualScores(annualPredictions);
    const historicalYears = [...modelYears];
    const longTermHistorical = averageAnnualScores(new Map(historicalYears.map(year => [year, annualScores.get(year)])));
    const archivePeriod = historicalYears.length === 1 ? historicalYears[0]
        : `${historicalYears[0]}–${historicalYears.at(-1)}`;

    const longTermSiteStats = locations.map((_, index) =>
        averageSiteStats(historicalYears.map(year => annualSiteStats.get(year)[index])));
    const terrain = data.terrain;
    const terrainBytes = Uint8Array.from(atob(terrain.encoded), character => character.charCodeAt(0));
    const terrainValues = new DataView(terrainBytes.buffer);

    function terrainElevation([latitude, longitude]) {
        const column = Math.floor((longitude - terrain.west) / terrain.step);
        const row = Math.floor((terrain.north - latitude) / terrain.step);
        if (column < 0 || column >= terrain.columns || row < 0 || row >= terrain.rows) return null;
        const meters = terrainValues.getInt16((row * terrain.columns + column) * 2, true);
        return meters === -32768 ? null : meters;
    }

    function estimateAt(x, y) {
        const location = [maxLat - (y - padding) / 100, minLon + (x - padding) / (longitudeScale * 100)];
        const neighbors = nearestSites(location, locations);
        const annual = historicalYears.map(year => estimateAnnual(dailyByYear.get(year), neighbors));
        return { x, y, neighbors, location, elevation: terrainElevation(location), shore: distanceToShore(location), stats: averageSiteStats(annual) };
    }

    const { comparisons } = data;
    const defaultMask = data.defaultMask ?? Number(Object.entries(comparisons).sort(([, a], [, b]) =>
        b.correlation - a.correlation || a.mae - b.mae)[0][0]);
    const recommendations = mask => data.recommendations[mask].map(([lat, lon, fullLoadHours], i) => {
        const location = [lat, lon];
        const [x, y] = project(location);
        return { x, y, location, rank: i + 1, neighbors: [], elevation: terrainElevation(location),
            shore: distanceToShore(location), stats: { fullLoadHours } };
    });
    return {
        ...data, locations, dates, speeds, firstDate, lastDate, comparisons, defaultMask, recommendations, averageNearestKm,
        shoreDistances, project, width, height, outline, annualSiteStats, annualScores, longTermPrediction,
        longTermHistorical, longTermSiteStats, archivePeriod, estimateAt, isSynthetic,
    };
}

const atlasStates = [
    { id: "ny", name: "New York", label: [43.15, -75.1] },
    { id: "nj", name: "New Jersey", label: [40.1, -74.7] },
    { id: "ct", name: "Connecticut", label: [41.57, -72.72] },
];

function loadAtlas(state) {
    if (state === "ct") return createAtlas({ ...window.connecticutAtlas, id: "ct", name: "Connecticut" });
    if (state === "ny") return createAtlas({ ...window.newYorkAtlas, id: "ny", name: "New York" });
    return createAtlas({
        id: "nj", name: "New Jersey", archive: window.windArchive, terrain: window.newJerseyElevation,
        boundary: window.newJerseyBoundary, shorelines: [window.newJerseyBoundary[0].slice(...window.atlanticShoreRange)],
        scores: window.windEnergyPredictions, geography: window.windSiteGeography,
        comparisons: window.windGenerationFactorComparisons, recommendations: window.windGeographicRecommendations,
        shoreCorrelation: -0.69,
    });
}

export {
    atlasContext, useAtlas, atlasStates, loadAtlas, formatDate, coordinates, factorDefinitions, factorKeys,
    defaultScenario, shoreLabel, wholeNumber, dollars, elevationLabel, percentileLabel,
};

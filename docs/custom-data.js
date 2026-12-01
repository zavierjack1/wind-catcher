"use strict";

const requiredColumns = [
    "date_utc", "site_id", "latitude", "longitude", "wind_height_m", "daily_mean_wind_speed_m_s",
];

function readWindCsv(csv) {
    const lines = csv.trim().split(/\r?\n/).filter(line => line.trim());
    const [header, ...rows] = lines;
    const columns = header?.split(",").map(value => value.trim()) ?? [];
    if (!requiredColumns.every(column => columns.includes(column)) || new Set(columns).size !== columns.length) {
        throw new Error("Use the Wind Catcher CSV format with a single header row.");
    }

    const sites = new Map();
    const days = new Map();
    rows.forEach((line, index) => {
        const values = line.split(",").map(value => value.trim());
        const field = column => values[columns.indexOf(column)];
        const date = field("date_utc");
        const id = field("site_id");
        const numeric = requiredColumns.slice(2).map(field);
        const [lat, lon, height, speed] = numeric.map(Number);
        const timestamp = Date.parse(date);
        if (values.length !== columns.length || !id || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
            !Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date ||
            numeric.some(value => !value || !Number.isFinite(Number(value))) ||
            Math.abs(lat) >= 90 || Math.abs(lon) > 180 || height !== 100 || speed < 0) {
            throw new Error(`Invalid data at CSV row ${index + 2}. Check the date, coordinates, wind speed, and 100 m wind height.`);
        }
        if (!sites.has(id)) sites.set(id, [lat, lon]);
        const [priorLat, priorLon] = sites.get(id);
        if (lat !== priorLat || lon !== priorLon) throw new Error(`Site ${id} has conflicting coordinates.`);
        if (!days.has(date)) days.set(date, new Map());
        if (days.get(date).has(id)) throw new Error(`Site ${id} has more than one reading for ${date}.`);
        days.get(date).set(id, speed);
    });

    const locations = [...sites.values()];
    if (locations.length < 4 || new Set(locations.map(point => point.join(","))).size !== locations.length) {
        throw new Error("Provide at least four sites with distinct coordinates.");
    }
    const siteIds = [...sites.keys()];
    const dates = [...days.keys()].sort();
    const firstYear = dates[0].slice(0, 4);
    const lastYear = dates.at(-1).slice(0, 4);
    const expectedDays = (Date.parse(`${lastYear}-12-31`) - Date.parse(`${firstYear}-01-01`)) / 86400000 + 1;
    if (dates.length !== expectedDays || dates.some(date => days.get(date).size !== locations.length)) {
        throw new Error("Include complete calendar years, with one reading per site per day for the same dates.");
    }
    const speeds = dates.map(date => siteIds.map(id => days.get(date).get(id)));
    return { locations, dates, speeds };
}

function convexHull(points) {
    const sorted = [...points].sort(([aLat, aLon], [bLat, bLon]) => aLon - bLon || aLat - bLat);
    const cross = ([aLat, aLon], [bLat, bLon], [cLat, cLon]) =>
        (bLon - aLon) * (cLat - aLat) - (bLat - aLat) * (cLon - aLon);
    function half(ordered) {
        const chain = [];
        for (const point of ordered) {
            while (chain.length > 1 && cross(chain.at(-2), chain.at(-1), point) <= 0) chain.pop();
            chain.push(point);
        }
        return chain.slice(0, -1);
    }
    const ring = [...half(sorted), ...half(sorted.reverse())];
    return { ring, contains: point => ring.every((start, i) => cross(start, ring[(i + 1) % ring.length], point) >= 0) };
}

function recommendFromCsv(archive) {
    const { locations, dates, speeds } = archive;
    const { ring, contains } = convexHull(locations);
    const south = Math.min(...ring.map(([lat]) => lat));
    const north = Math.max(...ring.map(([lat]) => lat));
    const west = Math.min(...ring.map(([, lon]) => lon));
    const east = Math.max(...ring.map(([, lon]) => lon));
    if (ring.length < 3 || east - west >= 180) {
        throw new Error("Use sites that enclose a region and do not cross the antimeridian.");
    }

    const years = [...turbineModel.groupByYear(dates, speeds).values()];
    const candidates = [];
    const steps = 20;
    for (let row = 0; row <= steps; row++) {
        for (let column = 0; column <= steps; column++) {
            const point = [south + row * (north - south) / steps, west + column * (east - west) / steps];
            if (!contains(point)) continue;
            const neighbors = turbineModel.nearestSites(point, locations);
            if (neighbors[0].distance < 1e-8) continue;
            const stats = turbineModel.averageSiteStats(years.map(days => turbineModel.estimateAnnual(days, neighbors)));
            candidates.push({ point, ...stats });
        }
    }
    candidates.sort((a, b) => b.fullLoadHours - a.fullLoadHours);
    const recommendations = [];
    const separation = Math.hypot(north - south, (east - west) * Math.cos((north + south) * Math.PI / 360)) / 12;
    for (const candidate of candidates) {
        const nearby = recommendations.some(site =>
            turbineModel.nearestSites(candidate.point, [site.point])[0].distance < separation);
        if (!nearby) recommendations.push(candidate);
        if (recommendations.length === 5) break;
    }
    if (!recommendations.length) throw new Error("No unsampled grid points fell inside the coverage area.");
    return { recommendations, candidateCount: candidates.length };
}

const csvInput = document.getElementById("custom-wind-file");
const message = document.getElementById("custom-wind-status");
const result = document.getElementById("custom-wind-results");
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

document.getElementById("custom-wind-form").addEventListener("submit", async event => {
    event.preventDefault();
    const file = csvInput.files[0];
    if (!file) return;
    const submit = event.submitter;
    if (submit) submit.disabled = true;
    result.hidden = true;
    message.textContent = "Reading wind data…";
    try {
        const archive = readWindCsv(await file.text());
        const { recommendations, candidateCount } = recommendFromCsv(archive);
        const { ratedPower, pricePerMWh } = turbineModel.defaults;
        const rows = recommendations.map(({ point, wind, fullLoadHours }, index) => {
            const generation = fullLoadHours * ratedPower;
            const row = document.createElement("tr");
            const values = [index + 1, point.map(value => value.toFixed(5)).join(", "), wind.toFixed(2),
                number.format(generation), dollars.format(generation * pricePerMWh)];
            values.forEach((value, column) => {
                const cell = document.createElement(column ? "td" : "th");
                if (!column) cell.scope = "row";
                cell.textContent = value;
                row.append(cell);
            });
            return row;
        });
        document.getElementById("custom-wind-rows").replaceChildren(...rows);
        result.hidden = false;
        message.textContent = `Scored ${candidateCount} locations using ${archive.locations.length} sites from ${archive.dates[0]} to ${archive.dates.at(-1)}.`;
    } catch (error) {
        message.textContent = error.message;
    } finally {
        if (submit) submit.disabled = false;
    }
});

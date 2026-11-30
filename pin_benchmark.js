"use strict";

const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const {
    defaults, average, summarizeWind, averageSiteStats, groupByYear, nearestSites, estimateAnnual,
} = require("./docs/turbine-model.js");

const archive = readFileSync(join(__dirname, "docs", "weather.js"), "utf8");
const { dates, speeds, locations } = JSON.parse(archive.slice(archive.indexOf("=") + 1).trim().replace(/;$/, ""));
const years = [...groupByYear(dates, speeds).values()];
const errors = { nearest: [], weighted: [] };

locations.forEach((location, index) => {
    const neighbors = nearestSites(location, locations, index);
    const actual = averageSiteStats(years.map(rows => summarizeWind(rows.map(row => row[index]), rows.length)));
    for (const [method, sites] of [["nearest", neighbors.slice(0, 1)], ["weighted", neighbors]]) {
        const estimate = averageSiteStats(years.map(rows => estimateAnnual(rows, sites)));
        errors[method].push({
            wind: Math.abs(estimate.wind - actual.wind),
            energy: Math.abs(estimate.fullLoadHours - actual.fullLoadHours) * defaults.ratedPower,
        });
    }
});

console.log(`${locations.length} locations held out one at a time · ${years.length} years · ${defaults.ratedPower} MW scenario`);
for (const [method, results] of Object.entries(errors)) {
    const wind = average(results.map(result => result.wind));
    const energy = average(results.map(result => result.energy));
    console.log(`${method}: ${wind.toFixed(2)} m/s wind MAE; ${energy.toFixed(0)} MWh/year generation MAE`);
}

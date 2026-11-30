"use strict";

const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { averageSiteStats, groupByYear, nearestSites, estimateAnnual } = require("./docs/turbine-model.js");

function readAtlasData(file, variable) {
    const source = readFileSync(join(__dirname, "docs", file), "utf8");
    return JSON.parse(source.split(`window.${variable} = `)[1].split(";", 1)[0]);
}

function insideRing(latitude, longitude, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [aLon, aLat] = ring[i];
        const [bLon, bLat] = ring[j];
        if ((aLat > latitude) !== (bLat > latitude) &&
            longitude < aLon + (bLon - aLon) * (latitude - aLat) / (bLat - aLat)) {
            inside = !inside;
        }
    }
    return inside;
}

const { dates, speeds, locations } = readAtlasData("weather.js", "windArchive");
const rings = readAtlasData("new-jersey.js", "newJerseyBoundary");
const boundary = rings.flat();
const latitudes = boundary.map(([, latitude]) => latitude);
const longitudes = boundary.map(([longitude]) => longitude);
const south = Math.min(...latitudes);
const north = Math.max(...latitudes);
const west = Math.min(...longitudes);
const east = Math.max(...longitudes);
const years = [...groupByYear(dates, speeds).values()];
const candidates = [];
const kmPerDegree = 111.195;
const latitudeStep = 0.025;
const longitudeStep = 0.035;
const minimumSampleDistance = 3;
const minimumRecommendationSpacing = 12;

for (let i = Math.ceil(south / latitudeStep); i * latitudeStep <= north; i++) {
    for (let j = Math.ceil(west / longitudeStep); j * longitudeStep <= east; j++) {
        const latitude = Number((i * latitudeStep).toFixed(5));
        const longitude = Number((j * longitudeStep).toFixed(5));
        const inside = rings.reduce((result, ring) => result !== insideRing(latitude, longitude, ring), false);
        if (!inside) continue;
        const location = [latitude, longitude];
        const neighbors = nearestSites(location, locations);
        if (neighbors[0].distance * kmPerDegree < minimumSampleDistance) continue;
        const stats = averageSiteStats(years.map(rows => estimateAnnual(rows, neighbors)));
        if (stats) candidates.push({ location, fullLoadHours: stats.fullLoadHours });
    }
}

candidates.sort((a, b) => b.fullLoadHours - a.fullLoadHours);
const recommendations = [];
for (const { location } of candidates) {
    const [lat, lon] = location;
    const longitudeScale = Math.cos(lat * Math.PI / 180);
    const tooClose = recommendations.some(([otherLat, otherLon]) =>
        Math.hypot(lat - otherLat, (lon - otherLon) * longitudeScale) * kmPerDegree < minimumRecommendationSpacing);
    if (tooClose) continue;
    recommendations.push(location);
    if (recommendations.length === 5) break;
}

if (recommendations.length !== 5) throw new Error("The grid did not produce five distinct candidate sites.");
const output = join(__dirname, "docs", "site-recommendations.js");
writeFileSync(output, `window.windSiteRecommendations = ${JSON.stringify(recommendations)};\n`, "utf8");
console.log(`Scored ${candidates.length} unsampled locations; selected ${recommendations.length} spaced recommendations.`);
console.table(recommendations.map(location => {
    const candidate = candidates.find(site => site.location === location);
    return { latitude: location[0], longitude: location[1], annualMWhAt3MW: Math.round(candidate.fullLoadHours * 3) };
}));

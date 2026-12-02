"use strict";

const turbineModel = (() => {
    const average = values => values.reduce((sum, value) => sum + value, 0) / values.length;
    const defaults = Object.freeze({ ratedPower: 3, pricePerMWh: 50 });

    // Fraction of nameplate output at the archive's wind speed (m/s).
    function powerFraction(speed) {
        const cutIn = 3;
        const ratedSpeed = 12;
        const cutOut = 25;
        if (speed < cutIn || speed >= cutOut) return 0;
        return Math.min(1, (speed ** 3 - cutIn ** 3) / (ratedSpeed ** 3 - cutIn ** 3));
    }

    function summarizeWind(values, days) {
        const available = values.filter(Number.isFinite);
        if (!available.length) return null;
        return {
            wind: average(available),
            fullLoadHours: average(available.map(powerFraction)) * days * 24,
        };
    }

    function averageSiteStats(sites) {
        const available = sites.filter(Boolean);
        return available.length ? {
            wind: average(available.map(site => site.wind)),
            fullLoadHours: average(available.map(site => site.fullLoadHours)),
        } : null;
    }

    function groupByYear(dates, speeds) {
        const years = new Map();
        dates.forEach((date, index) => {
            const year = date.slice(0, 4);
            if (!years.has(year)) years.set(year, []);
            years.get(year).push(speeds[index]);
        });
        return years;
    }

    function nearestSites(location, locations, exclude = -1) {
        const [latitude, longitude] = location;
        const longitudeScale = Math.cos(latitude * Math.PI / 180);
        return locations
            .map(([lat, lon], index) => ({ index, distance: Math.hypot(lat - latitude, (lon - longitude) * longitudeScale) }))
            .filter(neighbor => neighbor.index !== exclude)
            .sort((a, b) => a.distance - b.distance)
            .slice(0, 4);
    }

    function estimateAnnual(rows, neighbors) {
        const weighted = neighbors.map(({ index, distance }) => ({
            index, weight: 1 / Math.max(distance, 1e-8) ** 2,
        }));
        const winds = rows.map(row => {
            let total = 0;
            let weightSum = 0;
            for (const { index, weight } of weighted) {
                if (!Number.isFinite(row[index])) continue;
                total += row[index] * weight;
                weightSum += weight;
            }
            return weightSum ? total / weightSum : null;
        });
        return summarizeWind(winds, rows.length);
    }

    return { defaults, powerFraction, average, summarizeWind, averageSiteStats, groupByYear, nearestSites, estimateAnnual };
})();

if (typeof module !== "undefined") module.exports = turbineModel;

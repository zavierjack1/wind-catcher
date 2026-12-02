import { useEffect, useState } from "react";

const refreshMs = 15 * 60 * 1000;
export const maxWindAgeMs = 30 * 60 * 1000;
export const gridWidth = 8;
export const gridHeight = 6;

export function windGrid(bounds) {
    return Array.from({ length: gridWidth * gridHeight }, (_, index) => [
        bounds.north - Math.floor(index / gridWidth) * (bounds.north - bounds.south) / (gridHeight - 1),
        bounds.west + (index % gridWidth) * (bounds.east - bounds.west) / (gridWidth - 1),
    ]);
}

function parseWind(record) {
    const { time, wind_speed_100m: speed, wind_direction_100m: direction } = record.current ?? {};
    if (record.current_units?.wind_speed_100m !== "m/s" || !Number.isFinite(speed) || speed < 0
        || !Number.isFinite(direction) || !Number.isFinite(time)) {
        throw new Error("Incomplete current wind data");
    }
    const angle = direction * Math.PI / 180;
    return { speed, time: time * 1000, x: -Math.sin(angle) * speed, y: Math.cos(angle) * speed };
}

export function useLiveWind(grid, sites) {
    const [feed, setFeed] = useState({ field: null, sites: null, time: null, failed: false });

    useEffect(() => {
        let controller;
        const coordinates = [...grid, ...sites.map(site => site.location)];
        const query = new URLSearchParams({
            latitude: coordinates.map(([lat]) => lat.toFixed(5)).join(","),
            longitude: coordinates.map(([, lon]) => lon.toFixed(5)).join(","),
            current: "wind_speed_100m,wind_direction_100m",
            wind_speed_unit: "ms",
            timeformat: "unixtime",
            cell_selection: "nearest",
        });

        async function refresh() {
            controller?.abort();
            const request = new AbortController();
            controller = request;
            const timeout = window.setTimeout(() => request.abort(), 15000);
            try {
                const response = await fetch(`https://api.open-meteo.com/v1/forecast?${query}`, { signal: request.signal });
                if (!response.ok) throw new Error(`Weather service returned ${response.status}`);
                const payload = await response.json();
                if (!Array.isArray(payload) || payload.length !== coordinates.length) throw new Error("Incomplete wind grid");
                const wind = payload.map(parseWind);
                if (controller === request) {
                    setFeed({ field: wind.slice(0, grid.length), sites: wind.slice(grid.length),
                        time: Math.min(...wind.map(point => point.time)), failed: false });
                }
            } catch {
                if (controller === request) setFeed(previous => ({ ...previous, failed: true }));
            } finally {
                window.clearTimeout(timeout);
            }
        }

        refresh();
        const timer = window.setInterval(refresh, refreshMs);
        return () => {
            window.clearInterval(timer);
            const active = controller;
            controller = undefined;
            active?.abort();
        };
    }, [grid, sites]);

    return feed;
}

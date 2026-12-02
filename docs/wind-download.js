"use strict";

function makeWindCsv({ locations, dates, speeds }) {
    const rows = ["date_utc,site_id,latitude,longitude,ground_elevation_m,wind_height_m,daily_mean_wind_speed_m_s"];
    dates.forEach((date, dayIndex) => {
        locations.forEach(([latitude, longitude, elevation], siteIndex) => {
            const speed = speeds[dayIndex][siteIndex];
            rows.push([date, siteIndex + 1, latitude, longitude, elevation ?? "", 100, speed ?? ""].join(","));
        });
    });
    return rows.join("\r\n") + "\r\n";
}

function saveWindCsv(csv, filename) {
    const file = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function downloadWindCsv(archive = window.windArchive, state = "nj") {
    const start = archive.dates[0].slice(0, 4);
    const end = archive.dates.at(-1).slice(0, 4);
    const period = start === end ? start : `${start}-${end}`;
    saveWindCsv(makeWindCsv(archive), `wind-catcher-${state}-daily-wind-${period}.csv`);
}

function downloadAnnualEstimates(locations, estimates) {
    const rows = ["year,site_id,latitude,longitude,turbine_mw,annual_generation_mwh,source"];
    for (const [year, generation] of Object.entries(estimates)) {
        locations.forEach(([lat, lon], index) => {
            rows.push([year, index + 1, lat, lon, 3, generation[index], "synthetic"].join(","));
        });
    }
    saveWindCsv(rows.join("\r\n") + "\r\n", "wind-catcher-ny-synthetic-annual-generation-2020-2023.csv");
}

for (const button of document.querySelectorAll("[data-wind-download]")) {
    button.addEventListener("click", () => downloadWindCsv());
}

import { expect, test } from "@playwright/test";

function windCsv(days) {
    const sites = [[40, -75], [40, -74], [41, -75], [41, -74]];
    const rows = ["date_utc,site_id,latitude,longitude,wind_height_m,daily_mean_wind_speed_m_s"];
    for (let day = 0; day < days; day++) {
        const date = new Date(Date.UTC(2024, 0, day + 1)).toISOString().slice(0, 10);
        sites.forEach(([latitude, longitude], index) => {
            rows.push([date, index + 1, latitude, longitude, 100, 8].join(","));
        });
    }
    return { name: "wind.csv", mimeType: "text/csv", buffer: Buffer.from(rows.join("\n")) };
}

async function submitWindCsv(page, days) {
    await page.getByLabel("Wind data file").setInputFiles(windCsv(days));
    await page.getByRole("button", { name: "Find candidate sites" }).click();
}

test("uploads a full year of wind data and estimates generation", async ({ page }) => {
    await page.goto("/?state=ny");
    await expect(page.getByRole("button", { name: /download/i })).toHaveText("Download model data");
    await expect(page.getByRole("link", { name: "Try your own data" })).toHaveCount(0);
    await page.goto("/docs/custom-data.html");
    await submitWindCsv(page, 366);

    await expect(page.getByRole("status")).toHaveText(/Scored \d+ locations using 4 sites from 2024-01-01 to 2024-12-31/);
    await expect(page.getByRole("heading", { name: "Recommended locations" })).toBeVisible();
    const rows = page.locator("#custom-wind-rows tr");
    await expect(rows).toHaveCount(5);
    const cells = rows.first().getByRole("cell");
    await expect(cells.nth(1)).toHaveText("8.00");
    // At 8 m/s the 3 MW turbine produces about 7,514 MWh over 8,784 hours.
    await expect(cells.nth(2)).toHaveText("7,514");
    await expect(cells.nth(3)).toHaveText("$375,683");
});

test("explains why a partial calendar year cannot be used", async ({ page }) => {
    await page.goto("/docs/custom-data.html");
    await submitWindCsv(page, 365);

    await expect(page.getByRole("status")).toHaveText(/Include complete calendar years/);
    await expect(page.getByRole("heading", { name: "Recommended locations" })).toBeHidden();
});

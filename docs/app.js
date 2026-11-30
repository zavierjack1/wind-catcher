"use strict";

const { locations, dates, speeds } = window.windArchive;
const element = id => document.getElementById(id);
const timeline = element("timeline");
const dateInput = element("date");
const locationInput = element("location");
const chart = element("chart");
const context = chart.getContext("2d");
const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });
const formatDate = date => dateFormat.format(new Date(date));
const coordinates = ([lat, lon]) => `${lat.toFixed(3)}° N, ${Math.abs(lon).toFixed(3)}° W`;
const firstDate = dates[0];
const lastDate = dates.at(-1);
const latitudes = locations.map(([lat]) => lat);
const longitudes = locations.map(([, lon]) => lon);
const minLat = Math.min(...latitudes);
const maxLat = Math.max(...latitudes);
const minLon = Math.min(...longitudes);
const maxLon = Math.max(...longitudes);
let day = Math.max(0, dates.indexOf("2024-03-15"));
let spot = Math.floor(locations.length / 2);

const markers = locations.map((location, index) => {
    const [lat, lon] = location;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "point";
    button.style.left = `${18 + (lon - minLon) / (maxLon - minLon) * 64}%`;
    button.style.top = `${8 + (maxLat - lat) / (maxLat - minLat) * 82}%`;
    button.addEventListener("click", () => {
        spot = index;
        render();
    });
    element("map").append(button);
    locationInput.add(new Option(`Spot ${index + 1} · ${coordinates(location)}`, index));
    return button;
});

function drawYear(year) {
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
    if (Number.isFinite(selected)) {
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

function render() {
    const date = dates[day];
    const year = date.slice(0, 4);
    const readings = speeds[day];
    const selected = readings[spot];
    timeline.value = day;
    timeline.setAttribute("aria-valuetext", formatDate(date));
    dateInput.value = date;
    locationInput.value = spot;
    element("speed").textContent = selected === null ? "—" : selected.toFixed(1);
    element("reading-date").textContent = formatDate(date);
    element("elevation").textContent = `${locations[spot][2]} m`;
    element("coords").textContent = coordinates(locations[spot]);
    element("chart-year").textContent = `Daily average in ${year} · m/s`;
    markers.forEach((button, index) => {
        const speed = readings[index];
        const strength = Math.min(1, speed / 12);
        const label = `Spot ${index + 1} · ${speed === null ? "No reading" : `${speed.toFixed(1)} m/s`}`;
        button.style.setProperty("--dot", speed === null ? "#c3cbc5" : `hsl(${83 + strength * 77} 46% ${88 - strength * 62}%)`);
        button.setAttribute("aria-label", label);
        button.setAttribute("aria-pressed", index === spot);
        button.title = label;
    });
    drawYear(year);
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
    render();
});
dateInput.addEventListener("change", () => {
    const index = dates.indexOf(dateInput.value);
    if (index >= 0) day = index;
    render();
});
locationInput.addEventListener("change", () => {
    spot = Number(locationInput.value);
    render();
});
render();

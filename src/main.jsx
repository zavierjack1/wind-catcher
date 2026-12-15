import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { estimatePayback, paybackLabel } from "./turbine-cost.js";
import { useGeographicPrediction } from "./use-geographic-prediction.js";
import { RegionalHome } from "./RegionalHome.jsx";
import { GenerationChart, YearChart } from "./Charts.jsx";
import {
    atlasContext, atlasStates, loadAtlas, useAtlas, formatDate, coordinates, factorDefinitions, factorKeys,
    defaultScenario, shoreLabel, wholeNumber, dollars, elevationLabel, percentileLabel,
} from "./atlas-model.js";

const page = path => (import.meta.env.DEV ? "/docs/" : "") + path;

function formatStats(stats, scenario) {
    const energy = stats ? stats.fullLoadHours * scenario.ratedPower : null;
    return {
        wind: Number.isFinite(stats?.wind) ? `${stats.wind.toFixed(1)} m/s` : "—",
        energy: energy === null ? "—" : `~${wholeNumber.format(energy)} MWh/yr`,
        revenue: energy === null ? "—" : `~${dollars.format(energy * scenario.pricePerMWh)}/yr`,
    };
}

function Stats({ stats, scenario, elevation }) {
    const { wind, energy, revenue } = formatStats(stats, scenario);
    return <>
        <div><dt>Average wind</dt><dd>{wind}</dd></div>
        {elevation !== undefined && <div><dt>Ground elevation</dt><dd>{elevation}</dd></div>}
        <div><dt>Annual generation</dt><dd>{energy}</dd></div>
        <div><dt>Gross annual revenue</dt><dd>{revenue}</dd></div>
    </>;
}

function ModelControls({ mask, model, onChange }) {
    const { id, annualEstimates } = useAtlas();
    const topPicks = window.windTopPickValidation?.[id]?.[mask];
    return <div className="model-controls">
        <fieldset className="factor-inputs">
            <legend>Model inputs</legend>
            {factorKeys.map((factor, index) => {
                const bit = 1 << index;
                return <label key={factor}><input type="checkbox" checked={Boolean(mask & bit)} disabled={mask === bit}
                    onChange={() => onChange(mask ^ bit)} /> {factorDefinitions[factor].label}{bit >= 16 ? " (5 km)" : ""}</label>;
            })}
        </fieldset>
        <p>{annualEstimates ? "Starts with New York’s highest-ranked inputs. The model trains on 2020–2024 annual generation and is checked against real 2024 data." : id === "ny" ? "Starts with New Jersey’s highest-ranked inputs, refitted on New York data." : "Starts with the model that ranks held-out sites best. Change any input to compare."}</p>
        <p id="generation-model-results" aria-live="polite">Held-out rank correlation: {model.correlation.toFixed(3)} · Average generation error: {wholeNumber.format(model.mae)} MWh/year (3 MW baseline)</p>
        {topPicks && <p aria-live="polite"><strong>{topPicks[0]} of {topPicks[1]} top picks</strong> were in the highest-generating 10% of their held-out region.
            <a className="inline-methodology" href={page("methodology.html#top-picks")}> How we checked</a></p>}
    </div>;
}

function WindMap({ mode, readings, spot, pin, sites, selectSpot, selectPin, plot, outlineRef, scenario, readSite }) {
    const { name, locations, width, height, project, outline, estimateAt } = useAtlas();
    const [view, setView] = useState({ zoom: 1, x: width / 2, y: height / 2 });
    const drag = useRef(null);
    const dragged = useRef(false);
    const viewWidth = width / view.zoom;
    const viewHeight = height / view.zoom;
    const left = view.x - viewWidth / 2;
    const top = view.y - viewHeight / 2;
    const position = (x, y) => ({
        left: `${(x - left) / viewWidth * 100}%`, top: `${(y - top) / viewHeight * 100}%`,
        visibility: x < left || x > left + viewWidth || y < top || y > top + viewHeight ? "hidden" : undefined,
    });
    function moveView(zoom, x, y) {
        const halfWidth = width / zoom / 2;
        const halfHeight = height / zoom / 2;
        setView({ zoom, x: Math.max(halfWidth, Math.min(width - halfWidth, x)),
            y: Math.max(halfHeight, Math.min(height - halfHeight, y)) });
        setHover(null);
    }
    const [hover, setHover] = useState(null);
    const map = useRef(null);
    const tooltip = useRef(null);
    const prediction = mode === "prediction";
    const wind = mode === "wind";
    useLayoutEffect(() => {
        if (!hover) return;
        const bounds = map.current.getBoundingClientRect();
        const point = hover.button.getBoundingClientRect();
        const x = (point.left + point.right) / 2 - bounds.left;
        const y = (point.top + point.bottom) / 2 - bounds.top;
        const { offsetWidth, offsetHeight } = tooltip.current;
        const right = bounds.width - offsetWidth - 8;
        const bottom = bounds.height - offsetHeight - 8;
        const left = x + 15 <= right ? x + 15 : x - offsetWidth - 15;
        const top = left < 8 ? (y + 15 <= bottom ? y + 15 : y - offsetHeight - 15) : y - offsetHeight / 2;
        tooltip.current.style.left = `${Math.max(8, Math.min(right, left))}px`;
        tooltip.current.style.top = `${Math.max(8, Math.min(bottom, top))}px`;
    }, [hover]);
    const highlight = (event, index) => setHover({ index, button: event.currentTarget });
    const clear = index => setHover(current => current?.index === index ? null : current);
    const hovered = hover && readSite(hover.index);

    return <div ref={map} className={`map${prediction ? " can-pin" : ""}`} role="group" aria-label={`Wind sample locations on a map of ${name}`}>
        <div className="map-navigation" aria-label="Map zoom">
            <button type="button" aria-label="Zoom in" disabled={view.zoom >= 6} onClick={() => moveView(Math.min(6, view.zoom * 1.5), view.x, view.y)}>+</button>
            <button type="button" aria-label="Zoom out" disabled={view.zoom <= 1} onClick={() => moveView(Math.max(1, view.zoom / 1.5), view.x, view.y)}>−</button>
            <button type="button" disabled={view.zoom <= 1} onClick={() => moveView(1, width / 2, height / 2)}>Reset</button>
        </div>
        <div ref={plot} className={`map-plot${view.zoom > 1 ? " zoomed-map" : ""}`} style={{ "--map-ratio": width / height }}
            onPointerDown={event => {
                dragged.current = false;
                if (view.zoom === 1 || event.button !== 0 || event.target.closest("button")) return;
                drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, view };
            }}
            onPointerMove={event => {
                const start = drag.current;
                if (start?.id !== event.pointerId) return;
                const dx = event.clientX - start.x;
                const dy = event.clientY - start.y;
                if (!dragged.current && Math.hypot(dx, dy) < 5) return;
                if (!dragged.current) event.currentTarget.setPointerCapture(event.pointerId);
                dragged.current = true;
                const bounds = event.currentTarget.getBoundingClientRect();
                moveView(start.view.zoom, start.view.x - dx * viewWidth / bounds.width, start.view.y - dy * viewHeight / bounds.height);
            }}
            onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
            onPointerLeave={() => { if (!dragged.current) drag.current = null; }}>
            <svg id="state-map" viewBox={`${left} ${top} ${viewWidth} ${viewHeight}`} aria-hidden="true">
                <path ref={outlineRef} id="state-outline" d={outline} onClick={event => {
                    if (!prediction || dragged.current) return;
                    const bounds = plot.current.getBoundingClientRect();
                    selectPin(estimateAt(left + (event.clientX - bounds.left) * viewWidth / bounds.width,
                        top + (event.clientY - bounds.top) * viewHeight / bounds.height));
                    setHover(null);
                }} />
            </svg>
            {pin && !pin.rank && <span className="custom-pin" aria-hidden="true" style={position(pin.x, pin.y)} />}
            {locations.map((location, index) => {
                const value = readings[index];
                const strength = Math.min(1, value / (wind ? 12 : 100));
                const label = `Spot ${index + 1} · ${value === null ? "No reading" : wind ? `${Number(value).toFixed(1)} m/s` : percentileLabel(Math.round(value))}`;
                const neighbor = pin?.neighbors.some(site => site.index === index);
                return <button key={index} className={`point${neighbor ? " neighbor" : ""}`} type="button"
                    style={{ ...position(...project(location)), "--dot": value === null ? "#c3cbc5" : `hsl(${83 + strength * 77} 46% ${88 - strength * 62}%)` }}
                    aria-label={label} aria-pressed={!pin && spot === index} aria-describedby={hover?.index === index ? "map-tooltip" : undefined}
                    onClick={() => selectSpot(index)}
                    onPointerEnter={event => { if (event.pointerType !== "touch") highlight(event, index); }}
                    onPointerLeave={event => { if (!event.currentTarget.matches(":focus-visible")) clear(index); }}
                    onFocus={event => { if (event.currentTarget.matches(":focus-visible")) highlight(event, index); }}
                    onBlur={() => clear(index)} onKeyDown={event => { if (event.key === "Escape") clear(index); }} />;
            })}
            {prediction && sites.map(site => <button key={site.rank} type="button" className="point recommended"
                style={position(site.x, site.y)} aria-pressed={pin === site} aria-label={`Recommendation ${site.rank} · ${coordinates(site.location)}`}
                title={`Recommendation ${site.rank} · ${coordinates(site.location)}`} onClick={() => { setHover(null); selectPin(site); }} />)}
        </div>
        <span className="north" aria-hidden="true">↑<br />N</span><span className="region" aria-hidden="true">{name.toUpperCase().split(" ").map(part => <span key={part} style={{ display: "block" }}>{part}</span>)}</span>
        <div className="legend"><span>{wind ? "0" : "Lower potential"}</span><i></i><span>{wind ? "12+ m/s" : "Higher potential"}</span></div>
        {hovered && <div className="map-tooltip" ref={tooltip} id="map-tooltip" role="tooltip">
            <strong>Spot {hover.index + 1}</strong><p>{hovered.period}</p>
            <dl><Stats stats={hovered.stats} scenario={scenario} elevation={elevationLabel(locations[hover.index][2])} /></dl>
            <p>Uses the turbine and price settings below the map.</p>
        </div>}
    </div>;
}

function CoordinatesEntry({ pin, onSubmit }) {
    const [error, setError] = useState("");
    return <details className="scenario coordinates-entry">
        <summary>Enter a location by coordinates</summary>
        <form key={pin?.location.join(",") ?? ""} onSubmit={event => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            setError(onSubmit(Number(values.get("lat")), -Math.abs(Number(values.get("lon")))));
        }}>
            <div className="scenario-fields">
                <label>Latitude (°N)<input name="lat" type="number" step="any" inputMode="decimal" placeholder="40.20" required defaultValue={pin?.location[0].toFixed(5)} /></label>
                <label>Longitude (°W)<input name="lon" type="number" step="any" inputMode="decimal" placeholder="74.60" required defaultValue={pin ? Math.abs(pin.location[1]).toFixed(5) : undefined} /></label>
            </div>
            <button type="submit" className="clear-pin">Estimate at coordinates</button>
            <p role="status">{error}</p>
        </form>
    </details>;
}

function SampleRank({ spot }) {
    const { longTermPrediction, longTermHistorical, locations, annualEstimates } = useAtlas();
    const estimated = Math.round(longTermPrediction.percentiles[spot]);
    const historical = Math.round(longTermHistorical.percentiles[spot]);
    return <section className="prediction" aria-label="Model estimate compared with historical wind">
        {[["Long-term model estimate", estimated, "model-rank"], [annualEstimates ? "2024 generation" : "Historical wind", historical, "archive-rank"]].map(([label, value, id]) =>
            <div key={id} className={id === "archive-rank" ? "rank-row historical" : "rank-row"}>
                <label htmlFor={id}>{label}</label><output>{percentileLabel(value)}</output><meter id={id} min="0" max="100" value={value} />
            </div>)}
        <p>Percentiles show how a site compares with the {locations.length} locations on the map.</p>
        <p aria-live="polite">{estimated === historical ? "The model and historical wind put this site at the same rank."
            : `The model ranked this site ${estimated > historical ? "higher" : "lower"} than the historical wind data did.`}</p>
        <details><summary>How the estimate works</summary>
            <p>{annualEstimates
                ? "The default model estimates annual generation using training sites outside this site’s region. The comparison uses generation estimated from real 2024 winds."
                : "This benchmark uses coordinates and elevation. Each site’s region was held out. The map averages the five yearly estimates and compares them with the historical average."}</p>
            <dl><div><dt>Estimated score</dt><dd>{longTermPrediction.scores[spot].toFixed(1)}</dd></div>
                <div><dt>Historical score</dt><dd>{longTermHistorical.scores[spot].toFixed(1)}</dd></div></dl>
        </details>
    </section>;
}

function Comparison({ saved, current, scenario, clear }) {
    const a = formatStats(saved.stats, scenario);
    const b = formatStats(current.stats, scenario);
    const difference = ((current.stats?.fullLoadHours ?? 0) - (saved.stats?.fullLoadHours ?? 0)) * scenario.ratedPower;
    let summary;
    if (saved.key === current.key) summary = "Select another dot or drop a new pin to compare sites.";
    else if (!current.stats) summary = "This location has insufficient wind data for comparison.";
    else if (!Math.round(Math.abs(difference))) summary = "The sites have about the same estimated annual generation.";
    else summary = `${difference > 0 ? "The current site" : "The saved site"} could generate about ${wholeNumber.format(Math.abs(difference))} MWh more per year, worth ${dollars.format(Math.abs(difference) * scenario.pricePerMWh)} in additional gross annual revenue at the selected price.`;
    const rows = [["Ground elevation", saved.elevation, current.elevation], ["Atlantic shore distance", saved.shore, current.shore],
        ["Average wind", a.wind, b.wind], ["Annual generation", a.energy, b.energy], ["Gross annual revenue", a.revenue, b.revenue]];
    return <section className="card site-comparison" aria-labelledby="comparison-title">
        <div className="card-top"><h2 id="comparison-title">Site comparison</h2><button type="button" className="clear-pin" onClick={clear}>Clear comparison</button></div>
        <p>Both sites use the same turbine size, sale price, and 2020–2024 wind archive.</p>
        <div className="comparison-table"><table>
            <thead><tr><th scope="col">Metric</th><th scope="col">{saved.name}</th><th scope="col">{current.name}</th></tr></thead>
            <tbody>{rows.map(([label, left, right]) => <tr key={label}><th scope="row">{label}</th><td>{left}</td><td>{right}</td></tr>)}</tbody>
        </table></div>
        <p id="comparison-result" role="status">{summary}</p>
    </section>;
}

function App({ setState }) {
    const { id, name, archive, locations, dates, speeds, firstDate, lastDate, comparisons, defaultMask, bestMask, averageNearestKm,
        transfer, recommendations, shoreDistances, project, annualSiteStats, annualScores, longTermPrediction,
        longTermSiteStats, archivePeriod, estimateAt, isSynthetic, annualEstimates } = useAtlas();
    const defaultDay = Math.max(0, dates.indexOf("2024-03-15"));
    const [mode, setMode] = useState("prediction");
    const [day, setDay] = useState(defaultDay);
    const [yearChoice, setYear] = useState(dates[defaultDay].slice(0, 4));
    const [spot, setSpot] = useState(Math.floor(locations.length / 2));
    const [mask, setMask] = useState(defaultMask);
    const [selection, setSelection] = useState({ rank: 1 });
    const [scenario, setScenario] = useState(defaultScenario);
    const [saved, setSaved] = useState(null);
    const plot = useRef(null);
    const outlineRef = useRef(null);
    const locationInput = useRef(null);
    const saveButton = useRef(null);
    const sites = useMemo(() => recommendations(mask), [mask]);
    const model = comparisons[mask];
    const prediction = mode === "prediction";
    const wind = mode === "wind";
    const pin = prediction && selection ? (selection.rank ? sites[selection.rank - 1] : selection) : null;
    const year = wind ? dates[day].slice(0, 4) : yearChoice;
    const simulated = !prediction && isSynthetic(year);
    const annual = prediction ? longTermPrediction : annualScores.get(year);
    const readings = wind ? speeds[day] : annual.percentiles;
    const value = wind ? readings[spot] : annual.scores[spot];
    const readSite = index => ({
        period: prediction ? `${archivePeriod} historical wind` : `${year} ${simulated ? "synthetic generation" : "historical wind"}`,
        stats: prediction ? longTermSiteStats[index] : annualSiteStats.get(year)[index],
    });
    const location = pin?.location ?? locations[spot];
    const stats = pin ? pin.stats : readSite(spot).stats;
    const payback = estimatePayback(stats?.fullLoadHours * scenario.ratedPower, scenario.ratedPower, scenario.pricePerMWh);
    const geographic = useGeographicPrediction(id, location, mask, Boolean(pin && !pin.rank));
    const elevation = elevationLabel(pin ? pin.elevation : location[2], Boolean(pin));
    const shore = shoreLabel(pin ? pin.shore : shoreDistances[spot]);
    const current = {
        name: pin ? pin.rank ? `Recommendation ${pin.rank}` : `Pin at ${coordinates(location)}` : `Spot ${spot + 1}`,
        stats, elevation, shore, key: pin ? location.join(",") : spot,
    };
    const selectSpot = index => { setSpot(index); setSelection(null); };
    const selectPin = site => setSelection(site.rank ? { rank: site.rank } : site);
    const changeDay = index => { setDay(index); setYear(dates[index].slice(0, 4)); };
    const changeModel = next => { setMask(next); if (selection?.rank) setSelection({ rank: 1 }); };
    const changeScenario = (event, field) => {
        if (!event.target.validity.valid) return;
        const value = event.target.valueAsNumber;
        setScenario(previous => ({ ...previous, [field]: value }));
    };

    return <>
        <header><div className="brand"><span className="pinwheel" aria-hidden="true">✿</span> Wind Catcher</div><a className="atlas-home-link" href={window.location.pathname}>← Live wind map</a></header>
        <main>
            <section className="intro">
                <div className="tag"><span></span> HISTORICAL WIND EXPLORER</div><h1>Catch the <em>wind.</em></h1>
                <p>Explore where a wind turbine could do well in {name}. Start with predicted sites between the archive dots, then compare them under the same turbine and sale price.</p>
                <div className="data-actions">
                    <button className="data-action" type="button" onClick={() => window.downloadWindCsv(archive, id)}>{id === "ny" ? "Download model data" : "Download raw model data (CSV)"}</button>
                    <a className="data-action" href={page("methodology.html")}>Methodology</a>
                </div>
            </section>
            <div className="dashboard">
                <section className="card map-card" aria-labelledby="map-title">
                    <div className="card-top"><div><h2 id="map-title">{prediction ? (annualEstimates ? "Modeled annual generation" : "Long-term wind-energy potential") : wind ? "Wind map" : "Wind-energy potential"}</h2>
                        <p>{wind ? "Daily average at 100 m above ground" : `${prediction && annualEstimates ? "2020–2024 training period" : prediction ? archivePeriod : year} · Darker dots rank higher for wind-energy potential.`}</p></div>
                        <div className="atlas-coverage">
                            <span className="pill">{locations.length} spots</span>
                            <span className="pill">Avg. nearest site: {averageNearestKm.toFixed(annualEstimates ? 2 : 1)} km</span>
                        </div></div>
                    <div className="view-controls atlas-view-controls"><label htmlFor="atlas-state">State</label>
                        <select id="atlas-state" value={id} onChange={event => setState(event.target.value)}>
                            {atlasStates.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                        </select>
                        <label htmlFor="map-view">Map view</label><select id="map-view" value={mode} onChange={event => setMode(event.target.value)}>
                        <option value="wind">Daily wind speed</option><option value="energy">Annual energy potential</option><option value="prediction">Model predictions</option>
                    </select></div>
                    {annualEstimates && <p className="map-instructions" role="status">{simulated
                        ? `${year} shows synthetic annual generation anchored to 2024.`
                        : wind ? "Daily wind is available for 2024." : "The model combines real 2024 generation with synthetic annual estimates for 2020–2023. Validation uses real 2024 at held-out sites."}</p>}
                    {!wind && <ModelControls mask={mask} model={model} onChange={changeModel} />}
                    {!wind && transfer && <div className="model-controls ny-transfer">
                        <p>New Jersey to New York comparison{annualEstimates ? " scored against 2024" : ""}.</p>
                        <p>New Jersey’s five inputs, refitted in New York: <strong>{comparisons[31].correlation.toFixed(3)}</strong> rank correlation · {wholeNumber.format(comparisons[31].mae)} MWh/year error.</p>
                        <p>New Jersey coefficients applied directly to New York: <strong>{transfer.correlation.toFixed(3)}</strong> · {wholeNumber.format(transfer.mae)} MWh/year error.</p>
                        {mask !== bestMask && <button type="button" className="data-action" onClick={() => changeModel(bestMask)}>Use New York’s best-ranked inputs</button>}
                    </div>}
                    {prediction && <p className="map-instructions">Pick model inputs to move the stars. Click inside {name} or enter coordinates for a nearby-wind estimate.</p>}
                    <WindMap key={mode} {...{ mode, readings, spot, pin, sites, selectSpot, selectPin, plot, outlineRef, scenario, readSite }} />
                    {prediction && <section className="recommendations" aria-labelledby="recommendations-title">
                        <h2 id="recommendations-title"><span aria-hidden="true">★</span> Recommended sites</h2>
                        <p>Five unsampled locations ranked by predicted annual generation for the checked model inputs.</p>
                        <ol>{sites.map(site => <li key={site.rank}><button type="button" aria-label={`Recommendation ${site.rank} · ${coordinates(site.location)}`}
                            aria-pressed={pin === site} onClick={() => selectPin(site)}>Site {site.rank}</button></li>)}</ol>
                    </section>}
                    {wind && <div className="timeline"><div className="timeline-head"><label htmlFor="timeline">Explore by date</label>
                        <input aria-label="Choose a date" type="date" min={firstDate} max={lastDate} value={dates[day]} onChange={event => {
                            const index = dates.indexOf(event.target.value); if (index >= 0) changeDay(index);
                        }} /></div>
                        <input id="timeline" type="range" min="0" max={dates.length - 1} value={day} aria-valuetext={formatDate(dates[day])} onChange={event => changeDay(Number(event.target.value))} />
                        <div className="range-labels"><span>{formatDate(firstDate)}</span><span>{formatDate(lastDate)}</span></div>
                    </div>}
                    {mode === "energy" && <>
                        <div className="view-controls" id="annual-controls"><label htmlFor="energy-year">Year</label>
                            <select id="energy-year" value={yearChoice} onChange={event => setYear(event.target.value)}>{[...annualSiteStats.keys()].sort().map(y => <option key={y} value={y}>{y}{isSynthetic(y) ? " · Synthetic" : ""}</option>)}</select></div>
                        <GenerationChart year={year} mask={mask} model={model} spot={spot} ratedPower={scenario.ratedPower} onSelect={selectSpot} />
                    </>}
                    {prediction && <CoordinatesEntry pin={pin} onSubmit={(latitude, longitude) => {
                        const [x, y] = project([latitude, longitude]);
                        if (!outlineRef.current.isPointInFill(new DOMPoint(x, y))) return `Enter coordinates inside the ${name} outline.`;
                        selectPin(estimateAt(x, y));
                        return "";
                    }} />}
                    <details className="scenario" open><summary>Turbine and electricity price</summary>
                        <div className="scenario-fields">
                            <label>Turbine size (MW)<input type="number" min="0.1" max="30" step="0.1" required defaultValue={scenario.ratedPower}
                                onChange={event => changeScenario(event, "ratedPower")} onBlur={event => { if (!event.target.validity.valid) event.target.value = scenario.ratedPower; }} /></label>
                            <label>Sale price ($/MWh)<input type="number" min="0" max="1000" step="0.01" required defaultValue={scenario.pricePerMWh}
                                onChange={event => changeScenario(event, "pricePerMWh")} onBlur={event => { if (!event.target.validity.valid) event.target.value = scenario.pricePerMWh; }} /></label>
                        </div><p>One turbine. Gross revenue is before costs and losses.</p>
                        <p>Cost recovery assumes installation today, $1,968/kW installed, and $43/kW per year to operate. It excludes financing.
                            <a className="inline-methodology" href={page("methodology.html#economics")}> Cost assumptions</a></p>
                    </details>
                </section>
                <aside className="side">
                    <section className="card details">
                        <div className="card-top"><h2>{pin?.rank ? `Recommendation ${pin.rank} · New site` : pin ? "Pinned location estimate" : "Selected spot"}</h2>
                            <span className="spot-icon" aria-hidden="true">{pin?.rank ? "★" : "◎"}</span></div>
                        <label className="visually-hidden" htmlFor="location">Sample location</label>
                        <select ref={locationInput} id="location" value={pin ? "" : spot} onChange={event => selectSpot(Number(event.target.value))}>
                            <option value="" disabled>Select a sampled spot</option>
                            {locations.map((site, index) => <option value={index} key={index}>Spot {index + 1} · {coordinates(site)}</option>)}
                        </select>
                        {!prediction && <><div className="reading"><strong>{value === null ? "—" : value.toFixed(1)}</strong> <span>{wind ? "m/s" : annualEstimates ? "full-load hours" : "potential score"}</span></div>
                            <p>{wind ? formatDate(dates[day]) : value === null ? year : `${year}${simulated ? " synthetic" : ""} · ${percentileLabel(Math.round(readings[spot]))}`}</p>
                            {!wind && !annualEstimates && <p>Higher scores indicate more wind-energy potential. The score is based on daily wind speed at 100 m.</p>}</>}
                        {prediction && !pin && <SampleRank spot={spot} />}
                        {pin && <><p aria-live="polite">{pin.rank
                            ? "The selected geographic model estimates annual generation directly from the checked inputs."
                            : `Wind predicted from nearby archive spots ${pin.neighbors.map(site => site.index + 1).join(", ")}. Closer spots count more.`}</p>
                            <button className="clear-pin" type="button" onClick={() => { setSelection(null); locationInput.current.focus(); }}>Clear pin</button></>}
                        <dl aria-label="Turbine estimates" aria-live="polite">
                            <Stats stats={stats} scenario={scenario} />
                            {!wind && <div><dt>Estimated cost recovery</dt><dd>{paybackLabel(payback)}</dd></div>}
                        </dl>
                        {geographic && <p aria-live="polite"><strong>Geographic model</strong> · {geographic.loading
                            ? "Estimating…" : geographic.unavailable ? "Unavailable for this pin."
                            : `${wholeNumber.format(geographic.fullLoadHours * scenario.ratedPower)} MWh/yr · ${dollars.format(geographic.fullLoadHours * scenario.ratedPower * scenario.pricePerMWh)} gross/yr`}</p>}
                        <p>{pin?.rank && annualEstimates ? "2020–2024 model estimate" : pin
                            ? `${archivePeriod} ${pin.rank ? "geographic model estimate" : "estimate from nearby sites"}` : readSite(spot).period}</p>
                        <p>{simulated ? "Generation scales with the turbine size below the map." : "Estimates use daily mean winds at 100 m and the turbine settings below the map."}</p>
                        {prediction && <button ref={saveButton} className="clear-pin" type="button" disabled={!stats || saved?.key === current.key}
                            onClick={() => setSaved(current)}>{saved ? "Replace comparison site" : "Save as comparison site"}</button>}
                        <dl><div><dt>Ground elevation</dt><dd>{elevation}</dd></div><div><dt>Atlantic shore distance</dt><dd>{shore}</dd></div><div><dt>Coordinates</dt><dd>{coordinates(location)}</dd></div></dl>
                    </section>
                    {!prediction && !simulated && <YearChart year={year} day={day} spot={spot} highlight={wind} />}
                </aside>
            </div>
            {prediction && saved && <Comparison saved={saved} current={current} scenario={scenario} clear={() => { setSaved(null); requestAnimationFrame(() => saveButton.current?.focus()); }} />}
            <footer>Weather data from the <a href="https://open-meteo.com/">Open-Meteo</a> historical archive · Daily averages in UTC · <a href="https://www.census.gov/geographies/mapping-files/2025/geo/carto-boundary-file.html">State boundary from the U.S. Census Bureau</a> · <a href="https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer">Pin elevation from USGS 3DEP</a></footer>
        </main>
    </>;
}

function WindCatcher() {
    const [state, setState] = useState(() => {
        const requested = new URLSearchParams(window.location.search).get("state");
        return atlasStates.some(region => region.id === requested) ? requested : null;
    });
    const atlas = useMemo(() => state && loadAtlas(state), [state]);
    if (!atlas) return <RegionalHome />;
    const selectState = next => {
        const url = new URL(window.location.href);
        url.searchParams.set("state", next);
        if (url.protocol !== "file:") window.history.replaceState(null, "", url.href);
        setState(next);
    };
    return <atlasContext.Provider value={atlas}><App key={state} setState={selectState} /></atlasContext.Provider>;
}

createRoot(document.getElementById("root")).render(<WindCatcher />);

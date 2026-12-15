import { useEffect, useMemo, useState } from "react";
import { atlasStates, coordinates, defaultScenario, dollars, loadAtlas, wholeNumber } from "./atlas-model.js";
import { maxWindAgeMs, useLiveWind, windGrid } from "./live-wind.js";
import { estimatePayback, paybackLabel } from "./turbine-cost.js";
import { useGeographicPrediction } from "./use-geographic-prediction.js";
import { WindParticles } from "./WindParticles.jsx";

const mapWidth = 880;
const price = defaultScenario.pricePerMWh;
const ratedPower = defaultScenario.ratedPower;
const sitesPerState = 2;
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function buildRegion() {
    const states = atlasStates.map(({ id, label }) => ({ ...loadAtlas(id), label }));
    const coastline = states.flatMap(state => state.boundary.flat());
    const longitudes = coastline.map(([lon]) => lon);
    const latitudes = coastline.map(([, lat]) => lat);
    const bounds = {
        west: Math.min(...longitudes) - .35, east: Math.max(...longitudes) + 1.25,
        south: Math.min(...latitudes) - .23, north: Math.max(...latitudes) + .22,
    };
    const longitudeScale = Math.cos((bounds.north + bounds.south) / 2 * Math.PI / 180);
    const scale = mapWidth / ((bounds.east - bounds.west) * longitudeScale);
    const height = Math.round((bounds.north - bounds.south) * scale);
    const project = ([lat, lon]) => [
        (lon - bounds.west) / (bounds.east - bounds.west) * mapWidth,
        (bounds.north - lat) / (bounds.north - bounds.south) * height,
    ];
    const unproject = (x, y) => [
        bounds.north - y / height * (bounds.north - bounds.south),
        bounds.west + x / mapWidth * (bounds.east - bounds.west),
    ];

    const regions = states.map(atlas => {
        const mask = atlas.bestMask ?? atlas.defaultMask;
        const outline = atlas.boundary.map(ring => "M" + ring.map(([lon, lat]) =>
            project([lat, lon]).map(value => value.toFixed(1)).join(",")).join("L") + "Z").join(" ");
        return { atlas, outline, mask, model: atlas.comparisons[mask], sites: atlas.recommendations(mask).slice(0, sitesPerState) };
    });
    const sites = regions.flatMap(region => region.sites.map(site => ({ ...site, region })));
    return { regions, sites, height, project, unproject, grid: windGrid(bounds) };
}

function useRevenue(feed) {
    const [session, setSession] = useState(() => ({ total: 0, now: Date.now() }));
    const { sites, time } = feed;
    const rate = sites ? sites.reduce((sum, wind) => sum + turbineModel.powerFraction(wind.speed) * ratedPower * price, 0) : null;

    useEffect(() => {
        let previous = Date.now();
        function tick() {
            const now = Date.now();
            const duration = rate === null ? 0 : Math.max(0, Math.min(now, time + maxWindAgeMs) - previous);
            previous = now;
            setSession(current => ({ total: current.total + duration / 3600000 * (rate ?? 0), now }));
        }
        const timer = window.setInterval(tick, 750);
        return () => window.clearInterval(timer);
    }, [rate, time]);

    return { ...session, rate, fresh: time !== null && session.now - time <= maxWindAgeMs };
}

export function RegionalHome() {
    const map = useMemo(buildRegion, []);
    const { regions, sites, grid, height, project, unproject } = map;
    const feed = useLiveWind(grid, sites);
    const session = useRevenue(feed);
    const [selected, setSelected] = useState(sites[0]);
    const [paused, setPaused] = useState(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
    const siteWind = session.fresh ? feed.sites[sites.indexOf(selected)] : null;
    const annual = selected.stats?.fullLoadHours * ratedPower;
    const payback = estimatePayback(annual, ratedPower, price);
    const [pinX, pinY] = project(selected.location);
    const { atlas } = selected.region;
    const geographic = useGeographicPrediction(atlas.id, selected.location, selected.region.mask, !selected.rank);

    function pin(region, event) {
        const svg = event.currentTarget.ownerSVGElement;
        const bounds = svg.getBoundingClientRect();
        const location = unproject((event.clientX - bounds.left) / bounds.width * mapWidth,
            (event.clientY - bounds.top) / bounds.height * height);
        const estimate = region.atlas.estimateAt(...region.atlas.project(location));
        setSelected({ ...estimate, region });
    }

    function showOnMap(site) {
        setSelected(site);
        const marker = document.getElementById(`regional-${site.region.atlas.id}-${site.rank}`);
        marker?.focus();
    }

    const windLabel = session.fresh ? feed.failed ? "Last available wind" : "Current wind"
        : feed.failed || feed.time ? "Current wind unavailable" : "Loading current wind";
    return <>
        <header><div className="brand"><span className="pinwheel" aria-hidden="true">✿</span> Wind Catcher</div>
            <a className="atlas-home-link" href="?state=nj">Explore the atlas →</a></header>
        <main className="regional">
            <section className="intro">
                <div className="tag"><span aria-hidden="true"></span> MACHINE LEARNING FOR WIND ENERGY</div>
                <h1>Wind over the <em>Northeast.</em></h1>
                <p>Wind Catcher uses historical wind data to estimate turbine generation at known sites. We train a linear regression
                    model for each state to rank new sites using factors like elevation, land cover, and distance to shore.</p>
                <p>See how much power the recommended sites could produce in the wind right now.</p>
            </section>
            <div className="regional-grid">
                <section className="regional-map card" aria-label="Northeast wind and modeled turbine sites"
                    style={{ aspectRatio: `${mapWidth} / ${height}` }}>
                    <svg viewBox={`0 0 ${mapWidth} ${height}`} preserveAspectRatio="none" aria-hidden="true">
                        {regions.map(region => <path key={region.atlas.id} d={region.outline}
                            className={selected.region === region ? "active" : ""} onClick={event => pin(region, event)} />)}
                        {regions.map(({ atlas: state }) => {
                            const [x, y] = project(state.label);
                            return <text key={state.id} x={x} y={y}>{state.id === "ct" ? "CT" : state.name.toUpperCase()}</text>;
                        })}
                    </svg>
                    <WindParticles field={session.fresh ? feed.field : null} paused={paused} width={mapWidth} height={height} />
                    <span className="regional-wind-status" role="status">{session.fresh && <span aria-hidden="true">● </span>}{windLabel}</span>
                    {session.fresh && <span className="regional-wind-key">Streaks show wind direction</span>}
                    {session.fresh && <button className="regional-pause data-action" type="button" onClick={() => setPaused(value => !value)}>
                        {paused ? "Play wind" : "Pause wind"}</button>}
                    {!selected.rank && <span className="regional-pin" aria-hidden="true" style={{ left: `${pinX / mapWidth * 100}%`, top: `${pinY / height * 100}%` }} />}
                    {sites.map(site => {
                        const { id, name } = site.region.atlas;
                        const [x, y] = project(site.location);
                        return <button key={`${id}-${site.rank}`} id={`regional-${id}-${site.rank}`}
                            style={{ left: `${x / mapWidth * 100}%`, top: `${y / height * 100}%` }} type="button" className="regional-star"
                            aria-pressed={selected === site} aria-label={`${name} recommended site ${site.rank}`}
                            onClick={() => setSelected(site)}>★</button>;
                    })}
                </section>
                <aside className="card regional-summary">
                    <h2>Estimated gross revenue this session</h2>
                    <div className="regional-total">{feed.time === null ? "—" : currency.format(session.total)}</div>
                    <p>{session.fresh ? `${sites.length} turbines · ${currency.format(session.rate)}/hour at current winds`
                        : "Live revenue updates when current wind is available."}</p>
                    {session.fresh && <p>Wind at 100 m · {new Date(feed.time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} local</p>}
                    <div className="regional-site">
                        <p>{atlas.name} · {coordinates(selected.location)}</p>
                        <h3>{selected.rank ? `Recommended site ${selected.rank}` : "Pinned location"}</h3>
                        <dl>
                            {selected.rank && <div><dt>Current estimated output</dt><dd>{siteWind ? `${(ratedPower * turbineModel.powerFraction(siteWind.speed)).toFixed(2)} MW` : "—"}</dd></div>}
                            {!selected.rank && <div><dt>Average wind</dt><dd>{Number.isFinite(selected.stats?.wind) ? `${selected.stats.wind.toFixed(1)} m/s` : "—"}</dd></div>}
                            <div><dt>Modeled annual generation</dt><dd>{Number.isFinite(annual) ? `${wholeNumber.format(annual)} MWh` : "—"}</dd></div>
                            <div><dt>Annual gross revenue</dt><dd>{Number.isFinite(annual) ? dollars.format(annual * price) : "—"}</dd></div>
                            <div><dt>Estimated cost recovery</dt><dd>{paybackLabel(payback)}</dd></div>
                        </dl>
                        {geographic && <p aria-live="polite"><strong>Geographic model</strong> · {geographic.loading
                            ? "Estimating…" : geographic.unavailable ? "Unavailable for this pin."
                            : `${wholeNumber.format(geographic.fullLoadHours * ratedPower)} MWh/year`}</p>}
                        <p>Sale price {dollars.format(price)}/MWh · Installed today · <a className="inline-methodology"
                            href={import.meta.env.DEV ? "/docs/methodology.html#economics" : "methodology.html#economics"}>Cost assumptions</a></p>
                        <p>{selected.rank ? "Annual estimate from the state’s best tested model."
                            : `${atlas.archivePeriod} estimate from the four nearest archive sites.`}</p>
                    </div>
                    <p>Select a star or click inside a state to estimate a new location.</p>
                </aside>
            </div>
            <section aria-labelledby="regional-state-title">
                <div className="regional-section-heading"><h2 id="regional-state-title">Wind-energy potential by state</h2>
                    <p>One {ratedPower} MW turbine per site · {dollars.format(price)}/MWh</p></div>
                <div className="regional-cards">{regions.map(region => {
                    const { atlas: stateAtlas, model } = region;
                    const site = sites.find(item => item.region === region);
                    const energy = site.stats.fullLoadHours * ratedPower;
                    const sitePayback = estimatePayback(energy, ratedPower, price);
                    return <article className="card regional-state" key={stateAtlas.id}>
                        <div className="regional-state-top"><h3>{stateAtlas.name}</h3><span>{stateAtlas.locations.length} sample sites</span></div>
                        <p>Top recommended site</p>
                        <div className="regional-numbers"><div><strong>{wholeNumber.format(energy)}</strong><span>MWh/year</span></div>
                            <div><strong>{dollars.format(energy * price)}</strong><span>gross/year</span></div>
                            <div><strong>{paybackLabel(sitePayback)}</strong><span>estimated cost recovery</span></div></div>
                        <p>Held-out rank {model.correlation.toFixed(3)} · {stateAtlas.averageNearestKm.toFixed(2)} km avg. spacing</p>
                        <div className="regional-actions"><button type="button" className="data-action" onClick={() => showOnMap(site)}>Show on map</button>
                            <a className="data-action" href={`?state=${stateAtlas.id}`}>Explore model →</a></div>
                    </article>;
                })}</div>
            </section>
            <footer>Current wind from <a href="https://open-meteo.com/">Open-Meteo</a> · Gross revenue before costs · <a href={import.meta.env.DEV ? "/docs/methodology.html" : "methodology.html"}>Methodology</a></footer>
        </main>
    </>;
}

import { Fragment, useState } from "react";
import { useAtlas, factorDefinitions, factorKeys, wholeNumber } from "./atlas-model.js";

const coverLabels = { water: "Open water", forest: "Forest", developed: "Developed land", wetland: "Wetland", open: "Open land" };

export function GenerationChart({ year, mask, model, spot, ratedPower, onSelect }) {
    const { id, locations, shoreDistances, geography, annualSiteStats, archivePeriod, shoreCorrelation, name, isSynthetic } = useAtlas();
    const methodologySection = { nj: "factor-ranking", ny: "new-york", ct: "connecticut" }[id];
    const factors = model.ranking.length ? model.ranking
        : [{ factor: factorKeys[Math.log2(mask)] }];
    const [selectedFactor, setFactor] = useState("elevation");
    const [cover, setCover] = useState("water");
    const factorKey = factors.some(({factor}) => factor === selectedFactor) ? selectedFactor : factors[0].factor;
    const { label: factorLabel, unit, step, coordinate } = factorDefinitions[factorKey];
    const label = factorKey === "landCover" ? coverLabels[cover] + " within 5 km" : factorLabel;
    const points = locations.flatMap((location, index) => {
        const site = geography[index];
        const values = { shore: shoreDistances[index], relativeElevation: site.relative_elevation, landCover: site.land_cover[cover] };
        const factor = values[factorKey] ?? (coordinate === 1 ? -location[coordinate] : location[coordinate]);
        const stats = annualSiteStats.get(year)[index];
        return Number.isFinite(factor) && stats ? [{ index, factor, energy: stats.fullLoadHours * ratedPower }] : [];
    });
    const selected = points.find(point => point.index === spot);
    const factorStart = Math.floor(Math.min(...points.map(({factor}) => factor)) / step) * step;
    const factorEnd = Math.max(factorStart + step, Math.ceil(Math.max(...points.map(({factor}) => factor)) / step) * step);
    const maxEnergy = Math.max(1, ...points.map(({energy}) => energy));
    const magnitude = 10 ** Math.floor(Math.log10(maxEnergy / 4));
    const energyStep = Math.ceil(maxEnergy / (4 * magnitude)) * magnitude;
    const x = value => 76 + (value - factorStart) / (factorEnd - factorStart) * 365;
    const y = value => 211 - value / (energyStep * 4) * 197;
    const factorTicks = Array.from({ length: Math.round((factorEnd - factorStart) / step) + 1 }, (_, i) => factorStart + i * step);
    const formatFactor = value => `${Number(value.toFixed(3))} ${unit}`;
    return <section className="elevation-chart" aria-labelledby="elevation-chart-title">
        <h2 id="elevation-chart-title">What predicts annual generation?</h2>
        <p>Each combination is tested on the same held-out {name} regions from {archivePeriod}.</p>
        {model.ranking.length > 0 && <p>Each number is the change in rank correlation from including that input alongside the other checked inputs.</p>}
        <ol className="factor-ranking">{factors.map(({ factor, impact }) =>
            <li key={factor}><button type="button" className="data-action" aria-pressed={factor === factorKey} onClick={() => setFactor(factor)}>
                {factorDefinitions[factor].label}{impact === undefined ? "" : ` · ${impact >= 0 ? "+" : "−"}${Math.abs(impact).toFixed(3)}`}
            </button></li>)}
        </ol>
        <p>Shore distance had a {shoreCorrelation.toFixed(2)} rank correlation with estimated generation in {name}. <a href={`${import.meta.env.DEV ? "/docs/" : ""}methodology.html#${methodologySection}`}>How the factors were ranked</a></p>
        {factorKey === "landCover" && <div className="view-controls">
            <label htmlFor="land-cover-class">Land cover to chart</label>
            <select id="land-cover-class" value={cover} onChange={event => setCover(event.target.value)}>
                {Object.entries(coverLabels).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
        </div>}
        <p id="elevation-chart-period">{year}{isSynthetic(year) ? " synthetic generation" : ""} · {ratedPower} MW example turbine · One dot per site</p>
        <svg id="elevation-chart" viewBox="0 0 460 260" role="img" aria-labelledby="elevation-chart-title" aria-describedby="elevation-chart-period elevation-chart-selection">
            <g id="elevation-chart-grid" aria-hidden="true">
                {[0, 1, 2, 3, 4].map(tick => {
                    const energy = energyStep * tick;
                    return <g key={tick}><line x1="76" x2="441" y1={y(energy)} y2={y(energy)} />
                        <text x="68" y={y(energy)} textAnchor="end" dominantBaseline="middle">{wholeNumber.format(energy)}</text></g>;
                })}
                {factorTicks.map(tick => <g key={tick}><line x1={x(tick)} x2={x(tick)} y1="14" y2="211" />
                    <text x={x(tick)} y="231" textAnchor="middle">{tick}</text></g>)}
            </g>
            <g aria-hidden="true">{[...points.filter(point => point !== selected), ...(selected ? [selected] : [])].map(({ index, factor, energy }) =>
                <circle key={index} cx={x(factor)} cy={y(energy)} r={index === spot ? 6 : 4}
                    className={index === spot ? "elevation-mark selected" : "elevation-mark"} onClick={() => onSelect(index)}>
                    <title>{`Spot ${index + 1} · ${formatFactor(factor)} · ${wholeNumber.format(energy)} MWh/year`}</title>
                </circle>)}</g>
            <text className="axis-title" x="250" y="254" textAnchor="middle">{label} ({unit})</text>
            <text className="axis-title" x="16" y="112" textAnchor="middle" transform="rotate(-90 16 112)">Generation (MWh/year)</text>
        </svg>
        <p id="elevation-chart-selection" aria-live="polite">{selected
            ? `Spot ${spot + 1} · ${label}: ${formatFactor(selected.factor)} · ~${wholeNumber.format(selected.energy)} MWh/year`
            : `Spot ${spot + 1} has no estimate for ${year}.`}</p>
    </section>;
}

export function YearChart({ year, day, spot, highlight }) {
    const { dates, speeds } = useAtlas();
    const start = dates.indexOf(`${year}-01-01`);
    const end = dates.indexOf(`${year}-12-31`);
    const values = speeds.slice(start, end + 1).map(row => row[spot]);
    const available = values.filter(Number.isFinite);
    const peak = Math.max(0, ...available);
    const ceiling = Math.max(12, Math.ceil(peak / 4) * 4);
    const x = i => 48 + (i / Math.max(1, values.length - 1)) * 538;
    const y = value => 204 - value / ceiling * 190;
    const path = values.map((value, index) => Number.isFinite(value)
        ? `${Number.isFinite(values[index - 1]) ? "L" : "M"}${x(index)},${y(value)}` : "").join(" ");
    const selected = values[day - start];
    const summary = available.length
        ? `Year average ${(available.reduce((sum, value) => sum + value, 0) / available.length).toFixed(1)} m/s · Peak day ${peak.toFixed(1)} m/s`
        : "No readings for this year";
    return <section className="card seasonal">
        <h2>Through the year</h2><p>Daily average in {year} · m/s</p>
        <svg className="year-chart" viewBox="0 0 600 216" role="img" aria-label={`Daily wind speed in ${year}. ${summary}.`}>
            {[0, 1, 2, 3].map(i => <Fragment key={i}><line x1="48" x2="586" y1={y(i * ceiling / 3)} y2={y(i * ceiling / 3)} stroke="#dbe5d6" strokeWidth="2" />
                <text y={y(i * ceiling / 3)} dominantBaseline="middle" fill="#53655c" fontSize="22">{Number((i * ceiling / 3).toFixed(1))}</text></Fragment>)}
            <path d={path} fill="none" stroke="#287858" strokeWidth="2.5" />
            {highlight && Number.isFinite(selected) && <circle cx={x(day - start)} cy={y(selected)} r="6" fill="#1b5d45" />}
        </svg>
        <div className="months"><span>Jan</span><span>Apr</span><span>Jul</span><span>Oct</span><span>Dec</span></div>
        <p>{summary}</p>
    </section>;
}

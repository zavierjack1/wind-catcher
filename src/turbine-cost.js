// NREL 2024 Cost of Wind Energy Review, representative utility-scale land-based
// plant. Costs are in 2023 dollars. https://www.nrel.gov/docs/fy25osti/91775.pdf#page=31
const installedCostPerKw = 1968;
const annualOperatingCostPerKw = 43;
const millisecondsPerYear = 365.2425 * 24 * 60 * 60 * 1000;

export function estimatePayback(annualGeneration, ratedPower, salePrice, start = Date.now()) {
    if (!Number.isFinite(annualGeneration)) return null;
    const kilowatts = ratedPower * 1000;
    const annualNetRevenue = annualGeneration * salePrice - annualOperatingCostPerKw * kilowatts;
    if (annualNetRevenue <= 0) return { years: Infinity, year: null };
    const years = installedCostPerKw * kilowatts / annualNetRevenue;
    const year = years <= 1000 ? new Date(start + years * millisecondsPerYear).getFullYear() : null;
    return { years, year };
}

export function paybackLabel(payback) {
    if (!payback) return "—";
    if (payback.years === Infinity) return "No payback";
    if (payback.year === null) return "Over 1,000 years";
    const duration = payback.years < 1 ? "under 1 year" : `~${Math.round(payback.years)} years`;
    return `${duration} (${payback.year})`;
}

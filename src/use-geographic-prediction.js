import { useEffect, useState } from "react";

export function useGeographicPrediction(state, location, mask, enabled) {
    const [lat, lon] = location ?? [];
    const url = enabled && location && window.location.protocol !== "file:"
        ? "/api/predict?" + new URLSearchParams({ state, lat, lon, mask })
        : null;
    const [result, setResult] = useState(null);

    useEffect(() => {
        if (!url) return;
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 5000);
        let active = true;

        async function request() {
            try {
                const response = await fetch(url, { signal: controller.signal });
                if (!response.ok) throw new Error("Prediction is unavailable");
                const { fullLoadHours } = await response.json();
                if (!Number.isFinite(fullLoadHours)) throw new Error("Invalid prediction");
                if (active) setResult({ url, fullLoadHours });
            } catch {
                if (active) setResult({ url, unavailable: true });
            } finally {
                window.clearTimeout(timeout);
            }
        }

        request();
        return () => {
            active = false;
            window.clearTimeout(timeout);
            controller.abort();
        };
    }, [url]);

    if (!url) return null;
    return result?.url === url ? result : { loading: true };
}

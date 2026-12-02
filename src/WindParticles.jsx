import { useEffect, useRef } from "react";
import { gridHeight, gridWidth } from "./live-wind.js";

function vector(field, x, y, key) {
    const col = x * (gridWidth - 1);
    const row = y * (gridHeight - 1);
    const i = Math.min(Math.floor(col), gridWidth - 2);
    const j = Math.min(Math.floor(row), gridHeight - 2);
    const dx = col - i;
    const dy = row - j;
    const offset = j * gridWidth + i;
    const north = field[offset][key] * (1 - dx) + field[offset + 1][key] * dx;
    const south = field[offset + gridWidth][key] * (1 - dx) + field[offset + gridWidth + 1][key] * dx;
    return north * (1 - dy) + south * dy;
}

export function WindParticles({ field, paused, width, height }) {
    const canvas = useRef(null);
    const transition = useRef(null);
    const available = Boolean(field);
    const stillField = paused ? field : null;

    useEffect(() => {
        transition.current = { from: transition.current?.to, to: field, start: performance.now() };
    }, [field]);

    useEffect(() => {
        const context = canvas.current.getContext("2d");
        if (!context) return;
        const columns = 31;
        const rows = Math.max(12, Math.round(columns * height / width));
        const particles = Array.from({ length: columns * rows }, (_, index) => ({
            x: ((index % columns) + .22 + Math.random() * .56) / columns,
            y: (Math.floor(index / columns) + .22 + Math.random() * .56) / rows,
            phase: Math.random(),
            life: 1.25 + Math.random() * .7,
            opacity: .48 + Math.random() * .32,
        }));
        if (!available) {
            context.clearRect(0, 0, width, height);
            return;
        }

        let previous = performance.now();
        let frame;
        let elapsed = 0;
        function draw(now) {
            const dt = Math.min(.05, Math.max(0, (now - previous) / 1000));
            previous = now;
            if (!paused) elapsed += dt;
            context.clearRect(0, 0, width, height);
            const { from, to, start } = transition.current;
            if (!to) return;
            const blend = from && to ? Math.min(1, Math.max(0, (now - start) / 2200)) : 1;
            for (const particle of particles) {
                const { x, y, opacity, phase, life } = particle;
                let vx = vector(to, x, y, "x");
                let vy = vector(to, x, y, "y");
                if (blend < 1) {
                    vx = vx * blend + vector(from, x, y, "x") * (1 - blend);
                    vy = vy * blend + vector(from, x, y, "y") * (1 - blend);
                }
                const speed = Math.hypot(vx, vy);
                if (speed < .15) continue;
                const directionX = vx / speed;
                const directionY = vy / speed;
                const length = 15 + Math.min(speed, 16) * 1.8;
                const drift = 20 + Math.min(speed, 20) * 5;
                const progress = (phase + elapsed / life) % 1;
                const travel = (progress - .5) * drift * life;
                const px = x * width + directionX * travel;
                const py = y * height + directionY * travel;
                if (px < 0 || py < 0 || px > width || py > height) continue;
                const edge = Math.min(px, width - px, py, height - py);
                const fade = Math.min(1, progress * 6, (1 - progress) * 6, edge / 10);
                const midX = px - directionX * length * .42;
                const midY = py - directionY * length * .42;
                context.lineCap = "round";
                context.beginPath();
                context.moveTo(px - directionX * length, py - directionY * length);
                context.lineTo(midX, midY);
                context.strokeStyle = `rgba(24, 116, 100, ${opacity * fade * .4})`;
                context.lineWidth = 1.3;
                context.stroke();
                context.beginPath();
                context.moveTo(midX, midY);
                context.lineTo(px, py);
                context.strokeStyle = `rgba(16, 97, 85, ${opacity * fade})`;
                context.lineWidth = 1.8;
                context.stroke();
            }
            if (!paused) frame = requestAnimationFrame(draw);
        }
        frame = requestAnimationFrame(draw);
        return () => cancelAnimationFrame(frame);
    }, [available, paused, stillField, width, height]);

    return <canvas ref={canvas} width={width} height={height} aria-hidden="true" />;
}

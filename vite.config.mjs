import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
    define: { "process.env.NODE_ENV": JSON.stringify(mode === "production" ? "production" : "development") },
    esbuild: { jsx: "automatic" },
    build: {
        lib: {
            entry: "src/main.jsx",
            name: "WindCatcher",
            formats: ["iife"],
            fileName: () => "atlas.js",
        },
        outDir: "docs",
        emptyOutDir: false,
    },
}));

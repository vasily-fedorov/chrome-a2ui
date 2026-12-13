import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "dist",
    emptyOutDir: false,
    target: "chrome114",
    minify: false,
    cssCodeSplit: false,
    lib: {
      entry: resolve(import.meta.dirname, "src/content.tsx"),
      formats: ["iife"],
      name: "A2uiViewer",
      fileName: () => "content.js",
    },
    rollupOptions: { output: { extend: true } },
  },
});

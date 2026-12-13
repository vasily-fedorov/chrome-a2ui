import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  build: {
    outDir: "dist",
    emptyOutDir: false,
    target: "chrome114",
    minify: false,
    lib: {
      entry: resolve(import.meta.dirname, "src/background.ts"),
      formats: ["es"],
      fileName: () => "background.js",
    },
  },
});

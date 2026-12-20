import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Exclude maplibre-gl v6 (native ESM) from Vite dep pre-bundling so its worker URL resolves cleanly.
export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    exclude: ["maplibre-gl"],
  },
});

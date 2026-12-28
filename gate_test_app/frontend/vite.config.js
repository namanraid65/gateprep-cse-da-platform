import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    // Keep Vite JS/CSS bundles separate from backend question-diagram images served at /assets/*
    assetsDir: "static",
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (id.includes("recharts") || id.includes("d3-") || id.includes("victory-vendor")) {
            return "vendor-recharts";
          }
          if (id.includes("katex")) return "vendor-katex";
          if (id.includes("dompurify")) return "vendor-sanitize";
          if (id.includes("lucide-react")) return "vendor-icons";
          if (id.includes("react-router") || id.includes("/react/") || id.includes("/react-dom/")) {
            return "vendor-react";
          }
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:5000",
        changeOrigin: true,
      },
      "/assets": {
        target: "http://127.0.0.1:5000",
        changeOrigin: true,
      },
    },
  },
});

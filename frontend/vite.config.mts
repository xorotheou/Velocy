import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "./",
  plugins: [react()],

  // Dev server only (npm run dev)
  server: {
    host: true,
    port: Number(process.env.VELOCY45_FRONTEND_PORT || "9444"),
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${process.env.VELOCY45_BACKEND_PORT || "9443"}`,
        changeOrigin: true,
      },
    },
  },

  build: {
    outDir: "dist",
    sourcemap: false,
  },
});

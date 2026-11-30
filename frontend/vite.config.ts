import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

// In development, /api is proxied to the FastAPI backend, so no CORS setup is needed.
// In production set VITE_API_BASE_URL to the deployed backend URL.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  server: {
    port: 5173,
    proxy: {
      "/api": process.env.BACKEND_URL ?? "http://127.0.0.1:8000",
      "/health": process.env.BACKEND_URL ?? "http://127.0.0.1:8000",
    },
  },
  preview: { port: 4173 },
});

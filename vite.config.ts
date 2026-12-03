/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5273,
    strictPort: true,
    // Local only. `netlify dev` (port 8898) runs the server process, but there
    // it answers every path, so the app is opened on Vite's port and /api is
    // forwarded. In production Netlify routes /api/* to the server itself.
    proxy: {
      "/api": { target: "http://localhost:8898", ws: true },
    },
  },
  build: { target: "es2022", sourcemap: false },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});

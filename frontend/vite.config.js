import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://vitejs.dev/config/
// Env files: `npm run dev` loads .env.development, `npm run build` loads
// .env.production. The app calls the backend at VITE_API_URL directly (see
// src/utils/api.js), so no dev-server proxy is needed.
export default defineConfig({
  plugins: [react()],
  server: {
    // The backend's CORS default (FRONTEND_URL) expects this port.
    port: 5173,
  },

  // Unit/component tests (`npm test`), run by Vitest with the same plugins
  // as the app. jsdom gives the tests a browser-like `document`.
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.js"],
    include: ["src/**/*.test.{js,jsx}"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.{js,jsx}"],
      exclude: ["src/test/**", "src/**/*.test.{js,jsx}", "src/main.jsx"],
      reporter: ["text-summary", "lcov"],
    },
  },
});

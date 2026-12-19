// End-to-end tests: a real browser drives the real frontend, which talks to
// the real backend. Firebase is replaced by its local emulators (started by
// `npm test`, see package.json) and Judge0 by a small stub, so the tests need
// no credentials and never touch real data.
const { defineConfig, devices } = require("@playwright/test");
const {
  PROJECT_ID,
  FRONTEND_URL,
  BACKEND_URL,
  JUDGE0_STUB_URL,
  AUTH_EMULATOR,
  FIRESTORE_EMULATOR,
} = require("./support/config");

const CI = Boolean(process.env.CI);
const port = (url) => new URL(url).port;

module.exports = defineConfig({
  testDir: "./tests",
  globalSetup: require.resolve("./support/global-setup"),

  // The tests share one set of emulators; running them one at a time keeps
  // them independent of each other's timing.
  workers: 1,
  fullyParallel: false,
  forbidOnly: CI, // a stray test.only must not silently skip the rest in CI
  retries: CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },

  reporter: CI
    ? [["github"], ["html", { open: "never" }]]
    : [["list"], ["html", { open: "never" }]],

  use: {
    baseURL: FRONTEND_URL,
    // Kept only when a test fails: open with `npm run report`.
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },

  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],

  // Playwright starts these before the tests and stops them afterwards.
  webServer: [
    {
      name: "Judge0 stub",
      command: "node support/judge0-stub.js",
      url: `${JUDGE0_STUB_URL}/health`,
      env: { JUDGE0_STUB_PORT: port(JUDGE0_STUB_URL) },
      reuseExistingServer: !CI,
    },
    {
      name: "Backend",
      command: "node src/server.js",
      cwd: "../backend",
      url: `${BACKEND_URL}/health`,
      env: {
        PORT: port(BACKEND_URL),
        FRONTEND_URL,
        GCLOUD_PROJECT: PROJECT_ID,
        FIRESTORE_EMULATOR_HOST: FIRESTORE_EMULATOR,
        FIREBASE_AUTH_EMULATOR_HOST: AUTH_EMULATOR,
        JUDGE0_API_URL: JUDGE0_STUB_URL,
        RAPIDAPI_KEY: "e2e-fake-key",
      },
      reuseExistingServer: !CI,
    },
    {
      // The production build (what users get), in its own folder so it
      // never overwrites frontend/dist. `--mode e2e` keeps Vite from loading
      // .env.production; the values below are used instead.
      name: "Frontend",
      command: `npx vite build --mode e2e --outDir dist-e2e && npx vite preview --mode e2e --outDir dist-e2e --port ${port(FRONTEND_URL)} --strictPort`,
      cwd: "../frontend",
      url: FRONTEND_URL,
      timeout: 180_000,
      env: {
        VITE_USE_FIREBASE_EMULATORS: "true",
        VITE_API_URL: BACKEND_URL,
        VITE_FIREBASE_API_KEY: "demo-api-key",
        VITE_FIREBASE_AUTH_DOMAIN: `${PROJECT_ID}.firebaseapp.com`,
        VITE_FIREBASE_PROJECT_ID: PROJECT_ID,
        VITE_FIREBASE_STORAGE_BUCKET: `${PROJECT_ID}.appspot.com`,
        VITE_FIREBASE_MESSAGING_SENDER_ID: "0",
        VITE_FIREBASE_APP_ID: "1:0:web:0",
        VITE_FIREBASE_MEASUREMENT_ID: "",
      },
      reuseExistingServer: !CI,
    },
  ],
});

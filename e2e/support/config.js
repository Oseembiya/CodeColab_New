// Ports and ids shared by playwright.config.js, the global setup and the
// tests. They differ from the development ports (5173, 3001), so the tests
// can run while `npm run dev` is running.
const PROJECT_ID = "demo-codecolab"; // "demo-" ids only exist in the emulators

module.exports = {
  PROJECT_ID,
  FRONTEND_URL: "http://localhost:5174",
  BACKEND_URL: "http://localhost:3101",
  JUDGE0_STUB_URL: "http://127.0.0.1:3102",
  AUTH_EMULATOR: "127.0.0.1:9099",
  FIRESTORE_EMULATOR: "127.0.0.1:8080",
};

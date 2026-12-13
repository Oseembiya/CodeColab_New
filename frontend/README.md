# CodeColab frontend

React 18 + Vite 7 single-page app for CodeColab.

## Run it

```bash
npm install
cp .env.example .env.development   # Firebase web config + backend URL
npm run dev                        # http://localhost:5173
```

The backend must be running too (see [../backend/README.md](../backend/README.md)).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server with hot reload (reads `.env.development`) |
| `npm run build` | Production build into `dist/` (reads `.env.production`) |
| `npm run preview` | Serve `dist/` locally |
| `npm run lint` | ESLint; fails on any warning |
| `npm test` | Unit and component tests (Vitest + React Testing Library) |
| `npm run test:watch` | The same, re-running on every save |
| `npm run test:coverage` | Tests with a coverage report in `coverage/` |

## Layout

| Path | Purpose |
| --- | --- |
| `src/main.jsx`, `src/App.jsx` | Bootstrap, providers and routes |
| `src/contexts/` | `Auth`, `Socket`, `Session`, `UserMetrics` providers and their `use…` hooks |
| `src/utils/api.js` | `API_BASE_URL`, plus `apiClient` (adds the Firebase token) and `publicApiClient` |
| `src/services/firebase.js` | Firebase web SDK setup (`auth`, `db`, `storage`); uses the emulators when `VITE_USE_FIREBASE_EMULATORS=true` (end-to-end tests only) |
| `src/utils/languages.js` | Supported languages (same ids as the backend) |
| `src/test/setup.js` | Test setup: DOM matchers, cleanup, and a stand-in for `services/firebase.js` |
| `src/**/*.test.jsx` | Tests, next to the file they test |
| `src/pages/` | One component per route (`SessionRefactored.jsx` is the shared editor) |
| `src/components/` | `Session/` editor UI, `VideoChat`, `ParticipantsList`, `layout/Sidebar` |
| `src/styles/` | CSS per page/component |

How to lint, write and run tests, and test the API by hand:
[../docs/DEVELOPMENT.md](../docs/DEVELOPMENT.md).

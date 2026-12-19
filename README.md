# CodeColab

CodeColab is a real-time collaborative coding platform. Signed-in users create
coding sessions. Everyone in a session shares one code editor, a whiteboard and
video chat, and can run code in the browser through Judge0.

## Features

- **Live sessions:** create a public or private session. Join a public one from the list, or a private one with its 6-character code.
- **Shared code editor:** Monaco editor; changes sync through Socket.IO and are saved to Firestore.
- **Code execution:** JavaScript, Python, Java, C++ and more, run by Judge0 through the backend.
- **Shared whiteboard:** Fabric.js canvas; strokes sync to everyone in the session.
- **Video chat:** peer-to-peer WebRTC through PeerJS.
- **Coding challenges:** the host picks a challenge and it appears for everyone.
- **Profile and metrics:** per-user stats (sessions, collaborations, lines of code, hours), counted by the server, and live platform stats on the dashboard.
- **Try without an account:** a standalone editor and whiteboard at `/demo`.

## Architecture at a glance

```text
Browser (React + Vite, hosted on Netlify)
  │  Firebase Auth (email/password, Google, GitHub)   -> ID token
  │  REST  /api/*      Authorization: Bearer <ID token>
  │  Socket.IO         handshake auth: { token }
  ▼
Backend (Express + Socket.IO, hosted on Render)
  │  verifies every token with the Firebase Admin SDK
  ├─ Firestore (sessions, userStats, users, platformMetrics)
  └─ Judge0 on RapidAPI (code execution; key stays on the server)
```

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Quick start

Requirements: **Node.js 22.12+** (24.11.0 recommended, see `.nvmrc`), a Firebase project with
Authentication and Firestore enabled, and (optionally) a RapidAPI key for
Judge0.

```bash
# 1. Backend
cd backend
npm install
cp .env.example .env.development   # then fill in the values
npm run dev                   # http://localhost:3001

# 2. Frontend (second terminal)
cd frontend
npm install
cp .env.example .env.development   # then fill in the values
npm run dev                        # http://localhost:5173
```

Open <http://localhost:5173> and sign up.

## Environment variables

Each app has exactly **two** real env files, `.env.development` and
`.env.production`, both git-ignored. A committed `.env.example` in each app
documents every variable. Don't create a plain `.env`: in the frontend, Vite
would load it in production builds too.

| File | What it holds |
| --- | --- |
| [backend/.env.example](backend/.env.example) | Firebase Admin credentials, `PORT`, `FRONTEND_URL` (CORS), `RAPIDAPI_KEY`, `JUDGE0_API_URL` |
| [frontend/.env.example](frontend/.env.example) | Firebase web config (`VITE_FIREBASE_*`), `VITE_API_URL` (the backend URL) |

| Command | Reads |
| --- | --- |
| backend `npm run dev`, `npm run start:dev` | `backend/.env.development` |
| backend `npm run start:prod` | `backend/.env.production` |
| backend `npm start` (Render) | no file: Render's environment settings |
| frontend `npm run dev` | `frontend/.env.development` |
| frontend `npm run build` | `frontend/.env.production` (in CI: workflow env/secrets) |

> Anything named `VITE_*` ends up in the public JavaScript bundle. Secrets such
> as the RapidAPI key must only ever be set on the backend.

## Scripts

| Where | Command | What it does |
| --- | --- | --- |
| root | `npm run format` | Format all code with Prettier (run `npm install` in the root once first) |
| root | `npm run format:check` | Check the formatting without changing anything (CI runs this) |
| backend | `npm run dev` | Start with auto-restart (nodemon), reading `.env.development` |
| backend | `npm start` | Start for production (`node src/server.js`) |
| backend | `npm run start:dev` / `start:prod` | Start using `.env.development` / `.env.production` |
| backend | `npm run lint` | ESLint over `src/` and `scripts/` |
| backend | `npm run migrate` | Convert old Firestore documents (dry run unless `-- --apply`) |
| backend | `npm test` | Unit and integration tests (Jest); `npm run test:coverage` adds coverage |
| frontend | `npm run dev` | Vite dev server with hot reload |
| frontend | `npm run build` | Production build into `frontend/dist` |
| frontend | `npm run preview` | Serve the built `dist/` locally |
| frontend | `npm run lint` | ESLint; fails on any warning |
| frontend | `npm test` | Unit and component tests (Vitest); `npm run test:watch` while coding |
| e2e | `npm test` | End-to-end tests in a real browser against Firebase emulators (needs Java 21+) |
| e2e | `npm run test:rules` | Firestore and Storage security rules tests |

How to use ESLint and Prettier, the tests, CI/CD, manual API testing, the data migration and the Firestore rules: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Deployment

- **Backend on Render.** Root directory `backend`, build `npm install`, start `npm start`. Set the same variables as `backend/.env.example` in Render's Environment tab, with `FRONTEND_URL` set to the Netlify URL.
- **Frontend on Netlify.** Netlify is connected to the repository and builds `main` itself (base `frontend`, build `npm run build`, publish `dist`). If you add the `NETLIFY_AUTH_TOKEN` and `NETLIFY_SITE_ID` secrets, the deploy workflow builds and uploads `frontend/dist` instead; turn off Netlify's own builds then. [netlify.toml](netlify.toml) holds cache headers and redirects: `/api/*` and `/socket.io/*` are proxied to Render, and everything else falls back to `index.html`. The `VITE_*` values come from GitHub secrets in the workflow (or from Netlify's environment settings).
- **GitHub Actions.** `ci.yml` checks the formatting, lints, tests (unit, integration, end-to-end, security rules) and builds every push and pull request. `deploy.yml` runs all of CI on `main` and only then deploys the rules, Render (deploy hook) and Netlify, followed by a health check. Dependabot proposes dependency updates weekly.

## Project structure

```text
CodeColab/
├── backend/
│   └── src/
│       ├── server.js          # entry point: HTTP server + Socket.IO + shutdown
│       ├── app.js             # Express app (middleware, routes, error handler)
│       ├── config/            # firebase.js (Admin SDK), languages.js
│       ├── middleware/auth.js # verifies the Bearer ID token -> req.user
│       ├── models/            # the only code that reads/writes Firestore
│       ├── routes/            # sessions, metrics, codeExecution
│       └── socket/            # handlers.js (real-time events), notify.js
│   └── scripts/migrate-data.js  # one-off data migration
├── frontend/
│   └── src/
│       ├── main.jsx, App.jsx  # bootstrap + routes
│       ├── contexts/          # Auth, Socket, Session, UserMetrics providers
│       ├── pages/             # one file per route
│       ├── components/        # session/ (editor UI), VideoChat, Sidebar, ...
│       ├── services/firebase.js
│       ├── utils/api.js       # the single place the backend URL + axios clients live
│       ├── utils/languages.js # supported languages (matches the backend list)
│       └── styles/
├── e2e/                       # Playwright end-to-end + security rules tests
├── docs/                      # architecture, development guide, change log
├── firestore.rules, storage.rules, firebase.json   # security rules (deploy by hand)
├── netlify.toml
├── package.json, .prettierrc.json, .editorconfig   # code formatting for the whole repository
└── .github/workflows/         # CI + deploy
```

## Tech stack

React 18, Vite 7, React Router 7, Monaco Editor, Fabric.js 5, PeerJS,
Socket.IO 4, Express 4, Firebase (Auth + Firestore, Admin SDK), Judge0.

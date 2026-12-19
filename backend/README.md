# CodeColab backend

Express REST API and Socket.IO server for CodeColab. It verifies Firebase ID
tokens, stores data in Firestore, and runs code through Judge0.

## Run it

```bash
npm install
cp .env.example .env.development   # fill in Firebase Admin credentials (see comments)
npm run dev                        # http://localhost:3001, restarts on file changes
```

Check that it is up: <http://localhost:3001/health>.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with nodemon (reads `.env.development`) |
| `npm start` | Production start: `node src/server.js`, no env file (Render sets the variables) |
| `npm run start:dev` / `npm run start:prod` | Start once with `.env.development` / `.env.production` |
| `npm run lint` | ESLint over `src/`, `scripts/` and `tests/` |
| `npm test` | All unit and integration tests (Jest) |
| `npm run test:unit` / `test:integration` | One level only |
| `npm run test:coverage` | Tests with a coverage report in `coverage/` |
| `npm run migrate` | Convert old Firestore documents to the current model: dry run by default, `-- --apply` to write, `-- --apply --cleanup` to delete old fields. See [../docs/DEVELOPMENT.md](../docs/DEVELOPMENT.md#7-database-migration-and-security-rules). |

## Layout

| Path | Purpose |
| --- | --- |
| `src/server.js` | Entry point: HTTP server, Socket.IO, graceful shutdown |
| `src/app.js` | Express app: CORS, JSON, routes, 404 and error handlers (no `listen`, so tests can import it) |
| `src/config/firebase.js` | Firebase Admin SDK; exits early with a clear message if credentials are missing |
| `src/config/languages.js` | Supported languages and their Judge0 ids; `normalizeLanguage()` |
| `src/models/` | The only code that reads or writes Firestore: `sessions`, `userStats`, `platformMetrics`. `createModels({ db, FieldValue })` builds them (tests can pass a fake database). |
| `src/middleware/auth.js` | `authenticateUser`: verifies `Authorization: Bearer <ID token>` and sets `req.user` |
| `src/routes/sessions.js` | `/api/sessions`: create, list, join, end, resolve join codes |
| `src/routes/metrics.js` | `/api/metrics`: the caller's stats (read-only) |
| `src/routes/codeExecution.js` | `/api/code/execute`: Judge0 proxy (rate limited) |
| `src/socket/handlers.js` | All real-time events, and the server-side stats counting; `setupSocketHandlers(io, { models, auth })` |
| `src/socket/notify.js` | Tells clients that a session ended (used by the REST route) |
| `scripts/migrate-data.js` | One-off data migration (see `npm run migrate`) |
| `tests/unit/` | Models, validation, languages, auth middleware, notifications, migration |
| `tests/integration/` | The REST API through Express (supertest) and real Socket.IO connections |
| `tests/helpers/` | In-memory Firestore fake and the `config/firebase` mock |

Environment variables are documented in [.env.example](.env.example). The API
and socket event reference is in [../docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md).

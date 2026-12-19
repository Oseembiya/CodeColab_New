# Development guide

How to run, check and debug CodeColab locally. For setup from scratch, see the
[README](../README.md).

## 1. Running the app

You need two terminals:

```bash
# Terminal 1: backend on http://localhost:3001
cd backend
npm run dev

# Terminal 2: frontend on http://localhost:5173
cd frontend
npm run dev
```

- `npm run dev` in `backend/` uses **nodemon**, which restarts the server whenever a file in `src/` changes. It reads `backend/.env.development`.
- `npm run dev` in `frontend/` uses **Vite**: the page updates as soon as you save a file. It reads `frontend/.env.development`. `npm run build` reads `frontend/.env.production`.
- If the backend has no Firebase credentials it **stops immediately** with a message saying which variables are missing. This is intentional: a server that starts and then fails on its first database call is harder to debug.

Quick health check: open <http://localhost:3001/health>. You should see
`{"status":"UP","timestamp":"..."}`.

## 2. Code style: ESLint and Prettier

### What ESLint is

ESLint is a **static analysis** tool. It reads your code without running it
and reports patterns that are bugs, or are likely to become bugs. Examples it
catches in this project:

| Rule | What it catches | Example from this codebase |
| --- | --- | --- |
| `no-unused-vars` | Variables and imports nothing uses | Unused icons, `React` imports, the dead `isDrawing` state |
| `react-hooks/exhaustive-deps` | A `useEffect`/`useCallback` that uses a value missing from its dependency list, so it runs with a **stale** value | Whiteboard brush changes rebuilt the whole canvas; the code listener used an old `language` |
| `react-hooks/rules-of-hooks` | Hooks called conditionally or in loops | |
| `no-case-declarations` | `const` inside a `switch` case leaking into the other cases | Whiteboard tool switch |
| `react/no-unescaped-entities` | A raw `'` or `"` in JSX text | VideoChat message |
| `react-refresh/only-export-components` | Files that export components *and* other values, which breaks hot reload | `VideoChat.jsx` exported helpers, now in `utils/videoChatState.js` |

Linting is different from **formatting** (spaces, quotes, commas), which is
Prettier's job; see [below](#formatting-with-prettier). Prettier changes how
code looks; ESLint finds problems in what the code does.

### Running ESLint

```bash
cd frontend
npm run lint            # check everything; exits with code 1 on ANY warning

cd backend
npm run lint            # check src/ and scripts/
```

Auto-fix the problems ESLint knows how to fix safely (such as unused disable comments and some formatting rules):

```bash
npx eslint . --fix      # in frontend/
npx eslint src scripts --fix    # in backend/
```

Check a single file:

```bash
npx eslint src/pages/Whiteboard.jsx
```

Most `exhaustive-deps` warnings **cannot** be auto-fixed: you have to decide
what the right fix is. The usual options:

1. **Add the missing dependency** if the effect really should re-run when it changes.
2. **Wrap a function in `useCallback`** so that it keeps the same identity between renders and can safely be a dependency (for example `requestWhiteboardState`, `refreshMetrics`).
3. **Move constants outside the component** if they never change (for example `predefinedChallenges`).
4. **Use a ref** for values a long-lived listener must read but must not cause re-subscription (for example `languageRef`, `peersRef`).
5. As a last resort, `// eslint-disable-next-line react-hooks/exhaustive-deps` **with a comment explaining why**. The few remaining ones are "run once on mount" effects. The `lint` script uses `--report-unused-disable-directives`, so a disable comment that is no longer needed is itself an error.

### ESLint configuration

| File | Notes |
| --- | --- |
| `frontend/.eslintrc.cjs` | `eslint:recommended` + React + React Hooks + react-refresh. `react/prop-types` is off (no PropTypes in this project). `src/contexts/**` and `main.jsx` may export hooks next to providers. |
| `backend/.eslintrc.cjs` | `eslint:recommended` for Node (CommonJS). |

Both use ESLint 8 and the legacy `.eslintrc` format. ESLint 9 uses
`eslint.config.js` ("flat config"); migrating is listed as tech debt in
[CHANGES.md](CHANGES.md).

**Editor integration:** install the VS Code "ESLint" extension to see problems
as you type.

### Formatting with Prettier

All code in the repository has one style, and Prettier applies it, so nobody
has to format by hand. It is installed once, in the repository root:

```bash
npm install            # in the root, the first time only
npm run format         # format everything
npm run format:check   # only check; exits with code 1 if a file needs formatting
```

CI runs `format:check`, so run `npm run format` before you commit. Better:
install the VS Code "Prettier" extension and turn on "Format On Save".

| File | What it decides |
| --- | --- |
| `.prettierrc.json` | The style: 80 columns, semicolons, double quotes, trailing commas |
| `.prettierignore` | What is left alone: lockfiles, and Markdown (Prettier pads tables until they are unreadable) |
| `.editorconfig` | Indentation, line endings and final newline, for editors without Prettier |
| `.gitattributes` | LF line endings on every computer, Windows included |

### Names

- React components and pages: `PascalCase.jsx`, named after the component they export (`LiveSessions.jsx`). A page's CSS file has the same name (`ResetPassword` shares `Login.css`, and the standalone pages share `Session.css` and `Whiteboard.css`).
- Everything else (`utils/`, `services/`, backend files): `camelCase.js`.
- Folders: lowercase (`components/session/`).

Match upper and lower case exactly in imports. Windows does not care, but the
Linux machines that run CI do.

## 3. Building

```bash
cd frontend
npm run build          # production build -> dist/
npm run preview        # serve dist/ on http://localhost:4173
```

Vite warns that the main chunk is over 500 kB (Monaco and Fabric are large).
This is a warning, not an error; see the tech-debt list.

## 4. Testing

CodeColab has three levels of automated tests. Each level catches mistakes
the others cannot, and the lower levels are much faster, so most tests live
there.

| Level | What it checks | Tools | Where | Time |
| --- | --- | --- | --- | --- |
| **Unit** | One function or module on its own: validation, models, a React component | Jest (backend), Vitest + React Testing Library (frontend) | `backend/tests/unit`, `frontend/src/**/*.test.jsx` | seconds |
| **Integration** | Several real parts together: HTTP requests through Express, routes, middleware and models; real Socket.IO connections | Jest + supertest + socket.io-client | `backend/tests/integration` | seconds |
| **End-to-end** | The whole app as a user sees it: a real browser, frontend, backend and (emulated) Firebase | Playwright, Firebase emulators | `e2e/tests` | about a minute |
| **Security rules** | What a browser may read/write in Firestore and Storage | `@firebase/rules-unit-testing` | `e2e/rules` | seconds |

### Running them

```bash
cd backend
npm test                    # all backend tests
npm run test:unit           # only unit tests
npm run test:integration    # only integration tests
npm run test:coverage       # with a coverage report (coverage/lcov-report/index.html)
npx jest tests/unit/sessionModel.test.js   # one file
npx jest -t "private session"              # tests whose name matches

cd frontend
npm test                    # all frontend tests, once
npm run test:watch          # re-runs the affected tests whenever you save
npm run test:coverage

cd e2e                      # needs Java 21+ (25 recommended), see e2e/README.md
npm test                    # end-to-end tests (starts emulators and servers itself)
npm run test:rules          # Firestore and Storage rules tests
```

### How the tests avoid real services

- **Firebase (backend tests).** `backend/tests/helpers/fakeFirestore.js` is an in-memory database with the same API the models use. Tests that load the Express app swap `src/config/firebase.js` for it with `jest.mock`; the socket tests pass it in directly, because `setupSocketHandlers(io, { models, auth })` accepts them. Tokens are fake too: `token-alice` signs in as `alice`.
- **Firebase (frontend tests).** `frontend/src/test/setup.js` replaces `services/firebase.js` for every test; tests replace the contexts and `utils/api.js` they need with `vi.mock`.
- **Firebase (end-to-end tests).** The Firebase emulators, with the demo project `demo-codecolab`. The backend only enters emulator mode when the emulator variables are set **and** the project id starts with `demo-`, so it can never reach real data that way.
- **Judge0.** Mocked with `jest.mock("axios")` in the backend tests, and replaced by `e2e/support/judge0-stub.js` end-to-end. No test ever uses the RapidAPI quota.

### Writing tests

- Test **behaviour**, not implementation: "a non-owner gets 403", not "`findById` was called".
- One reason to fail per test, and a name that says what should happen.
- Frontend: find elements the way a user would (`getByRole("button", { name: "Run Code" })`, `getByLabel`), not by CSS class.
- When you fix a bug, first write a test that fails because of it.

## 5. Continuous integration and deployment

### CI (`.github/workflows/ci.yml`)

Runs on every push to a branch other than `main`, on every pull request into
`main`, and as the first step of every deploy.

| Job | Steps |
| --- | --- |
| Formatting | `npm ci` (root) → `npm run format:check` |
| Backend | `npm ci` → lint → unit + integration tests with coverage |
| Frontend | `npm ci` → lint → unit + component tests with coverage → production build |
| End-to-end and security rules | only after the backend and frontend jobs pass: Java 25, emulators (cached), Chromium → rules tests → Playwright tests |

Coverage reports and, for failed end-to-end tests, screenshots, videos and
traces are uploaded as **artifacts** on the run's page (kept 7 days).

Run the same checks locally before pushing:

```bash
npm ci && npm run format:check
(cd backend && npm ci && npm run lint && npm test) && \
(cd frontend && npm ci && npm run lint && npm test && npm run build)
(cd e2e && npm ci && npm run test:rules && npm test)   # needs Java
```

**Node version.** CI and deploy use the exact version in `.nvmrc`, which is also
the version used for development. It is exact on purpose: each Node version
brings its own npm, npm versions disagree about which optional packages belong
in `package-lock.json`, and `npm ci` then stops with
`Missing: ... from lock file`. When you upgrade Node on your computer, put the
new version (`node -v`) in `.nvmrc` and run `npm install` in the root,
`backend/`, `frontend/` and `e2e/` in the same commit.

### Deploy (`.github/workflows/deploy.yml`)

On every push to `main` (or manually from the Actions tab):

1. **The whole CI workflow runs first.** If any test fails, nothing is deployed.
2. Then, in parallel:
   - **Rules:** `firestore.rules` and `storage.rules` are deployed with `firebase deploy`, if the `FIREBASE_DEPLOY_SERVICE_ACCOUNT` secret is set (otherwise skipped with a warning).
   - **Backend:** Render's deploy hook is called, if the `RENDER_DEPLOY_HOOK` secret is set.
   - **Frontend:** built with the production secrets and deployed to Netlify, if `NETLIFY_AUTH_TOKEN` and `NETLIFY_SITE_ID` are set.

   Without those secrets these two jobs skip with a warning, because Netlify and Render are connected to the repository and deploy `main` by themselves. They do not wait for the tests, so merge a pull request only when its checks are green.
3. **Smoke check:** the live backend's `/health` must answer within about 5 minutes.

To let CI deploy the rules, create a service account key in the Google Cloud
console (IAM → Service accounts) with the **Firebase Rules Admin** role, and
store the whole JSON key as the repository secret
`FIREBASE_DEPLOY_SERVICE_ACCOUNT`. The project id comes from the existing
`VITE_FIREBASE_PROJECT_ID` secret.

### Dependabot (`.github/dependabot.yml`)

Opens pull requests for dependency updates every week (minor and patch
updates grouped into one PR per folder) and for GitHub Actions every month.
CI tests each one like any other pull request.

## 6. Testing the REST API by hand

Every `/api/*` route needs a Firebase **ID token**, except
`GET /api/sessions/public`, `GET /api/sessions/code/:code` and
`POST /api/code/execute`. The last one is open for the demo editor and limited
to 10 runs per IP per minute instead.

**Get a token.** Sign in to the app on <http://localhost:5173>, then run this
in the browser DevTools console:

```js
const { auth } = await import("/src/services/firebase.js");
await auth.currentUser.getIdToken();
```

This only works with the Vite dev server, which serves source files. Tokens
expire after one hour.

**Call the API** (Git Bash / macOS / Linux):

```bash
TOKEN="paste-token-here"
API=http://localhost:3001

curl $API/api/sessions/public
curl -H "Authorization: Bearer $TOKEN" $API/api/sessions
curl -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
     -d '{"title":"Test","language":"javascript","isPublic":true}' $API/api/sessions
curl -H "Authorization: Bearer $TOKEN" $API/api/metrics      # read-only
curl -H "Content-Type: application/json" \
     -d '{"code":"console.log(1+1)","language":"javascript"}' $API/api/code/execute
```

PowerShell:

```powershell
$h = @{ Authorization = "Bearer $env:TOKEN" }
Invoke-RestMethod http://localhost:3001/api/sessions -Headers $h
```

Expected status codes: no or bad token returns `401`. A session you are not a
participant of returns `403`. An unknown id returns `404`. Every error body has
the shape `{"status":"error","message":"..."}`. Full reference:
[ARCHITECTURE.md](ARCHITECTURE.md).

## 7. Database: migration and security rules

### Migrating old documents

The data model changed (see ARCHITECTURE.md, section 5). The backend still
reads old documents, but `backend/scripts/migrate-data.js` converts them so
the old fields can eventually be removed. It reads credentials from
`backend/.env.development`. Both env files point to the **same** Firebase
project, so this changes the real data.

```bash
cd backend
npm run migrate                          # 1. dry run: prints what it WOULD change, writes nothing
npm run migrate -- --apply               # 2. write the new fields (old fields are kept)
# ...deploy the new backend, check that sessions and stats look right...
npm run migrate -- --apply --cleanup     # 3. later: delete the old fields
```

The script can be run as often as you like: each step checks whether it has
already been done, and old stats are copied into `userStats` only once
(marked with `legacyImported: true`). Run step 2 when you deploy the new
backend, so that the old browser code and the new server never write stats
at the same time. Run step 3 only once you are sure you will not roll back:
the old backend cannot read migrated sessions without `isActive`.

### Deploying the security rules

`firestore.rules` and `storage.rules` are at the repository root, and
`firebase.json` points to them. The deploy workflow deploys them once the
`FIREBASE_DEPLOY_SERVICE_ACCOUNT` secret is set (section 5). Until then, or to
deploy them yourself:

```bash
npm install -g firebase-tools
firebase login
firebase use --add                       # choose the CodeColab project
firebase deploy --only firestore:rules,storage
```

Before deploying, compare them with the rules currently in the Firebase
console (Firestore → Rules, Storage → Rules): deploying replaces those rules.
Their tests (`npm run test:rules` in `e2e/`) show what they allow and deny;
change the tests together with the rules.

## 8. Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Backend exits with "Firebase credentials missing" | `backend/.env.development` missing or not filled in; see `.env.example` |
| Frontend calls the wrong backend | `VITE_API_URL` in `.env.development` / `.env.production`; restart `npm run dev` after editing (Vite reads env files only at startup) |
| Browser shows CORS errors | `FRONTEND_URL` in the backend does not exactly match the page origin (no trailing slash) |
| Socket `connect_error: Authentication failed` | Expired or invalid token. The client sends a fresh one on each reconnect, so signing out and in again fixes it. |
| "Code execution is not configured" | `RAPIDAPI_KEY` is not set on the backend |
| `429 Too many code runs` | More than 10 runs in a minute from one IP; wait a minute |
| Dashboard stats lag behind | Lines of code and hours are written every 30 s; reload after that |
| Vitest: "Timeout waiting for worker to respond" | Usually right after `npm install` inside OneDrive, while it is still syncing `node_modules`. Run it again. Keeping the project outside OneDrive avoids it. |
| End-to-end: "The Auth emulator is not running" | Run `npm test` (not `npx playwright test`) in `e2e/`: it starts the emulators |
| End-to-end: the emulators do not start | Java 21+ (25 recommended) missing: `java -version` must work in a new terminal |
| End-to-end: "Port 5174/3101 is already in use" | An earlier run is still alive; close it, or let Playwright reuse it (it does outside CI) |
| "The code is too large to save" | The editor content is over 900 KB (Firestore allows 1 MiB per document) |
| Profile save fails with "permission denied" after deploying the rules | The page wrote a field the rules do not allow; add it to `profileFields()` in `firestore.rules` |
| Routes 404 on Netlify after refresh | The SPA fallback in `netlify.toml` must be the **last** redirect |
| `npm install` fails with `ERESOLVE` | A dependency's peer range does not match. Do not use `--force`: fix the version (this is how `@vitejs/plugin-react` was moved to v5 for Vite 7). |

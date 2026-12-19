# Change log: code review fixes (branch `newdev`)

This records what was changed during the review, and **why**, so each fix can
be understood (and defended in the project report). The last section lists
what is still known to be wrong or unfinished.

## Action required (cannot be done in code)

- **Rotate the RapidAPI key.** The old key was hardcoded in `netlify.toml` and
  is still in the git history (since the first commit). Removing it from the
  file does not un-leak it. Generate a new key on RapidAPI, then update
  `RAPIDAPI_KEY` in `backend/.env.development`, `backend/.env.production` and in
  Render's environment settings.
- **Migrate the data and deploy the security rules** for the new data model.
  The steps, including a dry run first, are in
  [DEVELOPMENT.md](DEVELOPMENT.md#7-database-migration-and-security-rules).
- **Render start command** must be `npm start` (which now runs `src/server.js`;
  `src/index.js` no longer exists).

## Security

| Change | Why |
| --- | --- |
| Removed the `/judge0-proxy/*` redirect with the hardcoded RapidAPI key from `netlify.toml` | Anyone could read the key in the repository and use it. Code now runs only through the backend, which keeps the key in an environment variable. |
| Socket.IO verifies the Firebase ID token in the handshake (`io.use`) | Before, the server believed whatever `userId` a client sent, so anyone could act as anyone. |
| The server ignores identity in event payloads and uses the verified uid | For example, `end-session` used to trust `data.userId`, so a non-owner could end someone else's session. |
| Room checks on join: signed in, session exists, is a participant, is active | Before, any socket could join any room and read its code. |
| `/api/metrics` and the session routes use the `authenticateUser` middleware | Users could read and overwrite other users' metrics. |
| Live Sessions uses `GET /api/sessions/public`; `GET /all` was removed | `/all` listed every active session, private ones included, which defeats the point of a private session. |
| Stats are counted by the server; `POST /api/metrics/increment` was removed (see "Data model" below) | The browser could send any increment, so anyone could inflate their own stats. An earlier step had only limited it to known counters. |
| `firestore.rules` and `storage.rules` in the repository | Browsers may only write their own profile (profile fields only) and their own profile picture. Everything else is backend-only. |
| Rate limit on `POST /api/code/execute` (10 per minute per IP) and `trust proxy` set to 1 | The route is public (demo editor), so a loop could use up the paid API quota. `trust proxy` makes the limiter see the real client IP behind Render. |
| Error handler hides internal error messages (it only shows `err.message` when `err.status` is set) | Stack details should not reach clients. |

## Bugs fixed

### Backend

- **Midnight crash.** The `saveHistoricalMetrics` scheduler referenced undefined variables and crashed the server every night. It was removed, because nothing read that data.
- **Code was never saved.** The client sent `content` but the server read `code`. The server now uses `content` and saves it 2 s after edits stop (debounced), instead of on every keystroke.
- **Events that were sent but never relayed:** `language-change`, `challenge-closed` and the video `peer-*` events.
- **`whiteboard-state-response` could target any socket.** The target must now be in the same session.
- **`POST /:id/join` now returns the full session** (code, owner, join code). An earlier step of this review had narrowed it to the summary, which stopped late joiners from loading the saved code.
- **Repeat joins re-send `users-update`.** Switching from the whiteboard back to the editor showed an empty participant list.
- **Firebase config fails fast**, with a clear message when credentials are missing.
- **Clean shutdown.** SIGINT/SIGTERM stop the timers and close Socket.IO.

### Frontend

- **Remote code edits stopped syncing after the first participant update** (`SessionRefactored.jsx`). One large effect registered the socket listeners and then removed them in its cleanup. Because of a guard, it never re-ran its body, so the listeners were gone for good. It is now three effects (REST join, socket room, listeners), each with honest dependencies and named handlers.
- **Saved code never loaded for someone joining.** `getSessionCode()` returned a placeholder instead of `null`, so the "load from database" branch could not run.
- **The socket room is re-joined after a reconnect.** The server forgets rooms when a socket disconnects.
- **`socket.off("event")` without a handler** (22 calls in four files) removed *every* listener for that event, including other components' listeners. All of them now remove only their own named handler.
- **Changing brush colour or width rebuilt the whole whiteboard canvas.** The brush settings were in the init effect's dependencies.
- **Owners could not rejoin their own private session** from Live Sessions.
- **`profile.jsx` crashed** in `Promise.all` (`activityDoc` was undefined).
- **JSX comments rendered as visible text** on the login page (`//` instead of `{/* */}`).
- **The language change listener used a stale language** (it now reads a ref).
- **Ownership checks always failed.** The session summary did not include `createdBy`, so `isSessionOwner()` was always false and an owner's exit never ended the session.
- **Google sign-in** uses `signInWithPopup`, and the ID token is no longer printed to the console.
- **The PeerJS `localhost:9000` probe only runs in development**, not for every production user.

### Signing up

- **New users were pulled back to the dashboard.** Two seconds after signing up, a leftover timer opened the dashboard, even if the user was already on another page or had signed out. Found because it made the password reset test fail now and then.

### Resetting a password

- **"Forgot password?" linked to a page that did not exist.** `/reset-password` now asks for the email address and has Firebase send a reset link; the new password is chosen on Firebase's own page.
- **The answer is the same for every address,** registered or not, so the form cannot be used to find out who has an account.
- **The password fields no longer stop at 12 characters.** They cut off longer passwords without saying so, and a longer one chosen on Firebase's page could not have been typed in to sign in. One side effect: an existing user who typed more than 12 characters at sign-up has only the first 12 as their password, and must enter those or reset it.

### Ending a session and the Live Sessions cards

- **Exit Collaboration (owner) now reliably ends the session.**
  - There is one shared `exitCollaboration()` in the Session context, used by both the editor and the whiteboard. Before, the two pages had different logic, and the whiteboard ended the session only over the socket.
  - Ending goes through `POST /api/sessions/:id/end` and is awaited. If it fails, the owner sees an error and stays on the page.
  - The owner is asked to confirm first, then goes to `/sessions`, where the card shows "Completed".
- **One way to end a session.**
  - The socket `end-session` event was removed; the REST route notifies clients instead.
  - The `session-ended` browser event was dead code (the Live Sessions page is never open at that moment), so it was removed.
- **Live card updates.** A new `session-status-changed` socket event turns cards to "Completed" immediately; before, they could show "Join" for up to 30 s. Clicking a session that has just ended now shows the reason instead of doing nothing.
- **Visibility rules.**
  - Public sessions are listed for everyone, active or ended; ended ones show "Completed".
  - Private sessions are listed only for their participants.
  - **Joining a private session now requires its code on the server.** Before, anyone who knew a session's id could join it through the API.
- **The card date** showed a raw ISO string; it is now formatted.
- **`ConfirmCloseModal` became a generic `ConfirmModal`**, used for abandoning a challenge and for ending a session.

## Data model

The database was reshaped so that the backend owns its data and each document
holds one kind of thing. Full description: ARCHITECTURE.md, section 5.

- **Model layer** (`backend/src/models/`). `sessions.js`, `userStats.js` and `platformMetrics.js` are now the only code that touches Firestore. Before, routes and socket handlers each wrote their own version of a session document, with different fields and defaults.
- **Validation on create.** Title ≤ 100 characters, description ≤ 500, and only supported languages. There is one language list per app (`backend/src/config/languages.js` and `frontend/src/utils/languages.js`). Before, the forms sent values like `""` and `"C++"` that the run-code route did not recognise.
- **`status` replaces `isActive`**, and `endedAt` records when a session ended.
- **The code moved to `sessions/{id}/content/editor`.** Listing sessions no longer downloads every session's code, and the code has the 1 MiB document limit to itself. Saves over 900 KB are refused with a message instead of failing silently.
- **The language is saved.** Before, a language change was only relayed, so anyone joining later saw the old language.
- **Stats are counted by the server**, in `userStats/{uid}`:
  - Each browser used to increment its own stats, so they were easy to fake and could double-count with two tabs open.
  - The `collaborations` count relied on the owner being online. It is now counted when the join happens.
  - `hoursSpent` was never counted. It is now the time from a user's first tab joining a session until their last tab leaves.
  - Lines of code are credited to the person who typed them.
- **Joins use `FieldValue.arrayUnion`**, so two people joining at the same moment can no longer overwrite each other.
- **Live numbers are no longer written.** The active sessions and collaborating users counts were written to `platformMetrics/global` every 30 s, but they are computed from who is connected, so only the lines-of-code total is stored.
- **Migration script** (`npm run migrate`): dry run by default, can be run more than once, and keeps old fields until `--cleanup`.
- The whiteboard state stays in server memory for now (decision for this phase).

## Tests and CI/CD

The project had no automated tests. It now has four kinds (how to run and
write them: [DEVELOPMENT.md](DEVELOPMENT.md#4-testing)):

| Kind | Count | What they cover |
| --- | --- | --- |
| Backend unit (Jest) | 6 files | Validation, the three models (including old document shapes), languages, auth middleware, end-of-session notifications, the migration script |
| Backend integration (Jest + supertest + socket.io-client) | 4 files | Every REST route with its permission rules (public/private, owner/participant/stranger, ended sessions, join codes), CORS, rate limiting, code execution, and the real-time events over real socket connections |
| Frontend unit/component (Vitest + React Testing Library) | 9 files | Routing and protected routes, the password reset page and its messages, the Session and UserMetrics contexts (ending vs. leaving a session, live card updates), the API client's token handling, the toolbar, the confirm dialog |
| End-to-end (Playwright) + security rules | 4 + 2 files | Sign-up/sign-in, resetting a password, two users editing together, the owner ending a session for everyone, private sessions and join codes, running code; what `firestore.rules` and `storage.rules` allow |

Changes made so the code can be tested, and bugs the tests found:

- **Firebase emulator mode.** `config/firebase.js` (backend) and `services/firebase.js` (frontend) can point to the local emulators. The backend only does so for a `demo-` project id, so this mode can never reach real data.
- **Socket timings are options** (`setupSocketHandlers(io, { statsIntervalMs, codeSaveDebounceMs })`), so tests do not wait 2 s or 30 s.
- **The register form's password field had `aria-hidden="true"`,** which hid it from screen readers (and from tests that look for it by its label). Removed.
- **The standalone editor had its own language list without C++.** It now uses the shared list.
- **Sign-up sent `photoURL: null` to Firebase Auth** when no picture was chosen. The Auth emulator rejects that, so sign-up failed before the profile document was written (found by the end-to-end tests). `photoURL` is now only sent when there is one.
- **The "Make this session public" label was not connected to its checkbox** on Live Sessions (its `htmlFor` pointed to an id that did not exist), so clicking the text did nothing and screen readers saw an unlabelled checkbox.
- **The sign-up name had no length limit,** but the rules allow at most 100 characters; it is now limited to 50 like the profile form.

CI/CD:

- **CI** runs lint, all tests with coverage, and the production build on every push and pull request; the end-to-end and rules tests run once the faster checks pass. Coverage reports and failure screenshots/traces are kept as artifacts.
- **Deploy only after the tests pass.** `deploy.yml` used to deploy every push to `main` straight away, even with failing code. It now runs the whole CI workflow first, then deploys the Firestore/Storage rules (once a service-account secret is set), the backend and the frontend, and finally checks that the live backend answers.
- **Dependabot** proposes dependency updates weekly.
- Node's version comes from `.nvmrc` everywhere, and `npm ci` caches are used in every job.

## Architecture and cleanup

- **`app.js` / `server.js` split, and dependency injection** for the socket handlers (`setupSocketHandlers(io, { models, auth })` returns `{ stop }`). This makes the backend testable without a real port or database.
- **One API module** (`frontend/src/utils/api.js`): the backend URL is defined once, and `apiClient` attaches the token automatically. Before, five files each built the URL and the headers themselves.
- **Contexts renamed** (`Auth`, `Socket`, `Session`, `UserMetrics`); `pages/auth.jsx` became the login page.
- **Context helpers wrapped in `useCallback`** (`authenticate`, `requestUsersList`, `findUserSocketId`, `updateSessionCode`), so effects that depend on them do not re-run on every render.
- **Dead code removed** (each removal checked with a search first): `routes/users.js`, the `/api/debug` routes, `chat-message`, `force-exit-session`, `GET /:id/exists`, `PUT /:id`, `POST /:id/participants`, `DELETE /:id`, `PUT /api/metrics`, the `uuid` and `peer` packages, unused contexts, `pages/session.jsx` (a one-line re-export), and the unused `components/fabric/` folder (kept on the `wip/fabric-hook` branch).
- **`netlify.toml` redirects reordered.** Netlify uses the first matching rule, so the SPA catch-all (`/*`) was hiding the `/api` and `/socket.io` proxies. The unused PeerJS proxy rules were removed.
- **One code style.** 72 files did not follow a common format. Prettier now formats the whole repository (`npm run format` in the root), and CI fails if a file is not formatted. `.gitattributes` keeps line endings the same on Windows and Linux.
- **One naming scheme.** Pages were a mix of `dashboard.jsx`, `liveSessions.jsx` and `SessionRefactored.jsx`; all components and pages are now `PascalCase` (`SessionRefactored.jsx` is `Session.jsx`), each page's CSS file has the page's name (`Auth.css` is `Login.css`), and folders are lowercase (`components/session/`).
- **Unreachable and unused frontend code removed.** The `sessionId === "new"` branches in the session and whiteboard pages never ran, because `/session/new` and `/whiteboard/new` redirect to the standalone pages (the redirects stay, for old bookmarks). Also removed: about 420 lines of CSS for classes nothing uses, debug `console.log`s, and unused exports.
- **Tooling:**
  - ESLint configs for both packages; `npm run lint` passes with zero warnings.
  - `@vitejs/plugin-react` upgraded to v5 to match Vite 7.
  - `npm run build` builds for production (it used to build with development settings).
  - CI runs on every push and lints the backend.
- **npm audit.** `npm audit fix` (non-breaking updates only) reduced the findings from 37 to 14 (backend) and from 32 to 10 (frontend), with no critical findings left.
- **Docs.**
  - `.env.example` files for both packages (they used to be git-ignored).
  - **Two env files per app** (`.env.development`, `.env.production`). Each app also had a plain `.env` that duplicated the development values. The backend's `npm run dev` read only `.env`. Vite loads `.env` in every mode, so the production build quietly got `VITE_PRODUCTION_API_URL` from it. Now:
    - The npm scripts choose the file, and the code no longer calls `dotenv.config()`.
    - The frontend has one variable, `VITE_API_URL`, set per mode.
    - The redundant scripts (`dev:env`, `build:prod`, `build:dev`, `preview:*`) and the unused Vite dev proxy were removed.
  - The README is rewritten (it was UTF-16 and described files that no longer exist).
  - New docs: DEVELOPMENT, ARCHITECTURE and CHANGES.

## Known issues and tech debt

Ordered roughly by importance.

1. **The large pages have little unit-test coverage.** `Session.jsx`, `Whiteboard.jsx` and `LiveSessions.jsx` are only covered end-to-end; splitting them into hooks (item 4) would make them unit-testable. The whiteboard has no end-to-end test yet.
2. **The remaining `npm audit` findings need major upgrades:**
   - `firebase-admin` 12 → 14
   - `firebase` 12 → 13
   - `fabric` 5 → 7 (an API rewrite; the whiteboard patches Fabric 5 internals)
   - ESLint 8 → 9/10 (ESLint 8 is end-of-life; v9 needs the new `eslint.config.js` "flat" format)

   Do each one separately, with tests in place.
3. **Rules deploy needs a secret.** CI deploys the rules once `FIREBASE_DEPLOY_SERVICE_ACCOUNT` is set; until then they must be deployed by hand.
4. **Large components.** `Session.jsx` (~920 lines), `Whiteboard.jsx` (~920) and `LiveSessions.jsx` (~740) mix data, socket and UI logic. Extract hooks (for example `useSessionSocket`, `useWhiteboardSync`); the end-to-end tests now check that a refactor keeps the behaviour.
5. **Duplicated "run code" logic** in `Session.jsx` and `StandaloneEditor.jsx`. It also shows server errors as raw JSON in the output panel. It should be one shared function that shows `message`.
6. **The whiteboard state lives only in server memory**, so it is lost on restart and doesn't work with more than one server instance.
7. **Shape tools add the shape again when the colour changes** while a shape tool is active (whiteboard).
8. **Stats waiting to be written are lost if the server crashes.** Lines and hours are written every 30 s and on a normal shutdown, so a crash loses at most 30 s of them. Live numbers also count only one server instance.
9. **The language list exists twice** (backend and frontend). A shared package or a `GET /api/languages` route would keep them in step.
10. **The main JavaScript bundle is ~1.3 MB.** Lazy-load the editor and whiteboard pages (`React.lazy`) to split Monaco and Fabric into their own chunks.

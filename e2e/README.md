# CodeColab end-to-end and security rules tests

Two kinds of tests live here, both run against the **local Firebase
emulators**, never the real project:

| Command | What it tests | How |
| --- | --- | --- |
| `npm test` | The whole app, as a user uses it | Playwright drives Chromium through the real frontend and backend |
| `npm run test:rules` | `firestore.rules` and `storage.rules` | `@firebase/rules-unit-testing` with Node's built-in test runner |

## Requirements

- Node 22.12+ (24 recommended)
- **Java 21+ (25 recommended)** for the Firestore and Storage emulators, e.g. [Eclipse Temurin](https://adoptium.net/)
  (`java -version` must work in a new terminal)
- Once: `npm install`, then `npx playwright install chromium`

No Firebase login, credentials or `.env` files are needed. The project id
`demo-codecolab` is a Firebase "demo" project, which only exists inside the
emulators.

`picomatch` is in `package.json` although no test imports it. Keep it: without
it, npm 11 writes a lockfile that npm 10 rejects (`Missing: picomatch from lock
file`), which breaks `npm ci`.

## Running

```bash
cd e2e
npm test               # starts the emulators, runs the Playwright tests, stops them
npm run test:rules     # same for the security rules tests
npm run test:ui        # Playwright's UI mode: watch each step, re-run single tests
npm run report         # open the HTML report of the last run (screenshots, traces)
```

`npm test` starts everything itself:

| What | Where | Notes |
| --- | --- | --- |
| Auth and Firestore emulators | 127.0.0.1:9099, :8080 | started by `firebase emulators:exec`, emptied before each run |
| Backend | localhost:3101 | `node src/server.js` in emulator mode (see `backend/src/config/firebase.js`) |
| Frontend | localhost:5174 | production build in `frontend/dist-e2e`, served by `vite preview` |
| Judge0 stub | 127.0.0.1:3102 | [support/judge0-stub.js](support/judge0-stub.js): always prints "Hello from the Judge0 stub" |

The ports differ from the development ones, so the tests can run while
`npm run dev` is running. The Monaco editor loads from a CDN, so an internet
connection is needed.

## Layout

| Path | Contents |
| --- | --- |
| `playwright.config.js` | Browsers, timeouts, and the servers to start |
| `tests/*.spec.js` | User journeys: sign-up/sign-in, two people in one session, private sessions, running code |
| `tests/helpers.js` | Shared steps (`signUp`, `createSession`, `replaceEditorText`, ...) |
| `rules/*.test.js` | Security rules tests |
| `support/` | Shared config, global setup (empties the emulators), Judge0 stub |

## Writing a test

- Act like a user: find elements by role, label or visible text
  (`page.getByRole("button", { name: "Join Session" })`), not by CSS classes, when possible.
- Two users = two browser contexts (`browser.newContext()`), each with its own sign-in.
- Never `waitForTimeout` for something you can wait *for*: `expect(...)` retries
  until its condition holds (10 s by default).
- Give everything a unique name (`uniqueTitle`, `signUp` makes unique emails),
  because the emulators are only emptied once per run.

## When a test fails

Locally, the HTML report (`npm run report`) has a screenshot, a video and a
**trace** for each failed test. Open the trace to step through every action
with the page as it looked at that moment. In CI, download the
`playwright-report` artifact from the run and open it with
`npx playwright show-report <folder>`.

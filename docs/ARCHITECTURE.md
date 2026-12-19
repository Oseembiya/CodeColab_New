# Architecture

## 1. Components

```text
┌──────────────────────── Browser (React, Vite) ────────────────────────┐
│ AuthProvider ─ SocketProvider ─ UserMetricsProvider ─ SessionProvider │
│      │               │                    │                 │         │
│ Firebase Auth   socket.io-client      apiClient (axios, utils/api.js) │
└──────┼───────────────┼────────────────────┼─────────────────┼─────────┘
       │ ID token      │ handshake {token}  │ Bearer token    │
       ▼               ▼                    ▼                 ▼
┌──────────────────── Backend (Node, Express, Socket.IO) ───────────────┐
│ server.js → app.js (REST)          socket/handlers.js (real time)     │
│             middleware/auth.js     io.use(): verify token once        │
│             routes/*.js                     │                         │
│                      └──── models/ (sessions, userStats, ...) ─┘      │
│                            config/firebase.js (Admin SDK)             │
└──────────────────────────────┬───────────────────────┬────────────────┘
                               ▼                       ▼
                        Cloud Firestore        Judge0 (RapidAPI)
```

The browser also talks **directly** to:

- **Firebase Auth**, to sign in and get ID tokens.
- **Firestore**, for the user's own profile document only (`users/{uid}`: name, bio, photo).
- **PeerJS cloud**, for video. Media streams go peer to peer, and the backend only relays "peer joined/left" signals inside a session room.

## 2. Authentication flow

1. The user signs in with Firebase Auth (email/password, Google or GitHub, using `signInWithPopup`). On first sign-in `ensureUserProfile()` creates `users/{uid}`.
2. **REST:** `apiClient` (in `frontend/src/utils/api.js`) adds `Authorization: Bearer <idToken>` to every request. The backend's `authenticateUser` middleware verifies the token with `admin.auth().verifyIdToken()` and sets `req.user = { uid, email, name }`.
3. **Socket.IO:** the client passes `auth: (cb) => cb({ token })`. This is a function, so a *fresh* token is sent on every reconnect. `io.use()` verifies it once per connection and stores the user in `socket.data.user`. Sockets without a token are allowed but can only read platform stats.
4. **The server never trusts identity sent in a payload.** Fields like `userId` in event data are ignored; the verified `socket.data.user.uid` is used instead.

## 3. REST API

Base URL: `http://localhost:3001` in development. Successful responses look
like `{ "status": "success", "data": ... }`, and errors look like
`{ "status": "error", "message": "..." }`.

### Health

| Method | Path | Auth | Response |
| --- | --- | --- | --- |
| GET | `/` | – | `{status:"success", message}` |
| GET | `/health` | – | `{status:"UP", timestamp}` |

### Sessions: `/api/sessions`

| Method | Path | Auth | Description | Errors |
| --- | --- | --- | --- | --- |
| POST | `/` | ✔ | Create a session. Body: `{title, language?, description?, isPublic?}`. The creator becomes the first participant, and a unique 6-character `sessionCode` is generated. The language must be supported (`"C++"`, `"py"` etc. are normalised). Counts towards the creator's `totalSessions`. Returns `201` with the full session. | 400 no title, title > 100 or description > 500 characters, unsupported language |
| GET | `/public` | – | Public sessions, **active and ended**, newest first (summary view) | |
| GET | `/` | ✔ | Sessions the caller takes part in (summary view) | |
| GET | `/code/:code` | – | Resolve a join code: `{sessionId}`. Only active sessions. | 400 bad format, 404 |
| GET | `/:id` | ✔ | Full session, including `code` and `sessionCode` | 403 not a participant, 404 |
| POST | `/:id/join` | ✔ | Add the caller to `participants` (idempotent) and return the full session, as `GET /:id` does. Body `{code}` is required to join a **private** session you are not in yet. A first join counts one `collaborations` for the joiner and one for the owner. | 403 private without the right code, 404, 410 session ended |
| POST | `/:id/end` | ✔ | Owner only, and the **only** way to end a session. Sets `status:"ended"` and `endedAt`, then notifies clients (see `session-ended` and `session-status-changed` below). | 403 not owner, 404 |

The *summary view* is `{id, name, createdBy, description, language, createdAt,
participants (count), isPublic, status: "active"|"ended"}`. It never contains
the code, the join code or participant ids. `createdBy` is there so the client
can tell which sessions it owns.

**Who can see and join what:**

| | Listed for | Can join (while active) |
| --- | --- | --- |
| Public session | everyone (`GET /public`), active or ended | any signed-in user |
| Private session | its participants only (`GET /`) | participants, or anyone with the code |

Ended sessions stay listed as "Completed" but cannot be joined (410). For a
private session, the server checks the code *before* checking whether it has
ended, so someone who only knows the id learns nothing about it. The code
alphabet leaves out look-alike characters (0/O, 1/I), which gives
32⁶ ≈ 1 billion possible codes.

### Metrics: `/api/metrics` (all routes need auth)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/` | The caller's stats: `{totalSessions, collaborations, linesOfCode, hoursSpent, lastUpdated}` from `userStats/{uid}` (falls back to the old `users/{uid}.metrics` until migrated, then zeros) |

The stats are **read-only** for clients. The backend counts them from what
actually happens (see "How stats are counted" in section 5); there is no
route to change them.

### Code execution: `/api/code`

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| POST | `/execute` | – (rate limited: 10/min/IP) | Body `{code, language, stdin?}`. `language` is one of `javascript, typescript, python, java, cpp, csharp`. Submits to Judge0 and polls up to 10 times. Returns Judge0's result (`stdout`, `stderr`, `compile_output`, `status`, …). |

Errors: 400 if there's no code or the language is unknown, 429 if the rate limit is exceeded, 500 if `RAPIDAPI_KEY` isn't set or Judge0 fails.

## 4. Socket.IO events

All session events act on the socket's **current session**, the room it joined
with `join-session`. Events sent before joining get an `error` event back.
"Relayed" means the event goes to everyone else in the room, with
`user: {id, name}` added by the server.

### Client → server

| Event | Payload | Effect |
| --- | --- | --- |
| `request-global-stats` | – | Replies `global-stats` (works for anonymous sockets too) |
| `join-session` | `sessionId` | Checks: signed in, session exists, caller is a participant, session active. Joins the room and replies `joined-session-room`; the room gets `users-update`. |
| `authenticate` | `{sessionId, user?: {displayName, photoURL}}` | Same checks, and also registers the display name/avatar. Replies `joined-session`. |
| `leave-session` | – | Leaves the room; the room gets `users-update` |
| `get-users` | – | Replies `users-update` |
| `code-change` | `{content, ...}` | Relayed as `code-update`. Saved to `sessions/{id}/content/editor` 2 s after edits stop. Lines added count towards the sender's `linesOfCode` and the platform's `totalLinesOfCode`. Content over 900 KB gets an `error` back and is not relayed or saved. |
| `language-change` | `{sessionId, language}` | Normalised (`"C++"` → `"cpp"`), saved to the session, and relayed with the normalised id. An unsupported language gets an `error` back. |
| `challenge-selected` / `challenge-closed` | challenge data | Relayed |
| `whiteboard-draw` / `whiteboard-update` | `{objects:[...]}` | Stored in server memory and relayed |
| `whiteboard-clear` | – | Clears the stored state and is relayed |
| `whiteboard-request-state` | – | Replies `whiteboard-state` from server memory if available, otherwise asks peers (`whiteboard-state-request`) |
| `whiteboard-state-response` | `{targetSocketId, objects}` | Sent to the target, which must be in the same session |
| `peer-joined` / `peer-left` / `request-peer-connections` | `{peerId, ...}` | Relayed with the **verified** `userId` (video signalling) |
| `find-user-socket` | `{userId}`, ack callback | Acks `{socketId, success}` |

Joining a room the socket is already in skips the checks and just re-sends
`users-update` to that socket. That happens when the user switches between
the editor and the whiteboard.

### Server → client

| Event | When |
| --- | --- |
| `global-stats` | Every 30 s to everyone, and on request: `{activeSessions, collaboratingUsers, totalLinesOfCode, lastUpdated}` |
| `joined-session-room`, `joined-session` | Join succeeded |
| `users-update` | Participant list changed: `[{id, name, avatar, socketId, isActive, isHost}]` |
| `session-ended` | The owner ended the session (`POST /:id/end`): sent to everyone in its room. They see a toast and go to `/sessions`; the owner ignores their own. |
| `session-status-changed` | `{sessionId, status:"ended"}`, so Live Sessions cards turn to "Completed" immediately. A public session's change goes to every client. A private session's only goes to its participants, through their personal `user:<uid>` rooms. |
| `error` | `{message}`: a check failed (not signed in, not a participant, …) |
| relayed events above | |

## 5. Firestore data model

All backend reads and writes go through `backend/src/models/`: `sessions.js`,
`userStats.js` and `platformMetrics.js`. Routes and socket handlers never
call Firestore directly, so each document's shape, defaults and validation
live in one file.

```text
sessions/{sessionId}                 # metadata only: small, safe to list
  title         string, ≤ 100 chars
  description   string, ≤ 500 chars
  language      "javascript" | "typescript" | "python" | "java" | "cpp" | "csharp"
  isPublic      bool
  sessionCode   "ABC234"             # 6 chars, unique among sessions
  createdBy     uid                  # the owner/host
  participants  [uid, ...]           # who may open it
  status        "active" | "ended"
  createdAt, updatedAt, endedAt      # endedAt is null while active

sessions/{sessionId}/content/editor
  code          string, ≤ 900 KB
  updatedAt

userStats/{uid}                      # written by the backend only
  totalSessions, collaborations, linesOfCode, hoursSpent
  updatedAt
  legacyImported: true               # set by the migration script

users/{uid}                          # profile, written by the browser
  displayName, email, photoURL, bio, joinDate, settings, updatedAt

platformMetrics/global
  totalLinesOfCode, updatedAt
```

**Why the code has its own document.** Listing sessions downloads whole
documents. With the code inside `sessions/{id}`, every card on Live Sessions
would download every session's code. In its own document, the code is only
read when someone opens the session, and it gets Firestore's 1 MiB document
limit to itself.

**Why stats are separate from the profile.** The browser writes
`users/{uid}` directly, so anything in it can be edited by its owner. Stats
in `userStats/{uid}` can only be written by the backend (see
`firestore.rules`), so nobody can give themselves 10,000 lines of code.

**How stats are counted** (all on the server, with `FieldValue.increment`,
so concurrent updates never overwrite each other):

| Stat | Counted when |
| --- | --- |
| `totalSessions` | +1 when the user creates a session |
| `collaborations` | +1 for the joiner **and** the owner when someone joins another person's session for the first time |
| `linesOfCode` | lines added in the shared editor, credited to the person who typed them |
| `hoursSpent` | time between the user's first tab joining a session room and their last tab leaving it |

Lines and hours change many times a second, so the backend adds them up in
memory and writes them every 30 s, and again on shutdown.

**Indexes.** Every query uses one equality or `array-contains` filter
(`isPublic == true`, `sessionCode == X`, `participants array-contains uid`),
which Firestore's automatic single-field indexes cover. Sorting by
`createdAt` happens in memory, because `orderBy` on another field would need
a composite index.

**Security rules.** `firestore.rules` lets a signed-in user read and write
only their own `users/{uid}`, and only the profile fields above. Everything
else is denied to browsers. The backend uses the Admin SDK, which is not
affected by rules. `storage.rules` lets users upload only their own profile
picture (images, < 5 MB).

**Old documents.** Before this model, sessions had `isActive` and kept
`code` in the session document, and stats lived in `users/{uid}.metrics`.
The models still read that shape, and `backend/scripts/migrate-data.js`
converts it (see DEVELOPMENT.md).

**State that lives only in backend memory** (lost on restart; fine for a
single instance):

- who is online in each room (`activeUsers`)
- whiteboard objects (`whiteboardStates`)
- per-session line counts (`lineCounts`), rebuilt from the saved code
- presence start times and stats not yet written (at most 30 s' worth)

## 6. Frontend structure

| Layer | Files | Responsibility |
| --- | --- | --- |
| Bootstrap | `main.jsx`, `App.jsx` | Router, `AuthProvider`, providers, protected routes |
| Contexts | `contexts/Auth.jsx` | Firebase sign-in/up/out, `currentUser` |
| | `contexts/Socket.jsx` | One socket per signed-in user (recreated when the uid changes) |
| | `contexts/Session.jsx` | Session list, create, join, leave, end |
| | `contexts/UserMetrics.jsx` | Load the caller's stats (read-only; `refreshMetrics()`) |
| API | `utils/api.js` | `API_BASE_URL` plus the `apiClient` (adds the token) and `publicApiClient` axios instances; the **only** place the backend URL is defined |
| | `utils/languages.js` | The supported languages and their labels; must match `backend/src/config/languages.js` |
| Pages | `pages/*.jsx` | One per route; `Session.jsx` is the collaborative editor (`/session/:id`) |
| Components | `components/session/*` | Editor toolbar, output panel, challenge modals, settings |

Routes: `/auth`, `/dashboard`, `/profile`, `/sessions`, `/session/:sessionId`,
and `/whiteboard/:sessionId` are protected. `/demo`, `/standalone-editor` and
`/standalone-whiteboard` are public. `/reset-password` is for signed-out users;
like `/auth`, it sends signed-in users to the dashboard.

## 7. Design decisions

- **`app.js` vs `server.js`.** Building the Express app is separate from listening on a port, so tests can import `app` (for example with supertest) without opening a port.
- **A model layer.** `createModels({ db, FieldValue })` builds the models around a database, so tests can pass an in-memory fake. `require("./models")` gives the real ones.
- **Dependency injection for sockets.** `setupSocketHandlers(io, { models, auth })` takes its models and auth, so tests can pass fakes. It returns `{ stop }`, which saves pending code and stats on shutdown.
- **The server counts stats.** Clients used to send their own increments, which anyone could fake, and two tabs could double-count. Now only the backend counts them.
- **Testable by design.** Models take their database as an argument, the socket handlers take their models, auth and timings, and the Firebase connection can be swapped for the emulators. Each test level can therefore replace exactly what it must and keep the rest real (see DEVELOPMENT.md, section 4).
- **Secrets stay server-side.** The RapidAPI key is only read by the backend; `VITE_*` variables are public.
- **Fail fast on configuration.** Missing Firebase credentials stop the server at startup with a clear message.

// Real-time behaviour: a real Socket.IO server on a random port, real
// socket.io-client connections, and the models on the in-memory fake.
// setupSocketHandlers takes its models and auth as arguments, so no Jest
// module mocking is needed here.
const http = require("http");
const { Server } = require("socket.io");
const { io: connectClient } = require("socket.io-client");
const { setupSocketHandlers } = require("../../src/socket/handlers");
const { createModels } = require("../../src/models/createModels");
const {
  createFakeFirestore,
  fakeAuth,
  FieldValue,
} = require("../helpers/fakeFirestore");

const CODE_SAVE_MS = 50;

let db;
let server;
let io;
let sockets;
let url;
const clients = [];

// Resolves with the next `event` on `socket`, or { timeout: true }.
const next = (socket, event, ms = 1500) =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ timeout: true }), ms);
    socket.once(event, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Connects as `uid` (or anonymously); resolves once connected.
const connect = (uid) =>
  new Promise((resolve, reject) => {
    const client = connectClient(url, {
      auth: uid ? { token: `token-${uid}` } : {},
      transports: ["websocket"],
      reconnection: false,
      forceNew: true,
    });
    clients.push(client);
    client.once("connect", () => resolve(client));
    client.once("connect_error", reject);
  });

// Connects and joins the session room.
const joinAs = async (uid, sessionId = "s1") => {
  const client = await connect(uid);
  const joined = next(client, "joined-session-room");
  client.emit("join-session", sessionId);
  await joined;
  return client;
};

beforeEach(async () => {
  db = createFakeFirestore({
    sessions: {
      s1: {
        title: "S1",
        createdBy: "alice",
        participants: ["alice", "bob"],
        status: "active",
        isPublic: false,
      },
      s2: {
        title: "S2",
        createdBy: "alice",
        participants: ["alice"],
        status: "active",
        isPublic: true,
      },
      over: {
        title: "Ended",
        createdBy: "alice",
        participants: ["alice"],
        status: "ended",
      },
    },
    "sessions/s1/content": { editor: { code: "one\ntwo" } },
  });

  server = http.createServer();
  io = new Server(server);
  sockets = setupSocketHandlers(io, {
    models: createModels({ db, FieldValue }),
    auth: fakeAuth,
    codeSaveDebounceMs: CODE_SAVE_MS,
  });
  await new Promise((resolve) => server.listen(0, resolve));
  url = `http://localhost:${server.address().port}`;
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(async () => {
  clients.splice(0).forEach((client) => client.close());
  await sockets.stop();
  await new Promise((resolve) => io.close(resolve));
  jest.restoreAllMocks();
});

describe("connecting", () => {
  test("an invalid token is refused at the handshake", async () => {
    await expect(
      new Promise((resolve, reject) => {
        const client = connectClient(url, {
          auth: { token: "forged" },
          transports: ["websocket"],
          reconnection: false,
        });
        clients.push(client);
        client.once("connect", resolve);
        client.once("connect_error", (error) => reject(error));
      }),
    ).rejects.toThrow("Unauthorized");
  });

  test("anonymous sockets can read platform stats but not join sessions", async () => {
    const anon = await connect(null);
    anon.emit("request-global-stats");
    expect(await next(anon, "global-stats")).toMatchObject({
      activeSessions: 0,
    });

    anon.emit("join-session", "s1");
    expect((await next(anon, "error")).message).toMatch(/signed in/);
  });
});

describe("joining a session room", () => {
  test("non-participants are refused", async () => {
    const eve = await connect("eve");
    eve.emit("join-session", "s1");
    expect((await next(eve, "error")).message).toMatch(/not a participant/);
  });

  test("ended sessions are refused", async () => {
    const alice = await connect("alice");
    alice.emit("join-session", "over");
    expect((await next(alice, "error")).message).toMatch(/ended/);
  });

  test("the room's participant list marks the owner as host", async () => {
    const alice = await joinAs("alice");
    const update = next(alice, "users-update");
    await joinAs("bob");
    const users = await update;
    expect(users.map((u) => [u.id, u.isHost])).toEqual([
      ["alice", true],
      ["bob", false],
    ]);
  });

  test("a uid in the payload is ignored: the verified token decides who you are", async () => {
    const bob = await connect("bob");
    const joined = next(bob, "joined-session");
    bob.emit("authenticate", {
      sessionId: "s1",
      user: { uid: "alice", displayName: "Fake Alice" },
    });
    const { users } = await joined;
    expect(users).toEqual([
      expect.objectContaining({ id: "bob", socketId: bob.id }),
    ]);
  });
});

describe("editing code", () => {
  test("changes are relayed to others with the sender's identity", async () => {
    const alice = await joinAs("alice");
    const bob = await joinAs("bob");

    const update = next(bob, "code-update");
    alice.emit("code-change", {
      sessionId: "s1",
      content: "hello",
      userId: "mallory",
    });
    expect(await update).toMatchObject({
      content: "hello",
      user: { id: "alice" },
    });
  });

  test("the latest code is saved after edits stop", async () => {
    const alice = await joinAs("alice");
    alice.emit("code-change", { content: "a" });
    alice.emit("code-change", { content: "a\nb" });
    await sleep(CODE_SAVE_MS * 4);
    expect(db.read("sessions/s1/content", "editor").code).toBe("a\nb");
  });

  test("pending code is saved on shutdown", async () => {
    const alice = await joinAs("alice");
    alice.emit("code-change", { content: "unsaved" });
    await sleep(10);
    await sockets.stop();
    expect(db.read("sessions/s1/content", "editor").code).toBe("unsaved");
  });

  test("code over 900 KB is refused and not relayed", async () => {
    const alice = await joinAs("alice");
    const bob = await joinAs("bob");
    const relayed = next(bob, "code-update", 300);
    const error = next(alice, "error");
    alice.emit("code-change", { content: "x".repeat(901 * 1024) });
    expect((await error).message).toMatch(/too large/);
    expect(await relayed).toEqual({ timeout: true });
  });

  test("events before joining a room are refused", async () => {
    const alice = await connect("alice");
    alice.emit("code-change", { sessionId: "s1", content: "sneaky" });
    expect((await next(alice, "error")).message).toMatch(/join a session/);
  });
});

describe("language", () => {
  test("changes are normalised, relayed and saved", async () => {
    const alice = await joinAs("alice");
    const bob = await joinAs("bob");
    const relayed = next(bob, "language-change");
    alice.emit("language-change", { sessionId: "s1", language: "C++" });
    expect((await relayed).language).toBe("cpp");
    await sleep(20);
    expect(db.read("sessions", "s1").language).toBe("cpp");
  });

  test("unsupported languages are refused", async () => {
    const alice = await joinAs("alice");
    alice.emit("language-change", { language: "cobol" });
    expect((await next(alice, "error")).message).toBe("Unsupported language");
    expect(db.read("sessions", "s1").language).toBeUndefined();
  });
});

describe("other relayed events", () => {
  test("video signalling carries the verified user id", async () => {
    const alice = await joinAs("alice");
    const bob = await joinAs("bob");
    const relayed = next(bob, "peer-joined");
    alice.emit("peer-joined", { peerId: "p1", userId: "mallory" });
    expect(await relayed).toMatchObject({ peerId: "p1", userId: "alice" });
  });

  test("whiteboard state is kept in memory for late joiners", async () => {
    const alice = await joinAs("alice");
    alice.emit("whiteboard-draw", { objects: [{ type: "rect" }] });
    await sleep(20);
    const bob = await joinAs("bob");
    const state = next(bob, "whiteboard-state");
    bob.emit("whiteboard-request-state", { sessionId: "s1" });
    // The server gives every object an id.
    expect((await state).objects).toEqual([
      { type: "rect", id: expect.any(String) },
    ]);
  });

  test("the old end-session socket event does nothing", async () => {
    const alice = await joinAs("alice");
    alice.emit("end-session", { sessionId: "s1" });
    await sleep(50);
    expect(db.read("sessions", "s1").status).toBe("active");
  });
});

describe("stats", () => {
  test("lines added are credited to the typist, from the saved code", async () => {
    const alice = await joinAs("alice"); // saved code has 2 lines
    await joinAs("bob");
    alice.emit("code-change", { content: "one\ntwo\nthree\nfour" });
    await sleep(20);
    await sockets.stop();
    expect(db.read("userStats", "alice").linesOfCode).toBe(2);
    expect(db.read("userStats", "bob")?.linesOfCode).toBeUndefined();
    expect(db.read("platformMetrics", "global").totalLinesOfCode).toBe(2);
  });

  test("time in a session counts as hoursSpent", async () => {
    const alice = await joinAs("alice");
    await sleep(30);
    alice.emit("leave-session");
    await sleep(20);
    await sockets.stop();
    expect(db.read("userStats", "alice").hoursSpent).toBeGreaterThan(0);
  });

  test("two tabs of the same user count the time once", async () => {
    const started = Date.now();
    const tab1 = await joinAs("alice");
    const tab2 = await joinAs("alice");
    await sleep(50);
    tab1.emit("leave-session"); // still in the session on the other tab
    await sleep(50);
    tab2.emit("leave-session");
    await sleep(20);
    await sockets.stop();
    const elapsedMs = Date.now() - started;

    // Counted once, the time cannot exceed what really passed; counting each
    // tab separately would give almost twice as much.
    const countedMs = db.read("userStats", "alice").hoursSpent * 3600 * 1000;
    expect(countedMs).toBeGreaterThan(50);
    expect(countedMs).toBeLessThanOrEqual(elapsedMs);
  });
});

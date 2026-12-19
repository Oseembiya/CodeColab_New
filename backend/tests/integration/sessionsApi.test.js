// /api/sessions through the real Express app (routes + middleware + models),
// with only Firebase replaced by the in-memory fake.
jest.mock("../../src/config/firebase", () =>
  require("../helpers/firebaseMock"),
);

const request = require("supertest");
const { app } = require("../../src/app");
const { db } = require("../../src/config/firebase");

const as = (uid) => ({ Authorization: `Bearer token-${uid}` });
const minutesAgo = (n) => new Date(Date.now() - n * 60000);

// alice owns everything; bob is already in "privateActive".
const seed = () => ({
  sessions: {
    publicActive: {
      title: "Public",
      createdBy: "alice",
      participants: ["alice"],
      status: "active",
      isPublic: true,
      sessionCode: "PUBAAA",
      language: "python",
      createdAt: minutesAgo(1),
    },
    privateActive: {
      title: "Private",
      createdBy: "alice",
      participants: ["alice", "bob"],
      status: "active",
      isPublic: false,
      sessionCode: "PRIVAA",
      createdAt: minutesAgo(2),
    },
    publicEnded: {
      title: "Old",
      createdBy: "alice",
      participants: ["alice"],
      status: "ended",
      isPublic: true,
      sessionCode: "ENDAAA",
      createdAt: minutesAgo(3),
    },
    privateEnded: {
      title: "Old private",
      createdBy: "alice",
      participants: ["alice"],
      status: "ended",
      isPublic: false,
      sessionCode: "ENDBBB",
      createdAt: minutesAgo(4),
    },
  },
  "sessions/publicActive/content": { editor: { code: "print('hi')" } },
});

beforeEach(() => {
  db.reset(seed());
  app.set("io", undefined);
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe("authentication", () => {
  test.each([
    ["post", "/api/sessions"],
    ["get", "/api/sessions"],
    ["get", "/api/sessions/publicActive"],
    ["post", "/api/sessions/publicActive/join"],
    ["post", "/api/sessions/publicActive/end"],
  ])("%s %s needs a token", async (method, path) => {
    const res = await request(app)[method](path);
    expect(res.status).toBe(401);
    expect(res.body.status).toBe("error");
  });

  test("an invalid token is rejected", async () => {
    const res = await request(app)
      .get("/api/sessions")
      .set("Authorization", "Bearer forged");
    expect(res.status).toBe(401);
  });
});

describe("POST /api/sessions", () => {
  test("creates a session and returns it in full", async () => {
    const res = await request(app).post("/api/sessions").set(as("zoe")).send({
      title: "  Pairing  ",
      language: "C++",
      isPublic: true,
      description: "d",
    });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      title: "Pairing",
      language: "cpp",
      isPublic: true,
      createdBy: "zoe",
      participants: ["zoe"],
      status: "active",
      code: "",
    });
    expect(res.body.data.sessionCode).toMatch(/^[A-Z2-9]{6}$/);
  });

  test("counts towards the creator's totalSessions", async () => {
    await request(app)
      .post("/api/sessions")
      .set(as("zoe"))
      .send({ title: "A" });
    await request(app)
      .post("/api/sessions")
      .set(as("zoe"))
      .send({ title: "B" });
    expect(db.read("userStats", "zoe").totalSessions).toBe(2);
  });

  test.each([
    [{}, "Session title is required"],
    [{ title: "x".repeat(101) }, "Title must be at most 100 characters"],
    [{ title: "T", language: "cobol" }, "Unsupported language"],
  ])("rejects %j with 400", async (body, message) => {
    const res = await request(app)
      .post("/api/sessions")
      .set(as("zoe"))
      .send(body);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ status: "error", message });
  });
});

describe("listing", () => {
  test("GET /public lists public sessions only, active and ended, newest first", async () => {
    const res = await request(app).get("/api/sessions/public");
    expect(res.status).toBe(200);
    expect(res.body.data.map((s) => [s.id, s.status])).toEqual([
      ["publicActive", "active"],
      ["publicEnded", "ended"],
    ]);
  });

  test("summaries never contain the code, the join code or participant ids", async () => {
    const [summary] = (await request(app).get("/api/sessions/public")).body
      .data;
    expect(summary).toEqual({
      id: "publicActive",
      name: "Public",
      createdBy: "alice",
      description: "",
      language: "python",
      createdAt: expect.any(String),
      participants: 1,
      isPublic: true,
      status: "active",
    });
  });

  test("GET / lists the caller's sessions, private ones included", async () => {
    const res = await request(app).get("/api/sessions").set(as("bob"));
    expect(res.body.data.map((s) => s.id)).toEqual(["privateActive"]);
  });
});

describe("GET /api/sessions/code/:code", () => {
  test("resolves an active session's code, case-insensitively", async () => {
    const res = await request(app).get("/api/sessions/code/priVAA");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ sessionId: "privateActive" });
  });

  test("ended sessions and unknown codes are 404", async () => {
    expect((await request(app).get("/api/sessions/code/ENDBBB")).status).toBe(
      404,
    );
    expect((await request(app).get("/api/sessions/code/ZZZZZZ")).status).toBe(
      404,
    );
  });

  test("a code of the wrong length is 400", async () => {
    expect((await request(app).get("/api/sessions/code/ABC")).status).toBe(400);
  });
});

describe("GET /api/sessions/:id", () => {
  test("participants get the full session with its code", async () => {
    const res = await request(app)
      .get("/api/sessions/publicActive")
      .set(as("alice"));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      code: "print('hi')",
      sessionCode: "PUBAAA",
    });
  });

  test("non-participants get 403, even for public sessions", async () => {
    expect(
      (await request(app).get("/api/sessions/publicActive").set(as("eve")))
        .status,
    ).toBe(403);
  });

  test("unknown ids get 404", async () => {
    expect(
      (await request(app).get("/api/sessions/nope").set(as("alice"))).status,
    ).toBe(404);
  });
});

describe("POST /api/sessions/:id/join", () => {
  const join = (id, uid, body) =>
    request(app).post(`/api/sessions/${id}/join`).set(as(uid)).send(body);

  test("anyone can join an active public session and gets the code", async () => {
    const res = await join("publicActive", "carol");
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      code: "print('hi')",
      createdBy: "alice",
    });
    expect(res.body.data.participants).toEqual(["alice", "carol"]);
    expect(db.read("sessions", "publicActive").participants).toEqual([
      "alice",
      "carol",
    ]);
  });

  test("a first join counts one collaboration for the joiner and the owner", async () => {
    await join("publicActive", "carol");
    await join("publicActive", "carol"); // re-opening does not count again
    expect(db.read("userStats", "carol").collaborations).toBe(1);
    expect(db.read("userStats", "alice").collaborations).toBe(1);
  });

  test("two people joining at once are both kept", async () => {
    await Promise.all([
      join("publicActive", "carol"),
      join("publicActive", "dave"),
    ]);
    expect(db.read("sessions", "publicActive").participants.sort()).toEqual([
      "alice",
      "carol",
      "dave",
    ]);
  });

  test("a private session needs the right code", async () => {
    expect((await join("privateActive", "carol")).status).toBe(403);
    expect(
      (await join("privateActive", "carol", { code: "WRONG1" })).status,
    ).toBe(403);
    const res = await join("privateActive", "carol", { code: " privaa " });
    expect(res.status).toBe(200);
    expect(res.body.data.participants).toContain("carol");
  });

  test("existing participants re-open a private session without the code", async () => {
    expect((await join("privateActive", "bob")).status).toBe(200);
  });

  test("an ended public session cannot be joined (410)", async () => {
    const res = await join("publicEnded", "carol");
    expect(res.status).toBe(410);
    expect(db.read("sessions", "publicEnded").participants).toEqual(["alice"]);
  });

  test("an ended private session gives 403 before 410, so strangers learn nothing", async () => {
    expect((await join("privateEnded", "carol")).status).toBe(403);
    expect(
      (await join("privateEnded", "carol", { code: "ENDBBB" })).status,
    ).toBe(410);
  });

  test("unknown ids get 404", async () => {
    expect((await join("nope", "carol")).status).toBe(404);
  });
});

describe("POST /api/sessions/:id/end", () => {
  test("only the owner can end a session", async () => {
    const res = await request(app)
      .post("/api/sessions/privateActive/end")
      .set(as("bob"));
    expect(res.status).toBe(403);
    expect(db.read("sessions", "privateActive").status).toBe("active");
  });

  test("the owner ends it, and connected clients are told", async () => {
    const emitted = [];
    const fakeIo = {
      to: (rooms) => ({
        emit: (event, data) => emitted.push({ rooms, event, data }),
      }),
      emit: (event, data) => emitted.push({ rooms: "everyone", event, data }),
    };
    app.set("io", fakeIo);

    const res = await request(app)
      .post("/api/sessions/publicActive/end")
      .set(as("alice"));

    expect(res.status).toBe(200);
    expect(db.read("sessions", "publicActive")).toMatchObject({
      status: "ended",
      endedAt: expect.any(Date),
    });
    expect(emitted.map((e) => [e.rooms, e.event])).toEqual([
      ["publicActive", "session-ended"],
      ["everyone", "session-status-changed"],
    ]);
  });

  test("unknown ids get 404", async () => {
    expect(
      (await request(app).post("/api/sessions/nope/end").set(as("alice")))
        .status,
    ).toBe(404);
  });
});

test("a database failure becomes a 500 without internal details", async () => {
  const { sessions } = require("../../src/models");
  jest
    .spyOn(sessions, "listPublic")
    .mockRejectedValue(new Error("secret internal detail"));
  const res = await request(app).get("/api/sessions/public");
  expect(res.status).toBe(500);
  expect(res.body).toEqual({
    status: "error",
    message: "Failed to fetch public sessions",
  });
});

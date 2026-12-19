// The app shell (health, 404, CORS) and GET /api/metrics.
jest.mock("../../src/config/firebase", () =>
  require("../helpers/firebaseMock"),
);

const request = require("supertest");
const { app, FRONTEND_URL } = require("../../src/app");
const { db } = require("../../src/config/firebase");

beforeEach(() => db.reset());

describe("app", () => {
  test("GET / and /health answer without auth", async () => {
    expect((await request(app).get("/")).status).toBe(200);
    const health = await request(app).get("/health");
    expect(health.body).toEqual({
      status: "UP",
      timestamp: expect.any(String),
    });
  });

  test("unknown routes get a JSON 404", async () => {
    const res = await request(app).get("/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ status: "error", message: "Not found" });
  });

  test("CORS allows only the frontend origin", async () => {
    const allowed = await request(app)
      .get("/health")
      .set("Origin", FRONTEND_URL);
    expect(allowed.headers["access-control-allow-origin"]).toBe(FRONTEND_URL);

    const other = await request(app)
      .get("/health")
      .set("Origin", "https://evil.example");
    expect(other.headers["access-control-allow-origin"]).not.toBe(
      "https://evil.example",
    );
  });
});

describe("GET /api/metrics", () => {
  const get = (uid) =>
    request(app)
      .get("/api/metrics")
      .set("Authorization", `Bearer token-${uid}`);

  test("needs a token", async () => {
    expect((await request(app).get("/api/metrics")).status).toBe(401);
  });

  test("returns zeros for a new user", async () => {
    const res = await get("new");
    expect(res.body).toEqual({
      status: "success",
      data: {
        totalSessions: 0,
        collaborations: 0,
        linesOfCode: 0,
        hoursSpent: 0,
        lastUpdated: null,
      },
    });
  });

  test("returns the caller's own stats only", async () => {
    db.reset({
      userStats: { alice: { linesOfCode: 12 }, bob: { linesOfCode: 99 } },
    });
    expect((await get("alice")).body.data.linesOfCode).toBe(12);
  });

  test("falls back to the old users/{uid}.metrics", async () => {
    db.reset({
      users: { legacy: { metrics: { linesOfCode: 42, totalSessions: 3 } } },
    });
    expect((await get("legacy")).body.data).toMatchObject({
      linesOfCode: 42,
      totalSessions: 3,
    });
  });

  test("stats cannot be changed through the API", async () => {
    const res = await request(app)
      .post("/api/metrics/increment")
      .set("Authorization", "Bearer token-alice")
      .send({ increments: { linesOfCode: 999 } });
    expect(res.status).toBe(404);
    expect(db.read("userStats", "alice")).toBeUndefined();
  });
});

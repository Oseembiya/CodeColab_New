const { migrate } = require("../../scripts/migrate-data");
const { createModels } = require("../../src/models/createModels");
const { createFakeFirestore, FieldValue } = require("../helpers/fakeFirestore");

const t0 = new Date("2025-01-01T00:00:00Z");
const t1 = new Date("2025-02-01T00:00:00Z");

// Data as the old code wrote it, plus one document already in the new shape.
const legacySeed = () => ({
  sessions: {
    old1: {
      title: "A",
      isActive: true,
      code: "print(1)",
      language: "",
      participants: ["u1"],
      updatedAt: t0,
    },
    old2: {
      title: "B",
      isActive: false,
      code: "x",
      language: "C++",
      participants: ["u1"],
      updatedAt: t1,
    },
    new1: {
      title: "C",
      status: "active",
      endedAt: null,
      language: "python",
      participants: ["u2"],
    },
  },
  "sessions/new1/content": { editor: { code: "new code" } },
  users: {
    u1: {
      displayName: "One",
      metrics: {
        totalSessions: 3,
        collaborations: 2,
        linesOfCode: 40,
        hoursSpent: 1.5,
      },
    },
    u2: { displayName: "Two" },
    u3: { displayName: "Three", metrics: { totalSessions: 1, linesOfCode: 0 } },
  },
  // u3 already did something after the new backend was deployed.
  userStats: { u3: { linesOfCode: 7 } },
  platformMetrics: {
    global: {
      totalLinesOfCode: 100,
      activeSessions: 2,
      collaboratingUsers: 3,
      lastUpdated: t0,
    },
  },
});

let db;
beforeEach(() => {
  db = createFakeFirestore(legacySeed());
});

describe("dry run (the default)", () => {
  test("writes nothing", async () => {
    const before = db.dump();
    await migrate(db, FieldValue, { cleanup: true });
    expect(db.dump()).toEqual(before);
  });

  test("reports what it would do", async () => {
    const report = await migrate(db, FieldValue, { cleanup: true });
    expect(report).toMatchObject({
      mode: "dry run",
      sessions: {
        scanned: 3,
        updated: 2,
        status: 2,
        language: 2,
        codeMoved: 2,
      },
      users: { scanned: 3, imported: 2, cleaned: 2 },
      platform: { cleaned: 3 },
    });
  });
});

describe("--apply", () => {
  beforeEach(() => migrate(db, FieldValue, { apply: true }));

  test("sets status and endedAt from isActive", () => {
    expect(db.read("sessions", "old1")).toMatchObject({
      status: "active",
      endedAt: null,
    });
    expect(db.read("sessions", "old2")).toMatchObject({
      status: "ended",
      endedAt: t1,
    });
  });

  test("normalises languages", () => {
    expect(db.read("sessions", "old1").language).toBe("javascript");
    expect(db.read("sessions", "old2").language).toBe("cpp");
  });

  test("copies code into content/editor, without touching existing editor docs", () => {
    expect(db.read("sessions/old1/content", "editor").code).toBe("print(1)");
    expect(db.read("sessions/new1/content", "editor").code).toBe("new code");
  });

  test("keeps the old fields until --cleanup", () => {
    expect(db.read("sessions", "old1")).toMatchObject({
      isActive: true,
      code: "print(1)",
    });
    expect(db.read("users", "u1").metrics).toBeDefined();
  });

  test("copies metrics into userStats, adding to stats counted since deploy", () => {
    expect(db.read("userStats", "u1")).toMatchObject({
      totalSessions: 3,
      collaborations: 2,
      linesOfCode: 40,
      hoursSpent: 1.5,
      legacyImported: true,
    });
    expect(db.read("userStats", "u3")).toMatchObject({
      linesOfCode: 7,
      totalSessions: 1,
    });
    expect(db.read("userStats", "u2")).toBeUndefined();
  });

  test("running it again changes nothing and never double-counts", async () => {
    const after = db.dump();
    const report = await migrate(db, FieldValue, { apply: true });
    expect(db.dump()).toEqual(after);
    expect(report.sessions.updated).toBe(0);
    expect(report.users.imported).toBe(0);
  });

  test("the models read migrated data", async () => {
    const models = createModels({ db, FieldValue });
    const session = await models.sessions.findById("old1");
    expect(session.status).toBe("active");
    expect(await models.sessions.getCode(session)).toBe("print(1)");
  });
});

describe("--apply --cleanup", () => {
  beforeEach(() => migrate(db, FieldValue, { apply: true, cleanup: true }));

  test("removes the old session fields", () => {
    for (const id of ["old1", "old2"]) {
      expect(db.read("sessions", id)).not.toHaveProperty("isActive");
      expect(db.read("sessions", id)).not.toHaveProperty("code");
    }
  });

  test("removes users.metrics but keeps the profile", () => {
    expect(db.read("users", "u1")).toEqual({ displayName: "One" });
  });

  test("removes the old live numbers but keeps the total", () => {
    expect(db.read("platformMetrics", "global")).toEqual({
      totalLinesOfCode: 100,
    });
  });

  test("code and stats are still served afterwards", async () => {
    const models = createModels({ db, FieldValue });
    expect(
      await models.sessions.getCode(await models.sessions.findById("old2")),
    ).toBe("x");
    expect((await models.userStats.get("u1")).linesOfCode).toBe(40);
  });
});

test("a cleanup dry run never deletes code that has no copy yet", async () => {
  db.reset({ sessions: { z: { isActive: true, code: "keep me" } } });
  await migrate(db, FieldValue, { cleanup: true });
  expect(db.read("sessions", "z").code).toBe("keep me");
});

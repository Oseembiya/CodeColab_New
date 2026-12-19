const { createUserStatsModel } = require("../../src/models/userStats");
const {
  createPlatformMetricsModel,
} = require("../../src/models/platformMetrics");
const { createFakeFirestore, FieldValue } = require("../helpers/fakeFirestore");

describe("userStats model", () => {
  let db;
  let userStats;

  beforeEach(() => {
    db = createFakeFirestore();
    userStats = createUserStatsModel({ db, FieldValue });
  });

  test("a new user has zero stats", async () => {
    expect(await userStats.get("new")).toEqual({
      totalSessions: 0,
      collaborations: 0,
      linesOfCode: 0,
      hoursSpent: 0,
      updatedAt: null,
    });
  });

  test("increment adds to the existing values", async () => {
    await userStats.increment("u", { linesOfCode: 3 });
    await userStats.increment("u", { linesOfCode: 2, hoursSpent: 0.5 });
    expect(await userStats.get("u")).toMatchObject({
      linesOfCode: 5,
      hoursSpent: 0.5,
    });
  });

  test("increment ignores unknown keys and non-positive or non-numeric values", async () => {
    await userStats.increment("u", {
      linesOfCode: -5,
      hoursSpent: Number.NaN,
      collaborations: "3",
      isAdmin: 1,
      totalSessions: 1,
    });
    const stored = db.read("userStats", "u");
    expect(stored).toMatchObject({ totalSessions: 1 });
    expect(Object.keys(stored).sort()).toEqual(["totalSessions", "updatedAt"]);
  });

  test("increment with nothing valid writes nothing", async () => {
    await userStats.increment("u", { linesOfCode: 0 });
    expect(db.read("userStats", "u")).toBeUndefined();
  });

  test("falls back to the old users/{uid}.metrics until migrated", async () => {
    db.reset({
      users: {
        old: { metrics: { linesOfCode: 42, totalSessions: 3, bogus: 1 } },
      },
    });
    expect(await userStats.get("old")).toMatchObject({
      linesOfCode: 42,
      totalSessions: 3,
    });

    // Once userStats exists it wins, even if the old field is still there.
    await userStats.increment("old", { linesOfCode: 1 });
    expect((await userStats.get("old")).linesOfCode).toBe(1);
  });
});

describe("platformMetrics model", () => {
  test("adds lines of code to a running total", async () => {
    const db = createFakeFirestore();
    const platform = createPlatformMetricsModel({ db, FieldValue });

    expect(await platform.getTotalLinesOfCode()).toBe(0);
    await platform.addLinesOfCode(10);
    await platform.addLinesOfCode(5);
    await platform.addLinesOfCode(0); // ignored
    await platform.addLinesOfCode(-3); // ignored
    expect(await platform.getTotalLinesOfCode()).toBe(15);
  });
});

const {
  createSessionModel,
  validateNewSession,
  normalizeSessionCode,
  LIMITS,
} = require("../../src/models/sessions");
const { createFakeFirestore, FieldValue } = require("../helpers/fakeFirestore");

describe("validateNewSession", () => {
  test("trims and fills in defaults", () => {
    expect(validateNewSession({ title: "  Pairing  " })).toEqual({
      value: {
        title: "Pairing",
        description: "",
        language: "javascript",
        isPublic: false,
      },
    });
  });

  test("normalises the language", () => {
    expect(
      validateNewSession({ title: "T", language: "C++" }).value.language,
    ).toBe("cpp");
  });

  test("isPublic must be exactly true", () => {
    expect(
      validateNewSession({ title: "T", isPublic: "yes" }).value.isPublic,
    ).toBe(false);
    expect(
      validateNewSession({ title: "T", isPublic: true }).value.isPublic,
    ).toBe(true);
  });

  test.each([
    [{}, "Session title is required"],
    [{ title: "   " }, "Session title is required"],
    [{ title: 123 }, "Session title is required"],
    [
      { title: "x".repeat(LIMITS.title + 1) },
      `Title must be at most ${LIMITS.title} characters`,
    ],
    [{ title: "T", description: 5 }, "Description must be text"],
    [
      { title: "T", description: "x".repeat(LIMITS.description + 1) },
      `Description must be at most ${LIMITS.description} characters`,
    ],
    [{ title: "T", language: "cobol" }, "Unsupported language"],
  ])("rejects %j", (input, message) => {
    expect(validateNewSession(input)).toEqual({ error: message });
  });

  test("accepts limits exactly", () => {
    const result = validateNewSession({
      title: "x".repeat(LIMITS.title),
      description: "y".repeat(LIMITS.description),
    });
    expect(result.error).toBeUndefined();
  });

  test("copes with no body at all", () => {
    expect(validateNewSession(undefined).error).toBe(
      "Session title is required",
    );
  });
});

describe("normalizeSessionCode", () => {
  test.each([
    ["abc234", "ABC234"],
    ["  ABC234 ", "ABC234"],
  ])("%j -> %j", (input, expected) =>
    expect(normalizeSessionCode(input)).toBe(expected),
  );

  test.each(["ABC23", "ABC2345", "", null, 123])("rejects %j", (input) => {
    expect(normalizeSessionCode(input)).toBeNull();
  });
});

describe("session model", () => {
  let db;
  let sessions;

  beforeEach(() => {
    db = createFakeFirestore();
    sessions = createSessionModel({ db, FieldValue });
  });

  describe("create", () => {
    test("writes the session and an empty editor document", async () => {
      const fields = validateNewSession({ title: "T", isPublic: true }).value;
      const created = await sessions.create("alice", fields);

      const stored = db.read("sessions", created.id);
      expect(stored).toMatchObject({
        title: "T",
        createdBy: "alice",
        participants: ["alice"],
        status: "active",
        endedAt: null,
        isPublic: true,
      });
      expect(stored).not.toHaveProperty("code");
      expect(stored).not.toHaveProperty("isActive");
      expect(stored.sessionCode).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
      expect(db.read(`sessions/${created.id}/content`, "editor").code).toBe("");
    });

    test("never reuses a join code", async () => {
      const fields = validateNewSession({ title: "T" }).value;
      const codes = new Set();
      for (let i = 0; i < 50; i++)
        codes.add((await sessions.create("alice", fields)).sessionCode);
      expect(codes.size).toBe(50);
    });
  });

  describe("reading old and new documents", () => {
    beforeEach(() => {
      db.reset({
        sessions: {
          legacyActive: {
            title: "Old",
            isActive: true,
            code: "x = 1",
            language: "C++",
            participants: ["a"],
          },
          legacyEnded: { isActive: false, participants: ["a"] },
          current: {
            title: "New",
            status: "ended",
            language: "python",
            participants: ["b"],
            isPublic: true,
          },
        },
      });
    });

    test("old isActive documents get a status", async () => {
      expect((await sessions.findById("legacyActive")).status).toBe("active");
      expect((await sessions.findById("legacyEnded")).status).toBe("ended");
      expect((await sessions.findById("current")).status).toBe("ended");
    });

    test("defaults and normalisation", async () => {
      const old = await sessions.findById("legacyEnded");
      expect(old.title).toBe("Untitled Session");
      expect(old.language).toBe("javascript");
      expect(old.isPublic).toBe(false);
      expect((await sessions.findById("legacyActive")).language).toBe("cpp");
    });

    test("findById returns null for unknown or invalid ids", async () => {
      expect(await sessions.findById("missing")).toBeNull();
      expect(await sessions.findById("")).toBeNull();
      expect(await sessions.findById(undefined)).toBeNull();
    });

    test("getCode reads the editor document, then the old field, then empty", async () => {
      await db
        .collection("sessions")
        .doc("current")
        .collection("content")
        .doc("editor")
        .set({ code: "new" });
      expect(await sessions.getCode(await sessions.findById("current"))).toBe(
        "new",
      );
      expect(
        await sessions.getCode(await sessions.findById("legacyActive")),
      ).toBe("x = 1");
      expect(
        await sessions.getCode(await sessions.findById("legacyEnded")),
      ).toBe("");
    });
  });

  describe("queries", () => {
    beforeEach(() => {
      const at = (minutesAgo) => new Date(Date.now() - minutesAgo * 60000);
      db.reset({
        sessions: {
          oldPublic: {
            isPublic: true,
            participants: ["a"],
            createdAt: at(30),
            sessionCode: "AAAAAA",
          },
          newPublic: { isPublic: true, participants: ["b"], createdAt: at(1) },
          private: {
            isPublic: false,
            participants: ["a", "b"],
            createdAt: at(10),
            sessionCode: "BBBBBB",
          },
        },
      });
    });

    test("listPublic: only public sessions, newest first, limited", async () => {
      expect((await sessions.listPublic()).map((s) => s.id)).toEqual([
        "newPublic",
        "oldPublic",
      ]);
      expect((await sessions.listPublic(1)).map((s) => s.id)).toEqual([
        "newPublic",
      ]);
    });

    test("listForUser: sessions the user takes part in, newest first", async () => {
      expect((await sessions.listForUser("b")).map((s) => s.id)).toEqual([
        "newPublic",
        "private",
      ]);
      expect(await sessions.listForUser("nobody")).toEqual([]);
    });

    test("findByCode is case-insensitive and validates the format", async () => {
      expect((await sessions.findByCode("bbbbbb")).id).toBe("private");
      expect(await sessions.findByCode("CCCCCC")).toBeNull();
      expect(await sessions.findByCode("SHORT")).toBeNull();
    });
  });

  describe("updates", () => {
    beforeEach(() =>
      db.reset({ sessions: { s: { participants: ["a"], status: "active" } } }),
    );

    test("addParticipant adds each user once", async () => {
      await sessions.addParticipant("s", "b");
      await sessions.addParticipant("s", "b");
      expect(db.read("sessions", "s").participants).toEqual(["a", "b"]);
    });

    test("end sets status and endedAt", async () => {
      await sessions.end("s");
      const stored = db.read("sessions", "s");
      expect(stored.status).toBe("ended");
      expect(stored.endedAt).toBeInstanceOf(Date);
    });

    test("setLanguage stores the normalised id and rejects unknown ones", async () => {
      await expect(sessions.setLanguage("s", "C#")).resolves.toBe("csharp");
      expect(db.read("sessions", "s").language).toBe("csharp");
      await expect(sessions.setLanguage("s", "cobol")).rejects.toThrow(
        "Unsupported language",
      );
    });

    test("saveCode creates or replaces the editor document", async () => {
      await sessions.saveCode("s", "one");
      await sessions.saveCode("s", "two");
      expect(db.read("sessions/s/content", "editor").code).toBe("two");
    });
  });
});

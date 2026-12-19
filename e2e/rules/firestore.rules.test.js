// Tests firestore.rules against the Firestore emulator: what a BROWSER may
// do. (The backend uses the Admin SDK, which skips the rules.)
// Run with `npm run test:rules` in e2e/.
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { after, before, beforeEach, describe, test } = require("node:test");
const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");

let env;

const profile = (overrides = {}) => ({
  displayName: "Alice",
  email: "alice@example.test",
  photoURL: null,
  bio: "",
  joinDate: new Date(),
  settings: { theme: "dark" },
  ...overrides,
});

// A Firestore client signed in as `uid` (or signed out), subject to the rules.
const as = (uid) =>
  (uid
    ? env.authenticatedContext(uid)
    : env.unauthenticatedContext()
  ).firestore();

// Writes test data with the rules switched off.
const seed = (docPath, data) =>
  env.withSecurityRulesDisabled((context) =>
    context.firestore().doc(docPath).set(data),
  );

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-codecolab",
    firestore: {
      rules: readFileSync(
        path.join(__dirname, "../../firestore.rules"),
        "utf8",
      ),
    },
  });
});
beforeEach(() => env.clearFirestore());
after(() => env.cleanup());

describe("users/{uid}: your own profile", () => {
  test("you can create your profile with profile fields", async () => {
    await assertSucceeds(as("alice").doc("users/alice").set(profile()));
  });

  test("you can read and update your own profile", async () => {
    await seed("users/alice", profile());
    await assertSucceeds(as("alice").doc("users/alice").get());
    await assertSucceeds(
      as("alice")
        .doc("users/alice")
        .update({ bio: "Hi", displayName: "Al", updatedAt: new Date() }),
    );
  });

  test("an older profile that still has metrics can be edited, but not its metrics", async () => {
    await seed("users/alice", profile({ metrics: { linesOfCode: 5 } }));
    await assertSucceeds(
      as("alice").doc("users/alice").update({ bio: "still works" }),
    );
    await assertFails(
      as("alice").doc("users/alice").update({ "metrics.linesOfCode": 99999 }),
    );
  });

  test("you cannot add stats or other fields to your profile", async () => {
    await assertFails(
      as("alice")
        .doc("users/alice")
        .set(profile({ metrics: { linesOfCode: 1e6 } })),
    );
    await seed("users/alice", profile());
    await assertFails(as("alice").doc("users/alice").update({ isAdmin: true }));
  });

  test("names and bios have length limits", async () => {
    await assertFails(
      as("alice")
        .doc("users/alice")
        .set(profile({ displayName: "x".repeat(101) })),
    );
    await assertFails(
      as("alice")
        .doc("users/alice")
        .set(profile({ bio: "x".repeat(501) })),
    );
    await assertSucceeds(
      as("alice")
        .doc("users/alice")
        .set(profile({ bio: "x".repeat(500) })),
    );
  });

  test("you cannot delete your profile", async () => {
    await seed("users/alice", profile());
    await assertFails(as("alice").doc("users/alice").delete());
  });
});

describe("users/{uid}: someone else's profile", () => {
  beforeEach(() => seed("users/alice", profile()));

  test("other users can neither read nor write it", async () => {
    await assertFails(as("bob").doc("users/alice").get());
    await assertFails(as("bob").doc("users/alice").update({ bio: "hacked" }));
    await assertFails(as("bob").doc("users/carol").set(profile()));
  });

  test("signed-out visitors cannot read it", async () => {
    await assertFails(as(null).doc("users/alice").get());
  });
});

describe("backend-only collections", () => {
  for (const docPath of [
    "sessions/s1",
    "sessions/s1/content/editor",
    "userStats/alice",
    "platformMetrics/global",
    "anythingElse/x",
  ]) {
    test(`${docPath} cannot be read or written from a browser`, async () => {
      await seed(docPath, { value: 1 });
      await assertFails(as("alice").doc(docPath).get());
      await assertFails(as("alice").doc(docPath).set({ value: 2 }));
    });
  }

  test("you cannot give yourself stats", async () => {
    await assertFails(
      as("alice").doc("userStats/alice").set({ linesOfCode: 1e6 }),
    );
  });
});
